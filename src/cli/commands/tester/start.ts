import { findRepoRoot } from "../../../io/repo-root.ts";
import { loadRepo } from "../../../io/repo.ts";
import type { LoadedFeature, LoadedRepo } from "../../../io/repo.ts";
import { testerStateFile, writeTesterState } from "../../../io/tester-write.ts";
import { buildTesterSyncPlan, planText } from "../../../plan/git-plan.ts";
import type { TesterSyncPlan } from "../../../plan/git-plan.ts";
import { SUPPORTED_SCHEMA_VERSION } from "../../../schemas/common.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import { TESTER_START_STEP } from "../../../workflow/tester-steps.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { refuseInvalid } from "../../load-feature.ts";
import { escapeControls, jsonEnvelope, repoProblem, writeUsageError } from "../../output.ts";
import {
  isSyncSkipped,
  NO_REMOTE_TEXT,
  refuseMerge,
  refuseUnsafeWorkDir,
  SYNC_SKIPPED_NO_REMOTE,
} from "../../sync-guard.ts";
import { latestVersionOf, refuseBadFeatureId, refuseUnsafeWrite } from "../dev/start.ts";
import type { DevOutput } from "../dev/start.ts";
import { SYNC_FIRST } from "../start.ts";

// `continuum tester start <feature> [--synced] [--json]` (TST-01, SC1): the Tester Workflow's
// entry. With a Tester state present it reports the Step and changes nothing. Without one it
// first returns the sync plan (merge `origin/HEAD` into `tester/<feature>`) and writes nothing;
// repeated with `--synced` it writes `state/tester.yaml` at `design` on the latest Contract
// Version of the tree, which after the sync is the base branch's. It never reads
// `state/dev.yaml`, so the Tester starts whatever the DEV's state says. A feature with no
// published version is `tester/no-version` (exit 3). With no `origin` remote there is nothing to
// sync, so it writes at once and says so (`syncSkipped`).

export interface TesterStartOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

const NOT_STARTED = "nothing started: fix the problems above first";
const TESTER_ROLE = "Tester";
const TESTER_WORKFLOW = "tester";

export type TesterOutput = DevOutput;

interface StartData {
  readonly feature: string;
  readonly currentStep: string | null;
  readonly contractVersion: string | null;
  readonly written: readonly string[];
  readonly sync?: TesterSyncPlan;
  readonly syncSkipped?: typeof SYNC_SKIPPED_NO_REMOTE;
}

/**
 * The repo root, the loaded repo and the loaded feature (absent before the first sync); or an
 * exit code. A merge in progress refuses first, and any invalid file refuses with `trailer`.
 */
export async function locateTesterFeature(
  feature: string,
  output: TesterOutput,
  trailer: string,
): Promise<
  | {
      readonly root: string;
      readonly repo: LoadedRepo;
      readonly feature: LoadedFeature | undefined;
    }
  | number
> {
  const { context, isJson } = output;
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  // Before the files load: conflict markers make them invalid.
  const merging = await refuseMerge(search.root, feature, output);
  if (merging !== undefined) return merging;
  const { readText } = context;
  const options = readText === undefined ? { feature } : { feature, readText };
  const repo = await loadRepo(search.root, options);
  const refused = refuseInvalid(repo, isJson, context, trailer);
  if (refused !== undefined) return refused;
  return { root: search.root, repo, feature: repo.features[0] };
}

/** The Tester state of a loaded feature, if it has one. */
export function testerStateOf(feature: LoadedFeature | undefined): WorkflowState | undefined {
  return feature?.states.find((source) => source.file === testerStateFile(feature.id))?.value;
}

/** Exit 3 (`tester/no-state`) for a command that needs a Tester state. */
export function refuseNoTesterState(feature: string, output: TesterOutput): number {
  const message = `feature ${JSON.stringify(feature)} has no Tester state; run \`continuum tester start ${feature}\` first`;
  writeUsageError(output.context, output.isJson, "tester/no-state", message);
  return EXIT_USAGE;
}

function report(output: TesterOutput, data: StartData): number {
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
  const created = data.written.map((file) => `created ${escapeControls(file)}\n`).join("");
  const version =
    data.contractVersion === null ? "" : ` on Contract Version ${data.contractVersion}`;
  context.writeOut(`${skipped}${created}Tester Step: ${data.currentStep ?? ""}${version}\n`);
  return EXIT_OK;
}

function newTesterState(feature: string, version: string): WorkflowState {
  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    role: TESTER_ROLE,
    feature,
    workflow: TESTER_WORKFLOW,
    currentStep: TESTER_START_STEP,
    contractVersion: version,
    gateResults: [],
  };
}

async function create(
  root: string,
  feature: LoadedFeature | undefined,
  featureId: string,
  syncSkipped: boolean,
  output: TesterOutput,
): Promise<number> {
  const version = latestVersionOf(feature);
  if (version === undefined) {
    const message = `feature ${JSON.stringify(featureId)} has no published Contract Version on this branch; wait for the BA's handoff, then sync (tester/no-version)`;
    writeUsageError(output.context, output.isJson, "tester/no-version", message);
    return EXIT_USAGE;
  }
  const unsafe = await refuseUnsafeWorkDir(root, output, "started");
  if (unsafe !== undefined) return unsafe;
  let file: string;
  try {
    file = await writeTesterState(root, featureId, newTesterState(featureId, version));
  } catch (error) {
    return refuseUnsafeWrite(error, "tester start", output);
  }
  const skipped = syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
  return report(output, {
    feature: featureId,
    currentStep: TESTER_START_STEP,
    contractVersion: version,
    written: [file],
    ...skipped,
  });
}

export async function runTesterStart(
  feature: string,
  options: TesterStartOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const invalid = refuseBadFeatureId(feature, output);
  if (invalid !== undefined) return invalid;
  const located = await locateTesterFeature(feature, output, NOT_STARTED);
  if (typeof located === "number") return located;
  const state = testerStateOf(located.feature);
  if (state !== undefined) {
    // A fresh clone has the state but not the ignored work folder.
    const unsafe = await refuseUnsafeWorkDir(located.root, output, "started");
    if (unsafe !== undefined) return unsafe;
    const contractVersion = state.contractVersion ?? null;
    return report(output, {
      feature,
      currentStep: state.currentStep,
      contractVersion,
      written: [],
    });
  }
  const syncSkipped = options.synced !== true && (await isSyncSkipped(located.root));
  if (options.synced !== true && !syncSkipped) {
    const sync = buildTesterSyncPlan(feature);
    return report(output, { feature, currentStep: null, contractVersion: null, written: [], sync });
  }
  return create(located.root, located.feature, feature, syncSkipped, output);
}
