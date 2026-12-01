import { renderKiroRequirements } from "../../adapters/kiro/spec-render.ts";
import { UnsafePathError } from "../../io/atomic-write.ts";
import type { LoadedRepo } from "../../io/repo.ts";
import { readSpec, specRelativePath, writeSpec } from "../../io/spec-write.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import { latestVersion } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";

// `continuum export kiro-spec <feature> [--contract-version vN] [--json]` (HOST-04, SC3): renders one
// published Contract Version as `.kiro/specs/<feature>/requirements.md`. One-way derived output:
// nothing reads it back, and a hand edit is overwritten and reported (`edited: true`, ADR-0002).
// Exit 2 while any file is invalid, exit 3 for a usage error or an unsafe path.

export interface ExportKiroSpecOptions {
  readonly json?: boolean;
  readonly contractVersion?: string;
}

const NOT_EXPORTED = "nothing exported: fix the problems above first";
const FEATURE_PATTERN = /^[a-z0-9][a-z0-9-]*$/u;
/** The first line of a generated file: feature, version and content hash. */
const HEADER = /^<!-- continuum: generated from (\S+) (v\d+) (sha256:[0-9a-f]+);/u;

interface Problem {
  readonly rule: string;
  readonly message: string;
}

function chooseVersion(
  versions: readonly ContractVersion[],
  feature: string,
  wanted: string | undefined,
): ContractVersion | Problem {
  if (wanted !== undefined) {
    const found = versions.find((version) => version.version === wanted);
    if (found !== undefined) return found;
    const message = `unknown version ${JSON.stringify(wanted)}: no versions/${wanted}.yaml in feature ${JSON.stringify(feature)}`;
    return { rule: "usage/unknown-version", message };
  }
  const latest = latestVersion(versions);
  if (latest !== undefined) return latest;
  const message = `feature ${JSON.stringify(feature)} has no published version to export; run publish first`;
  return { rule: "usage/no-version", message };
}

/**
 * True unless `existing` is exactly what this CLI generated: it names a published version of
 * this feature with the same hash, and equals that version rendered again.
 */
function isEdited(existing: string, versions: readonly ContractVersion[], repo: LoadedRepo) {
  const match = HEADER.exec(existing);
  const named = versions.find((v) => v.version === match?.[2] && v.contentHash === match[3]);
  if (named === undefined) return true;
  const language = (repo.config as NonNullable<LoadedRepo["config"]>).value.language;
  return existing !== renderKiroRequirements(named, language);
}

export async function runExportKiroSpec(
  featureId: string,
  options: ExportKiroSpecOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  if (!FEATURE_PATTERN.test(featureId)) {
    const message = `unknown feature ${JSON.stringify(featureId)}: no folder .continuum/features/${featureId}/`;
    writeUsageError(context, isJson, "usage/unknown-feature", message);
    return EXIT_USAGE;
  }
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_EXPORTED);
  if (refused !== undefined) return refused;
  const versions = feature.versions.map((source) => source.value);
  const chosen = chooseVersion(versions, feature.id, options.contractVersion);
  if ("rule" in chosen) {
    writeUsageError(context, isJson, chosen.rule, chosen.message);
    return EXIT_USAGE;
  }
  const language = (repo.config as NonNullable<LoadedRepo["config"]>).value.language;
  const text = renderKiroRequirements(chosen, language);
  try {
    const existing = await readSpec(repo.root, feature.id);
    const unchanged = existing === text;
    const edited = existing !== undefined && !unchanged && isEdited(existing, versions, repo);
    if (!unchanged) await writeSpec(repo.root, feature.id, text);
    const file = specRelativePath(feature.id);
    const data = { feature: feature.id, version: chosen.version, file, edited, unchanged };
    context.writeOut(isJson ? jsonEnvelope(true, data, []) : textReport(data));
    return EXIT_OK;
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    const message = `${escapeControls(error.message)}; export never writes there`;
    writeUsageError(context, isJson, "usage/unsafe-path", message);
    return EXIT_USAGE;
  }
}

interface Report {
  readonly feature: string;
  readonly version: string;
  readonly file: string;
  readonly edited: boolean;
  readonly unchanged: boolean;
}

function textReport(data: Report): string {
  const file = escapeControls(data.file);
  if (data.unchanged) return `${file} is already up to date (${data.version})\n`;
  const note = data.edited ? "; a hand-edited file was overwritten" : "";
  return `wrote ${file} (${data.feature} ${data.version})${note}\n`;
}
