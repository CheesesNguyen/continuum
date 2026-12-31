import { newerChange, openDefectsFor } from "../../../gate/verify-rules/dev-rules.ts";
import { writeDevState, writeEscalation } from "../../../io/dev-write.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import type { DevSyncPlan } from "../../../plan/git-plan.ts";
import { buildDevSyncPlan, planText } from "../../../plan/git-plan.ts";
import type { ContractVersion } from "../../../schemas/contract-version.ts";
import type { Decision } from "../../../schemas/decision.ts";
import type { Defect } from "../../../schemas/defect.ts";
import type { Escalation } from "../../../schemas/escalation.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../../output.ts";
import { isSyncSkipped, NO_REMOTE_TEXT, SYNC_SKIPPED_NO_REMOTE } from "../../sync-guard.ts";
import { SYNC_FIRST } from "../start.ts";
import type { DevFeature, DevOutput } from "./start.ts";
import {
  devStateOf,
  locateDevFeature,
  refuseBadFeatureId,
  refuseFailedReadiness,
  refuseUnsafeWrite,
} from "./start.ts";

// `continuum dev resume <feature> [--synced] [--json]` (DEV-03, SC3): goes on after something on
// the base branch changed. Without `--synced` it writes nothing and returns the sync plan, at
// every Step, because what it needs is usually not in the tree yet. With it:
// - At `escalated`, each open Escalation of the feature must be named in `answers` by a Decision
//   of the tree (else `dev/escalation-unanswered`, exit 1, nothing written); then every such
//   Escalation is marked `answered` with `resolvedBy`, and the Workflow goes back to the Step and
//   phase it stopped at.
// - At any Step, when the newest Contract Version of the tree is a Change from the DEV's, the DEV
//   moves to it and to `plan`, because the plan must cover the new ACs. It must pass the Readiness
//   Gate (else `dev/readiness-failed`, exit 1, nothing written). A classification Decision can
//   raise a Clarification to a Change here, but never downgrade a Change: `verify/stale-contract`
//   ignores the downgrade, so the DEV would be stuck. Old Gate results stay as history: each
//   names its version, so none counts for the new one.
// - At `finish` with no such Change, an open code-fault Defect takes it back to `implement`. With
//   both, the Change wins and the Defect stays open: a fix on the old version would be stale.

export interface DevResumeOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

const NOT_RESUMED = "nothing resumed: fix the problems above first";
const ESCALATED = "escalated";
const PLAN_STEP = "plan";
const IMPLEMENT_STEP = "implement";
const FINISH = "finish";

interface ResumeData {
  readonly feature: string;
  readonly currentStep: string | null;
  readonly currentPhase?: string;
  readonly contractVersion: string | null;
  readonly answered: readonly string[];
  readonly defects?: readonly string[];
  readonly movedToVersion?: string;
  readonly sync?: DevSyncPlan;
  readonly syncSkipped?: typeof SYNC_SKIPPED_NO_REMOTE;
}

function report(output: DevOutput, data: ResumeData): number {
  const { context, isJson } = output;
  if (isJson) {
    context.writeOut(jsonEnvelope(true, data, []));
    return EXIT_OK;
  }
  if (data.sync !== undefined) {
    context.writeOut(`${SYNC_FIRST}\n${planText(data.sync)}`);
    return EXIT_OK;
  }
  const skipped = data.syncSkipped === undefined ? "" : `${NO_REMOTE_TEXT}\n`;
  const answered = data.answered.map((id) => `answered ${escapeControls(id)}\n`).join("");
  const stays = data.movedToVersion === undefined ? "" : " stays open";
  const defects = (data.defects ?? [])
    .map((id) => `code-fault ${escapeControls(id)}${stays}\n`)
    .join("");
  const phase = data.currentPhase === undefined ? "" : `, phase ${data.currentPhase}`;
  const moved = data.movedToVersion === undefined ? "" : ` (moved to ${data.movedToVersion})`;
  context.writeOut(
    `${skipped}${answered}${defects}DEV Step: ${data.currentStep ?? ""}${phase}${moved}\n`,
  );
  return EXIT_OK;
}

