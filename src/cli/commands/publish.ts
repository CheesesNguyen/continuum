import { join } from "node:path";
import { checkReadiness } from "../../gate/readiness.ts";
import { createFileExclusive, UnsafePathError } from "../../io/atomic-write.ts";
import { repoRelative, versionsDir } from "../../io/layout.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import {
  baStateFile,
  ensureStateDir,
  moveStep,
  recordGateResult,
  writeBaState,
} from "../../io/state.ts";
import { findGitDir } from "../../io/git-dir.ts";
import { writeMessageFile } from "../../io/message-files.ts";
import { ensureWorkDir } from "../../io/work-dir.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import type { PublishPlanInput } from "../../plan/git-plan.ts";
import { buildPublishPlan, planText } from "../../plan/git-plan.ts";
import { plural } from "../../render/plural.ts";
import type { RequiredReviewer } from "../../schemas/config.ts";
import type { ContractVersion, ReadinessSummary } from "../../schemas/contract-version.ts";
import type { PublishPlan } from "../../schemas/git-plan.ts";
import type { GateResult, WorkflowState } from "../../schemas/workflow-state.ts";
import type { Unchanged } from "../../version/publish.ts";
import {
  buildVersion,
  latestVersion,
  utcSeconds,
  versionName,
  versionNumber,
} from "../../version/publish.ts";
import type { BaStep } from "../../workflow/ba-steps.ts";
import { BA_TRANSITIONS, PUBLISH_STEP, publishMove } from "../../workflow/ba-steps.ts";
import type { CliContext } from "../context.ts";
import { tieBreakerOf } from "./check.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";
import { isAnsweredForTester } from "./status.ts";

// `continuum publish <feature> [--json]`: turns the working draft (contract.yaml plus every
// Decision) into the next immutable Contract Version, `versions/v<N>.yaml` (CTRT-03, SC3).
// Refuses (exit 2) while any file of the repo is invalid, so a broken draft or a tampered
// history is never snapshotted; refuses (exit 3) when another publish created the same v<N>
// first (the file is created exclusively). A draft equal to the latest version is not an
// error: it exits 0, writes no version and only moves the Step (below). The Readiness Gate result is recorded, never required
// (GATE 1 decision 2), in `state/ba.yaml` (CTRT-09), and the BA Step moves to publish; from a
// Step that cannot reach publish (elicit) it refuses with exit 3 (F1, D26).

export interface PublishOptions {
  readonly json?: boolean;
}

const NOT_PUBLISHED = "nothing published: fix the problems above first";

function readinessOf(
  feature: LoadedFeature,
  tieBreaker: RequiredReviewer | undefined,
): ReadinessSummary {
  const findings = checkReadiness({ ...feature, tieBreaker }).length;
  return { passed: findings === 0, findings };
}

function readinessText(readiness: ReadinessSummary): string {
  return readiness.passed ? "passed" : plural(readiness.findings, "finding");
}

type WriteOutcome =
  | { readonly kind: "written"; readonly file: string }
  | { readonly kind: "conflict" }
  | { readonly kind: "unsafe"; readonly error: UnsafePathError };

/**
 * Creates `versions/v<N>.yaml`, never replacing one: a publish that ran at the same time and
 * took v<N> first wins (`conflict`). A folder reached through a symlink is `unsafe`.
 */
async function writeVersion(
  root: string,
  featureId: string,
  version: ContractVersion,
): Promise<WriteOutcome> {
  const path = join(versionsDir(root, featureId), `${version.version}.yaml`);
  try {
    const isCreated = await createFileExclusive(root, path, stringifyYaml(version));
    return isCreated ? { kind: "written", file: repoRelative(root, path) } : { kind: "conflict" };
  } catch (error) {
    if (error instanceof UnsafePathError) return { kind: "unsafe", error };
    throw error;
  }
}

