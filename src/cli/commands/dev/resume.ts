import { classifyVersions } from "../../../diff/classify.ts";
import { openDefectsFor } from "../../../gate/verify-rules/dev-rules.ts";
import { writeDevState, writeEscalation } from "../../../io/dev-write.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import type { DevSyncPlan } from "../../../plan/git-plan.ts";
import { buildDevSyncPlan, planText } from "../../../plan/git-plan.ts";
import type { Decision } from "../../../schemas/decision.ts";
import type { Defect } from "../../../schemas/defect.ts";
import type { Escalation } from "../../../schemas/escalation.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import { versionNumber } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../../output.ts";
import { isSyncSkipped, NO_REMOTE_TEXT, SYNC_SKIPPED_NO_REMOTE } from "../../sync-guard.ts";
import { SYNC_FIRST } from "../start.ts";
import type { DevOutput } from "./start.ts";
import { devStateOf, locateDevFeature, refuseBadFeatureId, refuseUnsafeWrite } from "./start.ts";

// `continuum dev resume <feature> [--synced] [--json]` (DEV-03, SC3): leaves `escalated`. Without
// `--synced` it writes nothing and returns the sync plan. With it, each open Escalation of the
// feature must be named in `answers` by a Decision of the tree; then every such Escalation is
// marked `answered` with `resolvedBy`, and the Workflow goes back to the Step and phase it
// stopped at. When the tree holds a newer Contract Version whose difference from the DEV's is a
// Change, the DEV moves to it and back to `plan`, because the plan must cover the new ACs. With an
// unanswered Escalation: `dev/escalation-unanswered` (exit 1), nothing written.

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
  const defects = (data.defects ?? []).map((id) => `code-fault ${escapeControls(id)}\n`).join("");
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
  const message = `no Decision on this branch answers ${ids}; wait for the BA's answer to reach the base branch, then sync and run \`continuum dev resume\` again`;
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

/** A newer version of the tree that is a Change from the DEV's version, if there is one. */
function newerChange(feature: LoadedFeature, state: WorkflowState): string | undefined {
  const own = feature.versions.find((v) => v.value.version === state.contractVersion)?.value;
  if (own === undefined) return undefined;
  const decisions = feature.decisions.map((d) => d.value);
  const latest = feature.versions
    .map((v) => v.value)
    .filter((v) => versionNumber(v.version) > versionNumber(own.version))
    .sort((a, b) => versionNumber(b.version) - versionNumber(a.version))[0];
  if (latest === undefined) return undefined;
  const refs = { from: own.version, to: latest.version };
  const outcome = classifyVersions(own.contract, latest.contract, decisions, refs).overall;
  return outcome === "change" ? latest.version : undefined;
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

/** `finish` → `implement` at the phase of the open code-fault Defects (SC4); nothing else. */
async function resumeForDefects(
  located: { readonly root: string; readonly feature: LoadedFeature },
  state: WorkflowState,
  defects: readonly Defect[],
  synced: boolean,
  output: DevOutput,
): Promise<number> {
  const { root, feature } = located;
  const syncSkipped = !synced && (await isSyncSkipped(root));
  const ids = defects.map((d) => d.id);
  if (!synced && !syncSkipped) {
    const sync = buildDevSyncPlan(feature.id);
    const data = { feature: feature.id, currentStep: state.currentStep, contractVersion: null };
    return report(output, { ...data, answered: [], defects: ids, sync });
  }
  const phase = phaseForDefects(feature, defects);
  const next: WorkflowState = {
    ...state,
    currentStep: IMPLEMENT_STEP,
    ...(phase === undefined ? {} : { currentPhase: phase }),
  };
  try {
    await writeDevState(root, feature.id, next);
  } catch (error) {
    return refuseUnsafeWrite(error, "dev resume", output);
  }
  return report(output, {
    feature: feature.id,
    currentStep: IMPLEMENT_STEP,
    ...(phase === undefined ? {} : { currentPhase: phase }),
    contractVersion: next.contractVersion ?? null,
    answered: [],
    defects: ids,
    ...(syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {}),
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
  feature: string,
  options: DevResumeOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  const located = await locateDevFeature(feature, output, NOT_RESUMED);
  if (typeof located === "number") return located;
  const state = devStateOf(located.feature);
  if (located.feature === undefined || state === undefined) {
    const message = `feature ${JSON.stringify(feature)} has no DEV state; run \`continuum dev start ${feature}\` first`;
    return refuseUsage(output, "dev/no-state", message);
  }
  const defects = returningDefects(located.feature, state);
  if (defects.length > 0) {
    const target = { root: located.root, feature: located.feature };
    return resumeForDefects(target, state, defects, options.synced === true, output);
  }
  if (state.currentStep !== ESCALATED) {
    const message = `the DEV Workflow is at ${escapeControls(state.currentStep)}, not escalated, and has no open code-fault Defect; there is nothing to resume`;
    return refuseUsage(output, "dev/wrong-step", message);
  }
  const syncSkipped = options.synced !== true && (await isSyncSkipped(located.root));
  if (options.synced !== true && !syncSkipped) {
    const sync = buildDevSyncPlan(feature);
    const data = { feature, currentStep: state.currentStep, contractVersion: null, answered: [] };
    return report(output, { ...data, sync });
  }
  const escalations = located.feature.escalations.map((e) => e.value);
  const decisions = located.feature.decisions.map((d) => d.value);
  const open = escalations.filter((e) => e.status === "open");
  const answers = open.map((e) => ({ escalation: e, decision: answerOf(decisions, e.id) }));
  const unanswered = answers.filter((a) => a.decision === undefined).map((a) => a.escalation);
  if (unanswered.length > 0) return reportUnanswered(unanswered, output);
  const step = stoppedStep(escalations);
  const newVersion = newerChange(located.feature, state);
  const next = nextState(state, step, newVersion);
  try {
    for (const { escalation, decision } of answers) {
      if (decision === undefined) continue;
      const answered = {
        ...escalation,
        status: "answered" as const,
        answer: decision.what,
        resolvedBy: decision.id,
      };
      await writeEscalation(located.root, feature, answered);
    }
    await writeDevState(located.root, feature, next);
  } catch (error) {
    return refuseUnsafeWrite(error, "dev resume", output);
  }
  const skipped = syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
  const phase = next.currentPhase === undefined ? {} : { currentPhase: next.currentPhase };
  const moved = newVersion === undefined ? {} : { movedToVersion: newVersion };
  return report(output, {
    feature,
    currentStep: next.currentStep,
    ...phase,
    contractVersion: next.contractVersion ?? null,
    answered: open.map((e) => e.id),
    ...moved,
    ...skipped,
  });
}