function refuseUsage(output: DevOutput, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

/** The Decision of the tree that names `escalationId` in `answers`, the earliest by ID. */
function answerOf(decisions: readonly Decision[], escalationId: string): Decision | undefined {
  return decisions
    .filter((d) => d.answers?.includes(escalationId) === true)
    .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)))[0];
}

function reportUnanswered(unanswered: readonly Escalation[], output: DevOutput): number {
  const ids = unanswered.map((e) => e.id).join(", ");
  const message = `no Decision on this branch answers ${ids}; wait for the answer of the Role that owns it to reach the base branch, then sync and run \`continuum dev resume\` again`;
  const rule = "dev/escalation-unanswered";
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(false, null, [{ rule, message }]));
  } else {
    output.context.writeOut(`${rule}: ${escapeControls(message)}\n`);
  }
  return EXIT_GATE_FAILED;
}

/** The Step the Workflow stopped at: the origin of the newest Escalation, else `implement`. */
function stoppedStep(escalations: readonly Escalation[]): string {
  const newest = [...escalations].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))[0];
  return newest?.origin.step === PLAN_STEP ? PLAN_STEP : IMPLEMENT_STEP;
}

function nextState(
  state: WorkflowState,
  step: string,
  newVersion: string | undefined,
): WorkflowState {
  const { currentPhase, ...rest } = state;
  if (newVersion !== undefined) {
    return { ...rest, currentStep: PLAN_STEP, contractVersion: newVersion };
  }
  const keepPhase = step === IMPLEMENT_STEP && currentPhase !== undefined;
  return { ...rest, currentStep: step, ...(keepPhase ? { currentPhase } : {}) };
}

const CODE_FAULT: ReadonlySet<string> = new Set(["code-fault"]);

/** The first plan phase that completes the AC of one of `defects`; else the first phase. */
function phaseForDefects(feature: LoadedFeature, defects: readonly Defect[]): string | undefined {
  const phases = feature.devPlan?.value.phases ?? [];
  const acs = new Set(defects.map((d) => d.acId));
  return (phases.find((p) => p.acs.some((ac) => acs.has(ac))) ?? phases[0])?.id;
}

/** What each way to resume reads, once any sync is done. */
interface Resuming {
  readonly located: DevFeature;
  readonly feature: LoadedFeature;
  readonly state: WorkflowState;
  readonly output: DevOutput;
  /** `syncSkipped` for the output when there is no remote; else empty. */
  readonly skipped: Pick<ResumeData, "syncSkipped">;
}

/** `finish` → `implement` at the phase of the open code-fault Defects (SC4); nothing else. */
async function resumeForDefects(resuming: Resuming, defects: readonly Defect[]): Promise<number> {
  const { located, feature, state, output, skipped } = resuming;
  const phase = phaseForDefects(feature, defects);
  const next: WorkflowState = {
    ...state,
    currentStep: IMPLEMENT_STEP,
    ...(phase === undefined ? {} : { currentPhase: phase }),
  };
  try {
    await writeDevState(located.root, feature.id, next);
  } catch (error) {
    return refuseUnsafeWrite(error, "dev resume", output);
  }
  return report(output, {
    feature: feature.id,
    currentStep: IMPLEMENT_STEP,
    ...(phase === undefined ? {} : { currentPhase: phase }),
    contractVersion: next.contractVersion ?? null,
    answered: [],
    defects: defects.map((d) => d.id),
    ...skipped,
  });
}

/** Any Step but `escalated` → `plan` on `change`; `defects` stay open and are only named. */
async function resumeOnChange(
  resuming: Resuming,
  change: ContractVersion,
  defects: readonly Defect[],
): Promise<number> {
  const { located, feature, state, output, skipped } = resuming;
  const notReady = refuseFailedReadiness(located, change, output);
  if (notReady !== undefined) return notReady;
  try {
    await writeDevState(located.root, feature.id, nextState(state, PLAN_STEP, change.version));
  } catch (error) {
    return refuseUnsafeWrite(error, "dev resume", output);
  }
  return report(output, {
    feature: feature.id,
    currentStep: PLAN_STEP,
    contractVersion: change.version,
    answered: [],
    ...(defects.length === 0 ? {} : { defects: defects.map((d) => d.id) }),
    movedToVersion: change.version,
    ...skipped,
  });
}