/** Reports a version that could not be written and returns exit 3. */
function refuseWrite(
  context: CliContext,
  isJson: boolean,
  version: string,
  outcome: Exclude<WriteOutcome, { kind: "written" }>,
): number {
  if (outcome.kind === "conflict") {
    const message = `${version} was published meanwhile; run publish again`;
    writeUsageError(context, isJson, "publish/conflict", message);
  } else {
    const message = `${escapeControls(outcome.error.message)}; publish never writes there`;
    writeUsageError(context, isJson, "usage/unsafe-path", message);
  }
  return EXIT_USAGE;
}

/** The Gate run of a published version, with the clock cut to the second. */
function gateResultOf(version: ContractVersion, now: Date): GateResult {
  const { readiness } = version;
  return {
    gate: "readiness",
    step: "publish",
    contractVersion: version.version,
    outcome: readiness.passed ? "passed" : "failed",
    at: utcSeconds(now),
    findings: readiness.findings,
  };
}

const PLAN_HEADING = "git plan (the BA Workflow Skill runs it; continuum never runs git):";

interface UnchangedDetails extends Unchanged {
  readonly feature: string;
  readonly plan: PublishPlan;
  /** The Step the BA state moved from to publish; absent when it did not move. */
  readonly from: BaStep | undefined;
}

function reportUnchanged(context: CliContext, isJson: boolean, details: UnchangedDetails): void {
  const { feature, latest, plan, from } = details;
  if (!isJson) {
    const moved = from === undefined ? "" : `BA Step: ${from} → ${PUBLISH_STEP}\n`;
    const head = `nothing to publish: draft equals ${latest}\n${moved}`;
    context.writeOut(`${head}${PLAN_HEADING}\n${planText(plan)}`);
    return;
  }
  const move = from === undefined ? {} : { from, to: PUBLISH_STEP };
  const data = { feature, version: latest, unchanged: true, ...move, plan };
  context.writeOut(jsonEnvelope(true, data, []));
}

type Output = { readonly context: CliContext; readonly isJson: boolean };

function refuseUnsafe(error: unknown, output: Output): number {
  if (!(error instanceof UnsafePathError)) throw error;
  const message = `${escapeControls(error.message)}; publish never writes there`;
  writeUsageError(output.context, output.isJson, "usage/unsafe-path", message);
  return EXIT_USAGE;
}

/** Before a version is written: the state folder must be writable, else exit 3 and no version. */
async function checkStateDir(
  root: string,
  feature: string,
  output: Output,
): Promise<number | undefined> {
  try {
    await ensureStateDir(root, feature);
    return undefined;
  } catch (error) {
    return refuseUnsafe(error, output);
  }
}

/** Appends the Gate result to `state/ba.yaml`; returns an exit code when the write is unsafe. */
async function recordState(
  root: string,
  feature: string,
  existing: WorkflowState | undefined,
  result: GateResult,
  output: Output,
): Promise<number | undefined> {
  try {
    await recordGateResult(root, feature, existing, result);
    return undefined;
  } catch (error) {
    return refuseUnsafe(error, output);
  }
}

function reportPublished(
  context: CliContext,
  isJson: boolean,
  details: {
    readonly feature: string;
    readonly file: string;
    readonly version: ContractVersion;
    readonly plan: PublishPlan;
  },
): void {
  const { version, contentHash, readiness } = details.version;
  const { plan } = details;
  if (!isJson) {
    const result = `published ${version} (${contentHash}, readiness: ${readinessText(readiness)})`;
    context.writeOut(`${result}\n${PLAN_HEADING}\n${planText(plan)}`);
    return;
  }
  const data = {
    feature: details.feature,
    version,
    file: details.file,
    contentHash,
    readiness,
    plan,
  };
  context.writeOut(jsonEnvelope(true, data, []));
}

const CONFIG_FILE = ".continuum/config.yaml";

/**
 * The files the plan stages: config.yaml, every file of the feature the CLI loaded, and the
 * files this publish writes (`extra`). Repo-relative; the plan sorts them.
 */
