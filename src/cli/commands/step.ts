import { checkReadiness } from "../../gate/readiness.ts";
import { UnsafePathError } from "../../io/atomic-write.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { baStateFile, moveStep, writeBaState } from "../../io/state.ts";
import { buildSyncPlan, planText } from "../../plan/git-plan.ts";
import { plural } from "../../render/plural.ts";
import type { SyncPlan } from "../../schemas/git-plan.ts";
import type { GateResult, WorkflowState } from "../../schemas/workflow-state.ts";
import { utcSeconds } from "../../version/publish.ts";
import type { BaStep } from "../../workflow/ba-steps.ts";
import {
  BA_STEPS,
  checkTransition,
  isBaStep,
  isReadinessRecordedOnLeave,
  UPDATE_STEP,
} from "../../workflow/ba-steps.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";
import { SYNC_FIRST } from "./start.ts";

// `continuum step <feature> <step> [--synced] [--json]` (F1, F6, D1, D25, D26): moves the BA
// Step along the table in src/workflow/ba-steps.ts and writes `state/ba.yaml` atomically.
// Refuses on invalid files (exit 2), a missing state or an illegal move (exit 3). Entering
// update without `--synced` returns the sync plan and writes nothing. Leaving decompose
// appends a `readiness` Gate result: recorded, never required.

export interface StepOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

const NOT_MOVED = "Step not changed: fix the problems above first";
const READINESS_GATE = "readiness";

type Output = { readonly context: CliContext; readonly isJson: boolean };

interface StepData {
  readonly feature: string;
  readonly from: BaStep;
  readonly to: BaStep;
  readonly gateResult?: GateResult;
  readonly sync?: SyncPlan;
}

function refuse(output: Output, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

function readinessResult(feature: LoadedFeature, from: BaStep, now: Date): GateResult {
  const findings = checkReadiness(feature).length;
  return {
    gate: READINESS_GATE,
    step: from,
    outcome: findings === 0 ? "passed" : "failed",
    at: utcSeconds(now),
    findings,
  };
}

function textOf(data: StepData): string {
  if (data.sync !== undefined) return `${SYNC_FIRST}\n${planText(data.sync)}`;
  if (data.from === data.to) return `BA Step: ${data.from} (unchanged)\n`;
  const { gateResult } = data;
  const gate =
    gateResult === undefined
      ? ""
      : ` (readiness: ${gateResult.outcome === "passed" ? "passed" : plural(gateResult.findings, "finding")})`;
  return `BA Step: ${data.from} → ${data.to}${gate}\n`;
}

function report(output: Output, data: StepData): number {
  output.context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : textOf(data));
  return EXIT_OK;
}

/** The BA state of `feature`, or exit 3 (`step/no-state`) when it has none. */
function stateOf(feature: LoadedFeature, output: Output): WorkflowState | number {
  const state = feature.states.find((source) => source.file === baStateFile(feature.id));
  if (state !== undefined) return state.value;
  const message = `feature ${JSON.stringify(feature.id)} has no BA state; run \`continuum start ${feature.id}\` first`;
  return refuse(output, "step/no-state", message);
}

async function write(root: string, state: WorkflowState, data: StepData, output: Output) {
  const next = moveStep(state, data.to, data.gateResult);
  try {
    await writeBaState(root, data.feature, next);
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return refuse(
      output,
      "usage/unsafe-path",
      `${escapeControls(error.message)}; step never writes there`,
    );
  }
  return report(output, data);
}

export async function runStep(
  featureId: string,
  step: string,
  options: StepOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  if (!isBaStep(step)) {
    const message = `unknown Step ${JSON.stringify(step)}; use one of ${BA_STEPS.join(", ")}`;
    return refuse(output, "usage/invalid-arguments", message);
  }
  const loaded = await loadFeature(featureId, output.isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, output.isJson, context, NOT_MOVED);
  if (refused !== undefined) return refused;
  const state = stateOf(feature, output);
  if (typeof state === "number") return state;
  // `check` has passed, so a BA state's Step is a BA Step (state/unknown-step).
  const from = state.currentStep as BaStep;
  const check = checkTransition(from, step);
  if (check.kind === "illegal") {
    const message = `cannot move from ${from} to ${step}; from ${from} the legal Steps are ${check.legal.join(", ")}`;
    return refuse(output, "step/illegal-transition", message);
  }
  const base = { feature: feature.id, from, to: step };
  if (check.kind === "same") return report(output, base);
  if (step === UPDATE_STEP && options.synced !== true) {
    return report(output, { ...base, sync: buildSyncPlan(feature.id) });
  }
  const now = context.now?.() ?? new Date();
  const data = isReadinessRecordedOnLeave(from)
    ? { ...base, gateResult: readinessResult(feature, from, now) }
    : base;
  return write(repo.root, state, data, output);
}
