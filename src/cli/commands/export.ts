import { buildDocx } from "../../export/docx.ts";
import { writeExportFile } from "../../io/export-write.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import { latestVersion } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";

// `continuum export docx <feature> [v<N>] [--json]` (REV-07, SC6): a published Contract Version
// as a Word document at `.continuum/.work/export/<feature>-v<N>.docx`, in the Contract language,
// with one Sign-off row per Required Reviewer. Read-only on the repo's files; the same version
// always gives the same bytes. Exit 2 while any file is invalid (nothing written), 3 for an
// unknown feature or version, a feature with no published version, or an unsafe path.

export interface ExportDocxOptions {
  readonly json?: boolean;
}

const NOT_EXPORTED = "nothing exported: fix the problems above first";

interface Problem {
  readonly rule: string;
  readonly message: string;
}

/** The version to export: `version` as named, else the latest; or the problem. */
function versionToExport(
  feature: LoadedFeature,
  version: string | undefined,
): ContractVersion | Problem {
  const all = feature.versions.map((source) => source.value);
  if (version === undefined) {
    const latest = latestVersion(all);
    if (latest !== undefined) return latest;
    const message = `feature ${JSON.stringify(feature.id)} has no published version to export; run publish first`;
    return { rule: "usage/no-version", message };
  }
  const found = all.find((candidate) => candidate.version === version);
  if (found !== undefined) return found;
  const message = `unknown version ${JSON.stringify(version)}: no versions/${version}.yaml in feature ${JSON.stringify(feature.id)}`;
  return { rule: "usage/unknown-version", message };
}

export async function runExportDocx(
  featureId: string,
  version: string | undefined,
  options: ExportDocxOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_EXPORTED);
  if (refused !== undefined) return refused;
  const chosen = versionToExport(feature, version);
  if ("rule" in chosen) {
    writeUsageError(context, isJson, chosen.rule, chosen.message);
    return EXIT_USAGE;
  }
  // No invalid finding, so config.yaml loaded.
  const config = (repo.config as NonNullable<typeof repo.config>).value;
  const bytes = await buildDocx({
    version: chosen,
    language: config.language,
    reviewers: config.requiredReviewers ?? [],
    decisions: feature.decisions.map((source) => source.value),
  });
  const written = await writeExportFile(repo.root, `${feature.id}-${chosen.version}.docx`, bytes);
  if (written.kind === "unsafe") {
    const message = `${escapeControls(written.message)}; export never writes there`;
    writeUsageError(context, isJson, "export/unsafe-path", message);
    return EXIT_USAGE;
  }
  const data = {
    feature: feature.id,
    version: chosen.version,
    file: written.file,
    bytes: bytes.length,
  };
  context.writeOut(
    isJson ? jsonEnvelope(true, data, []) : `exported ${escapeControls(written.file)}\n`,
  );
  return EXIT_OK;
}
