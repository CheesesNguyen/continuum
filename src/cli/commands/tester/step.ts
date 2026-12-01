import { testerStateFile, writeTesterState } from "../../../io/tester-write.ts";
import { moveStep } from "../../../io/state.ts";
import { buildTesterSyncPlan, planText } from "../../../plan/git-plan.ts";
import type { TesterSyncPlan } from "../../../plan/git-plan.ts";
import type { TesterStep } from "../../../schemas/workflow-state.ts";
import { checkTesterTransition, isTesterStep } from "../../../workflow/tester-steps.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../../output.ts";
import { isSyncSkipped, NO_REMOTE_TEXT, SYNC_SKIPPED_NO_REMOTE } from "../../sync-guard.ts";
import { latestVersionOf, refuseBadFeatureId, refuseUnsafeWrite } from "../dev/start.ts";
import { SYNC_FIRST } from "../start.ts";
import { locateTesterFeature, refuseNoTesterState, testerStateOf } from "./start.ts";

// `continuum tester step <feature> <step> [--synced] [--json]`: moves the Tester Step along the
// table in src/workflow/tester-steps.ts and writes `state/tester.yaml`. Moving to the current
// Step changes nothing. `verify → design` follows a Contract Change, so it first returns the
// sync plan (the new Contract Version must be on the branch) and writes nothing; repeated with
// `--synced` it moves the Tester to the latest Contract Version. With no `origin` remote the
// sync is skipped and says so. Other legal moves write at once.

export interface TesterStepOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

const NOT_MOVED = "Step not changed: fix the problems above first";

interface StepData {
  readonly feature: string;
  readonly from: TesterStep;
  readonly to: TesterStep;
  readonly contractVersion: string | null;
  readonly written: readonly string[];
  readonly sync?: TesterSyncPlan;
  readonly syncSkipped?: typeof SYNC_SKIPPED_NO_REMOTE;
}

type Output = { readonly context: CliContext; readonly isJson: boolean };

function refuse(output: Output, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

function textOf(data: StepData): string {
  if (data.sync !== undefined) return `${SYNC_FIRST}\n${planText(data.sync)}`;
  if (data.from === data.to) return `Tester Step: ${data.from} (unchanged)\n`;
  const skipped = data.syncSkipped === undefined ? "" : `${NO_REMOTE_TEXT}\n`;
  return `${skipped}Tester Step: ${data.from} → ${data.to}\n`;
}

function report(output: Output, data: StepData): number {
  output.context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : textOf(data));
  return EXIT_OK;
}

export async function runTesterStep(
  feature: string,
  step: string,
  options: TesterStepOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  if (!isTesterStep(step)) {
    const message = `unknown Tester Step ${JSON.stringify(step)}: use design, automate, verify or done`;
    return refuse(output, "usage/invalid-arguments", escapeControls(message));
  }
  const located = await locateTesterFeature(feature, output, NOT_MOVED);
  if (typeof located === "number") return located;
  const state = testerStateOf(located.feature);
  if (state === undefined || located.feature === undefined) {
    return refuseNoTesterState(feature, output);
  }
  const from = state.currentStep as TesterStep;
  const contractVersion = state.contractVersion ?? null;
  const base = { feature, from, to: step, contractVersion, written: [] };
  if (from === step) return report(output, base);
  const check = checkTesterTransition(from, step);
  if (check.kind === "illegal") {
    const message = `the Tester Workflow cannot move from ${escapeControls(from)} to ${step}; legal: ${check.legal.join(", ")}`;
    return refuse(output, "tester/illegal-transition", message);
  }
  const needsSync = from === "verify" && step === "design";
  const syncSkipped = needsSync && options.synced !== true && (await isSyncSkipped(located.root));
  if (needsSync && options.synced !== true && !syncSkipped) {
    return report(output, { ...base, sync: buildTesterSyncPlan(feature) });
  }
  const latest = needsSync ? latestVersionOf(located.feature) : undefined;
  const moved = moveStep(state, step);
  const next = latest === undefined ? moved : { ...moved, contractVersion: latest };
  try {
    const file = await writeTesterState(located.root, feature, next);
    const skipped = syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
    return report(output, {
      ...base,
      contractVersion: next.contractVersion ?? null,
      written: [file],
      ...skipped,
    });
  } catch (error) {
    return refuseUnsafeWrite(error, "tester step", output);
  }
}

export { testerStateFile };