/** Leaves `escalated` once every open Escalation has its Decision, on `change` if there is one. */
async function resumeEscalated(
  resuming: Resuming,
  change: ContractVersion | undefined,
): Promise<number> {
  const { located, feature, state, output, skipped } = resuming;
  const escalations = feature.escalations.map((e) => e.value);
  const decisions = feature.decisions.map((d) => d.value);
  const open = escalations.filter((e) => e.status === "open");
  const answers = open.map((e) => ({ escalation: e, decision: answerOf(decisions, e.id) }));
  const unanswered = answers.filter((a) => a.decision === undefined).map((a) => a.escalation);
  if (unanswered.length > 0) return reportUnanswered(unanswered, output);
  const notReady =
    change === undefined ? undefined : refuseFailedReadiness(located, change, output);
  if (notReady !== undefined) return notReady;
  const next = nextState(state, stoppedStep(escalations), change?.version);
  try {
    for (const { escalation, decision } of answers) {
      if (decision === undefined) continue;
      const answered = {
        ...escalation,
        status: "answered" as const,
        answer: decision.what,
        resolvedBy: decision.id,
      };
      await writeEscalation(located.root, feature.id, answered);
    }
    await writeDevState(located.root, feature.id, next);
  } catch (error) {
    return refuseUnsafeWrite(error, "dev resume", output);
  }
  const phase = next.currentPhase === undefined ? {} : { currentPhase: next.currentPhase };
  const moved = change === undefined ? {} : { movedToVersion: change.version };
  return report(output, {
    feature: feature.id,
    currentStep: next.currentStep,
    ...phase,
    contractVersion: next.contractVersion ?? null,
    answered: open.map((e) => e.id),
    ...moved,
    ...skipped,
  });
}

/** Open code-fault Defects that send a finished DEV back (none unless at `finish`). */
function returningDefects(feature: LoadedFeature, state: WorkflowState): Defect[] {
  if (state.currentStep !== FINISH) return [];
  const versions = feature.versions.map((v) => v.value);
  const defects = feature.defects.map((d) => d.value);
  return openDefectsFor(defects, versions, state.contractVersion, CODE_FAULT);
}

export async function runDevResume(
  featureId: string,
  options: DevResumeOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(featureId, output);
  if (badId !== undefined) return badId;
  const located = await locateDevFeature(featureId, output, NOT_RESUMED);
  if (typeof located === "number") return located;
  const { feature } = located;
  const state = devStateOf(feature);
  if (feature === undefined || state === undefined) {
    const message = `feature ${JSON.stringify(featureId)} has no DEV state; run \`continuum dev start ${featureId}\` first`;
    return refuseUsage(output, "dev/no-state", message);
  }
  const defects = returningDefects(feature, state);
  const isSkipped = options.synced !== true && (await isSyncSkipped(located.root));
  if (options.synced !== true && !isSkipped) {
    const sync = buildDevSyncPlan(featureId);
    const data = { feature: featureId, currentStep: state.currentStep, contractVersion: null };
    const known = defects.length === 0 ? {} : { defects: defects.map((d) => d.id) };
    return report(output, { ...data, answered: [], ...known, sync });
  }
  const skipped = isSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
  const resuming = { located, feature, state, output, skipped };
  const versions = feature.versions.map((v) => v.value);
  const decisions = feature.decisions.map((d) => d.value);
  const change =
    newerChange(versions, state.contractVersion) ??
    newerChange(versions, state.contractVersion, decisions);
  if (state.currentStep === ESCALATED) return resumeEscalated(resuming, change);
  if (change !== undefined) return resumeOnChange(resuming, change, defects);
  if (defects.length > 0) return resumeForDefects(resuming, defects);
  const message = `there is nothing to resume: the DEV Workflow is at ${escapeControls(state.currentStep)}, not escalated, no newer Contract Version here is a Change from ${state.contractVersion ?? "its version"}, and no open code-fault Defect takes a finished DEV back`;
  return refuseUsage(output, "dev/wrong-step", message);
}