function planFiles(feature: LoadedFeature, extra: readonly string[]): string[] {
  const loaded = [
    feature.contract,
    feature.testSpec,
    ...feature.decisions,
    ...feature.escalations,
    ...feature.defects,
    ...feature.signoffs,
    ...feature.states,
    ...feature.versions,
    // Written by `review record` and `review pull`, after the plan that published them.
    feature.reviewState,
    feature.commentLedger,
  ].flatMap((source) => (source === undefined ? [] : [source.file]));
  return [...new Set([CONFIG_FILE, ...loaded, ...extra])];
}

const OPEN_STATUS = "open";

/** The plan input for publishing (or retrying) `version` of `feature`. */
async function planInput(
  root: string,
  feature: LoadedFeature,
  version: ContractVersion,
  extra: readonly string[],
): Promise<PublishPlanInput> {
  const number = versionNumber(version.version);
  const history = feature.versions.map((source) => source.value);
  const isOpen = (source: { readonly value: { readonly status: string } }) =>
    source.value.status === OPEN_STATUS;
  return {
    feature: feature.id,
    version,
    previous: history.find((v) => v.version === versionName(number - 1)),
    decisions: feature.decisions.map((source) => source.value),
    open: {
      escalations: feature.escalations.filter(
        (source) => isOpen(source) && !isAnsweredForTester(feature, source.value),
      ).length,
      defects: feature.defects.filter(isOpen).length,
    },
    files: planFiles(feature, extra),
    gitDir: await findGitDir(root),
  };
}

/**
 * Writes the plan's message files under `<gitdir>/continuum/` (D36, amended; security: the CLI,
 * never the skill, never through a link, and out of reach of the plan's own branch switch),
 * after checking `.continuum/.work/`, where drafts live. Returns why it was refused, or
 * undefined.
 */
