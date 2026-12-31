import { readinessProblem } from "../../../gate/verify-rules/dev-rules.ts";
import { UnsafePathError } from "../../../io/atomic-write.ts";
import { devStateFile, writeDevState } from "../../../io/dev-write.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import { loadRepo } from "../../../io/repo.ts";
import { findRepoRoot } from "../../../io/repo-root.ts";
import { buildDevSyncPlan, planText } from "../../../plan/git-plan.ts";
import type { DevSyncPlan } from "../../../plan/git-plan.ts";
import { FeatureId, SUPPORTED_SCHEMA_VERSION } from "../../../schemas/common.ts";
import type { RequiredReviewer } from "../../../schemas/config.ts";
import type { ContractVersion } from "../../../schemas/contract-version.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import { latestVersion } from "../../../version/publish.ts";
import { DEV_START_STEP } from "../../../workflow/dev-steps.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { refuseInvalid } from "../../load-feature.ts";
import { escapeControls, jsonEnvelope, repoProblem, writeUsageError } from "../../output.ts";
import {
  isSyncSkipped,
  NO_REMOTE_TEXT,
  refuseMerge,
  refuseUnsafeWorkDir,
  SYNC_SKIPPED_NO_REMOTE,
} from "../../sync-guard.ts";
import { tieBreakerOf } from "../check.ts";
import { SYNC_FIRST } from "../start.ts";

// `continuum dev start <feature> [--synced] [--json]` (DEV-01, SC1): the DEV Workflow's entry.
// With a DEV state present it reports the Step and changes nothing. Without one it first returns
// the sync plan (merge `origin/HEAD` into `dev/<feature>`) and writes nothing; repeated with
// `--synced` it writes `state/dev.yaml` at `plan` on the latest Contract Version of the tree,
// which after the sync is the base branch's. A feature with no published version is
// `dev/no-version` (exit 3), and a latest version that fails the Readiness Gate, recomputed, is
// `dev/readiness-failed` (exit 1); neither writes anything. With no `origin` remote there is
// nothing to sync, so it writes at once and says so (`syncSkipped`).

export interface DevStartOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

const NOT_STARTED = "nothing started: fix the problems above first";
const DEV_ROLE = "DEV";
const DEV_WORKFLOW = "dev";

export type DevOutput = { readonly context: CliContext; readonly isJson: boolean };

interface StartData {
  readonly feature: string;
  readonly currentStep: string | null;
  readonly contractVersion: string | null;
  readonly written: readonly string[];
  readonly sync?: DevSyncPlan;
  readonly syncSkipped?: typeof SYNC_SKIPPED_NO_REMOTE;
}

/** Exit 3 (`usage/invalid-arguments`) when `feature` is not a feature ID; else undefined. */
export function refuseBadFeatureId(feature: string, output: DevOutput): number | undefined {
  const parsed = FeatureId.safeParse(feature);
  if (parsed.success) return undefined;
  const reason = parsed.error.issues[0]?.message ?? "invalid";
  const message = `invalid feature ID ${JSON.stringify(feature)}: ${reason}`;
  writeUsageError(output.context, output.isJson, "usage/invalid-arguments", message);
  return EXIT_USAGE;
}

/** The DEV state of a loaded feature, if it has one. */
export function devStateOf(feature: LoadedFeature | undefined): WorkflowState | undefined {
  return feature?.states.find((source) => source.file === devStateFile(feature.id))?.value;
}

/** The newest published Contract Version number of a loaded feature, if any. */
export function latestVersionOf(feature: LoadedFeature | undefined): string | undefined {
  return latestVersion(feature?.versions.map((source) => source.value) ?? [])?.version;
}

/**
 * Exit 1 (`dev/readiness-failed`) when `version` fails the Readiness Gate, recomputed from the
 * tree; else undefined.
 */
