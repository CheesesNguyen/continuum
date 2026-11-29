import { join } from "node:path";
import { checkReadiness } from "../../gate/readiness.ts";
import type { Finding } from "../../gate/report.ts";
import { createFileExclusive, UnsafePathError } from "../../io/atomic-write.ts";
import { repoRelative, versionsDir } from "../../io/layout.ts";
import type { LoadedFeature, LoadedRepo } from "../../io/repo.ts";
import { loadRepo } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import type { ContractVersion, ReadinessSummary } from "../../schemas/contract-version.ts";
import { buildVersion } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  repoProblem,
  writeUsageError,
} from "../output.ts";
import { collectFindings } from "./check.ts";

// `continuum publish <feature> [--json]`: turns the working draft (contract.yaml plus every
// Decision) into the next immutable Contract Version, `versions/v<N>.yaml` (CTRT-03, SC3).
// Refuses (exit 2) while any file of the repo is invalid, so a broken draft or a tampered
// history is never snapshotted; refuses (exit 3) when the draft equals the latest version, and
// when another publish created the same v<N> first (the file is created exclusively). The
// Readiness Gate result is recorded, never required (GATE 1 decision 2).

export interface PublishOptions {
  readonly json?: boolean;
}

const NOT_PUBLISHED = "nothing published: fix the problems above first";

const plural = (count: number, word: string): string =>
  `${String(count)} ${word}${count === 1 ? "" : "s"}`;

function readinessOf(feature: LoadedFeature): ReadinessSummary {
  const findings = checkReadiness(feature).length;
  return { passed: findings === 0, findings };
}

function readinessText(readiness: ReadinessSummary): string {
  return readiness.passed ? "passed" : plural(readiness.findings, "finding");
}

/** Loads the repo for `feature`, or writes a usage error and returns its exit code. */
async function loadFor(feature: string, isJson: boolean, context: CliContext) {
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  const readText = context.readText === undefined ? {} : { readText: context.readText };
  const repo = await loadRepo(search.root, { ...readText, feature });
  const [loaded] = repo.features;
  if (loaded !== undefined) return { repo, feature: loaded };
  const message = `unknown feature ${JSON.stringify(feature)}: no folder .continuum/features/${feature}/`;
  writeUsageError(context, isJson, "usage/unknown-feature", message);
  return EXIT_USAGE;
}

/** Writes every `invalid` finding and returns exit 2, or returns undefined when there is none. */
function refuseInvalid(repo: LoadedRepo, isJson: boolean, context: CliContext) {
  const invalid = collectFindings(repo).filter((finding: Finding) => finding.kind === "invalid");
  if (invalid.length === 0) return undefined;
  context.writeOut(
    isJson
      ? jsonEnvelope(false, null, invalid)
      : [...invalid.map(formatFindingLine), NOT_PUBLISHED, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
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
  const loaded = await loadFor(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context);
  if (refused !== undefined) return refused;
  const result = buildVersion({
    // The contract loaded: a missing or broken one is an `invalid` finding, refused above.
    contract: (feature.contract as NonNullable<typeof feature.contract>).value,
    decisions: feature.decisions.map((source) => source.value),
    history: feature.versions.map((source) => source.value),
    readiness: readinessOf(feature),
    now: context.now?.() ?? new Date(),
  });
  if ("refused" in result) {
    const message = `nothing to publish: draft equals ${result.latest}`;
    writeUsageError(context, isJson, "publish/unchanged", message);
    return EXIT_USAGE;
  }
  const outcome = await writeVersion(repo.root, feature.id, result);
  if (outcome.kind !== "written") return refuseWrite(context, isJson, result.version, outcome);
  reportPublished(context, isJson, { feature: feature.id, file: outcome.file, version: result });
  return EXIT_OK;
}
