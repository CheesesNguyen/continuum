import { join } from "node:path";
import { checkReadiness } from "../../gate/readiness.ts";
import { createFileExclusive, UnsafePathError } from "../../io/atomic-write.ts";
import { repoRelative, versionsDir } from "../../io/layout.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { baStateFile, ensureStateDir, recordGateResult } from "../../io/state.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import { plural } from "../../render/plural.ts";
import type { ContractVersion, ReadinessSummary } from "../../schemas/contract-version.ts";
import type { GateResult, WorkflowState } from "../../schemas/workflow-state.ts";
import type { Unchanged } from "../../version/publish.ts";
import { buildVersion } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";

// `continuum publish <feature> [--json]`: turns the working draft (contract.yaml plus every
// Decision) into the next immutable Contract Version, `versions/v<N>.yaml` (CTRT-03, SC3).
// Refuses (exit 2) while any file of the repo is invalid, so a broken draft or a tampered
// history is never snapshotted; refuses (exit 3) when another publish created the same v<N>
// first (the file is created exclusively). A draft equal to the latest version is not an
// error: it exits 0 and writes nothing. The Readiness Gate result is recorded, never required
// (GATE 1 decision 2), in `state/ba.yaml` (CTRT-09).

export interface PublishOptions {
  readonly json?: boolean;
}

const NOT_PUBLISHED = "nothing published: fix the problems above first";

function readinessOf(feature: LoadedFeature): ReadinessSummary {
  const findings = checkReadiness(feature).length;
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

const MILLIS_SUFFIX = /\.\d{3}Z$/;

/** The Gate run of a published version, with the clock cut to the second. */
function gateResultOf(version: ContractVersion, now: Date): GateResult {
  const { readiness } = version;
  return {
    gate: "readiness",
    step: "publish",
    contractVersion: version.version,
    outcome: readiness.passed ? "passed" : "failed",
    at: now.toISOString().replace(MILLIS_SUFFIX, "Z"),
    findings: readiness.findings,
  };
}

function reportUnchanged(
  context: CliContext,
  isJson: boolean,
  details: Unchanged & { readonly feature: string },
): void {
  if (!isJson) {
    context.writeOut(`nothing to publish: draft equals ${details.latest}\n`);
    return;
  }
  const data = { feature: details.feature, version: details.latest, unchanged: true };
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
  details: { readonly feature: string; readonly file: string; readonly version: ContractVersion },
): void {
  const { version, contentHash, readiness } = details.version;
  if (!isJson) {
    context.writeOut(
      `published ${version} (${contentHash}, readiness: ${readinessText(readiness)})\n`,
    );
    return;
  }
  const data = { feature: details.feature, version, file: details.file, contentHash, readiness };
  context.writeOut(jsonEnvelope(true, data, []));
}

export async function runPublish(
  featureId: string,
  options: PublishOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_PUBLISHED);
  if (refused !== undefined) return refused;
  const now = context.now?.() ?? new Date();
  const result = buildVersion({
    // The contract loaded: a missing or broken one is an `invalid` finding, refused above.
    contract: (feature.contract as NonNullable<typeof feature.contract>).value,
    decisions: feature.decisions.map((source) => source.value),
    history: feature.versions.map((source) => source.value),
    readiness: readinessOf(feature),
    now,
  });
  if ("refused" in result) {
    reportUnchanged(context, isJson, { ...result, feature: feature.id });
    return EXIT_OK;
  }
  const unsafe = await checkStateDir(repo.root, feature.id, { context, isJson });
  if (unsafe !== undefined) return unsafe;
  const outcome = await writeVersion(repo.root, feature.id, result);
  if (outcome.kind !== "written") return refuseWrite(context, isJson, result.version, outcome);
  const state = feature.states.find((source) => source.file === baStateFile(feature.id));
  const failure = await recordState(
    repo.root,
    feature.id,
    state?.value,
    gateResultOf(result, now),
    { context, isJson },
  );
  if (failure !== undefined) return failure;
  reportPublished(context, isJson, { feature: feature.id, file: outcome.file, version: result });
  return EXIT_OK;
}