export function refuseFailedReadiness(
  located: DevFeature,
  version: ContractVersion,
  output: DevOutput,
): number | undefined {
  const decisions = located.feature?.decisions.map((source) => source.value) ?? [];
  const problem = readinessProblem(version, decisions, located.tieBreaker);
  if (problem === undefined) return undefined;
  const rule = "dev/readiness-failed";
  const message = `${problem}; wait until the BA publishes a version that passes it and it is merged to the base branch, then sync and run the command again`;
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(false, null, [{ rule, message }]));
  } else {
    output.context.writeOut(`${rule}: ${escapeControls(message)}\n`);
  }
  return EXIT_GATE_FAILED;
}

/** Exit 3 for a write that a symlink (or a path outside the repo) would redirect. */
export function refuseUnsafeWrite(error: unknown, command: string, output: DevOutput): number {
  if (!(error instanceof UnsafePathError)) throw error;
  const message = `${escapeControls(error.message)}; ${command} never writes there`;
  writeUsageError(output.context, output.isJson, "usage/unsafe-path", message);
  return EXIT_USAGE;
}

/** What the DEV commands read: the repo root, the feature and the config's tie-breaker. */
export interface DevFeature {
  readonly root: string;
  readonly feature: LoadedFeature | undefined;
  readonly tieBreaker: RequiredReviewer | undefined;
}

/**
 * The repo root and the loaded feature (absent before the first sync); or an exit code. A merge
 * in progress refuses first, and any invalid file refuses with `trailer`.
 */
export async function locateDevFeature(
  feature: string,
  output: DevOutput,
  trailer: string,
): Promise<DevFeature | number> {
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
  const tieBreaker = tieBreakerOf(repo.config?.value);
  return { root: search.root, feature: repo.features[0], tieBreaker };
}

function report(output: DevOutput, data: StartData): number {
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
  context.writeOut(`${skipped}${created}DEV Step: ${data.currentStep ?? ""}${version}\n`);
  return EXIT_OK;
}

function newDevState(feature: string, version: string): WorkflowState {
  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    role: DEV_ROLE,
    feature,
    workflow: DEV_WORKFLOW,
    currentStep: DEV_START_STEP,
    contractVersion: version,
    gateResults: [],
  };
}

async function create(
  located: DevFeature,
  featureId: string,
  syncSkipped: boolean,
  output: DevOutput,
): Promise<number> {
  const { root, feature } = located;
  const latest = latestVersion(feature?.versions.map((source) => source.value) ?? []);
  if (latest === undefined) {
    const message = `feature ${JSON.stringify(featureId)} has no published Contract Version on this branch; wait for the BA's handoff, then sync (dev/no-version)`;
    writeUsageError(output.context, output.isJson, "dev/no-version", message);
    return EXIT_USAGE;
  }
  const notReady = refuseFailedReadiness(located, latest, output);
  if (notReady !== undefined) return notReady;
  const unsafe = await refuseUnsafeWorkDir(root, output, "started");
  if (unsafe !== undefined) return unsafe;
  const { version } = latest;
  let file: string;
  try {
    file = await writeDevState(root, featureId, newDevState(featureId, version));
  } catch (error) {
    return refuseUnsafeWrite(error, "dev start", output);
  }
  const skipped = syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
  return report(output, {
    feature: featureId,
    currentStep: DEV_START_STEP,
    contractVersion: version,
    written: [file],
    ...skipped,
  });
}

export async function runDevStart(
  feature: string,
  options: DevStartOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const invalid = refuseBadFeatureId(feature, output);
  if (invalid !== undefined) return invalid;
  const located = await locateDevFeature(feature, output, NOT_STARTED);
  if (typeof located === "number") return located;
  const state = devStateOf(located.feature);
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
    const sync = buildDevSyncPlan(feature);
    return report(output, { feature, currentStep: null, contractVersion: null, written: [], sync });
  }
  return create(located, feature, syncSkipped, output);
}