async function writeMessageFiles(root: string, plan: PublishPlan): Promise<string | undefined> {
  const work = await ensureWorkDir(root);
  if (work.kind === "unsafe") return work.message;
  for (const file of [plan.messageFiles.commit, plan.messageFiles.pullRequest]) {
    const problem = await writeMessageFile(root, file.path, file.text);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/**
 * The publish plan, or exit 3 after writing the error, with no plan: `plan/unsafe-argument`
 * when an argument (a message path under the git dir included) fails the character test,
 * `plan/unsafe-path` when `.continuum/.work/` fails its checks or `<gitdir>/continuum/` or a
 * message file is a link or not a folder or plain file. Both message files are written here.
 */
async function planOrRefuse(
  root: string,
  input: PublishPlanInput,
  output: Output,
): Promise<PublishPlan | number> {
  const plan = buildPublishPlan(input);
  if ("unsafe" in plan) {
    const names = plan.unsafe.map((value) => JSON.stringify(value)).join(", ");
    const message = `a git plan argument has characters outside [A-Za-z0-9._/@:=-]: ${names}; nothing was written`;
    writeUsageError(output.context, output.isJson, "plan/unsafe-argument", message);
    return EXIT_USAGE;
  }
  const problem = await writeMessageFiles(root, plan);
  if (problem === undefined) return plan;
  const message = `${escapeControls(problem)}; nothing was published`;
  writeUsageError(output.context, output.isJson, "plan/unsafe-path", message);
  return EXIT_USAGE;
}

/**
 * Exit 3 (`step/illegal-transition`) when the BA Step cannot reach publish (F1, D26), else
 * undefined. `check` has passed, so a BA state's Step is a BA Step (`state/unknown-step`).
 */
function refuseStep(state: WorkflowState | undefined, output: Output): number | undefined {
  const from = state?.currentStep as BaStep | undefined;
  if (from === undefined || publishMove(from) !== "refuse") return undefined;
  const legal = BA_TRANSITIONS[from].join(", ");
  const message = `cannot publish from Step ${from}; from ${from} the legal Steps are ${legal}`;
  writeUsageError(output.context, output.isJson, "step/illegal-transition", message);
  return EXIT_USAGE;
}

type Loaded = Exclude<Awaited<ReturnType<typeof loadFeature>>, number>;

interface Publishing {
  readonly root: string;
  readonly feature: LoadedFeature;
  readonly state: WorkflowState | undefined;
  readonly now: Date;
  readonly output: Output;
  /** The configured tie-breaker, so a reviewer-conflict is checked at publish too (REV-06). */
  readonly tieBreaker: RequiredReviewer | undefined;
}

/**
 * The draft equals the latest version: nothing is published, but the plan for the latest
 * version is emitted (a failed push can be retried) and the BA Step still moves to publish
 * from decompose, resolve-review or update (M1, F1, D26), with no new Gate result.
 */
async function publishUnchanged(job: Publishing, unchanged: Unchanged): Promise<number> {
  const { root, feature, state, output } = job;
  // The draft equals the latest version, so there is one.
  const latest = latestVersion(feature.versions.map((source) => source.value)) as ContractVersion;
  const plan = await planOrRefuse(root, await planInput(root, feature, latest, []), output);
  if (typeof plan === "number") return plan;
  const from = state?.currentStep as BaStep | undefined;
  const move = state !== undefined && publishMove(from) === "move" ? from : undefined;
  if (state !== undefined && move !== undefined) {
    try {
      await writeBaState(root, feature.id, moveStep(state, PUBLISH_STEP));
    } catch (error) {
      return refuseUnsafe(error, output);
    }
  }
  const details = { ...unchanged, feature: feature.id, plan, from: move };
  reportUnchanged(output.context, output.isJson, details);
  return EXIT_OK;
}

/** Writes `version` as v<N>, appends its Gate result and moves the Step; then reports. */
async function publishNew(job: Publishing, version: ContractVersion): Promise<number> {
  const { root, feature, state, output } = job;
  const extra = [`${feature.dir}/versions/${version.version}.yaml`, baStateFile(feature.id)];
  const plan = await planOrRefuse(root, await planInput(root, feature, version, extra), output);
  if (typeof plan === "number") return plan;
  const unsafe = await checkStateDir(root, feature.id, output);
  if (unsafe !== undefined) return unsafe;
  const outcome = await writeVersion(root, feature.id, version);
  if (outcome.kind !== "written") {
    return refuseWrite(output.context, output.isJson, version.version, outcome);
  }
  const result = gateResultOf(version, job.now);
  const failure = await recordState(root, feature.id, state, result, output);
  if (failure !== undefined) return failure;
  const details = { feature: feature.id, file: outcome.file, version, plan };
  reportPublished(output.context, output.isJson, details);
  return EXIT_OK;
}

function buildFrom(job: Publishing): ContractVersion | Unchanged {
  const { feature } = job;
  return buildVersion({
    // The contract loaded: a missing or broken one is an `invalid` finding, refused before.
    contract: (feature.contract as NonNullable<typeof feature.contract>).value,
    decisions: feature.decisions.map((source) => source.value),
    history: feature.versions.map((source) => source.value),
    readiness: readinessOf(feature, job.tieBreaker),
    now: job.now,
  });
}

/** Loads the feature and refuses invalid files or an illegal Step; else what publish works on. */
async function prepare(featureId: string, output: Output): Promise<Publishing | number> {
  const { context, isJson } = output;
  const loaded: Loaded | number = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_PUBLISHED);
  if (refused !== undefined) return refused;
  const state = feature.states.find((source) => source.file === baStateFile(feature.id))?.value;
  const illegal = refuseStep(state, output);
  if (illegal !== undefined) return illegal;
  const now = context.now?.() ?? new Date();
  return {
    root: repo.root,
    feature,
    state,
    now,
    output,
    tieBreaker: tieBreakerOf(repo.config?.value),
  };
}

export async function runPublish(
  featureId: string,
  options: PublishOptions,
  context: CliContext,
): Promise<number> {
  const job = await prepare(featureId, { context, isJson: options.json === true });
  if (typeof job === "number") return job;
  const result = buildFrom(job);
  return "refused" in result ? publishUnchanged(job, result) : publishNew(job, result);
}
