import type { Finding } from "../gate/report.ts";
import type { LoadedFeature, LoadedRepo } from "../io/repo.ts";
import { loadRepo } from "../io/repo.ts";
import { findRepoRoot } from "../io/repo-root.ts";
import { collectFindings } from "./commands/check.ts";
import type { CliContext } from "./context.ts";
import { EXIT_INVALID_FILES, EXIT_USAGE } from "./exit-codes.ts";
import { formatFindingLine, jsonEnvelope, repoProblem, writeUsageError } from "./output.ts";

// Shared by the commands that read a repo and then act on it (`status`, `publish`, `diff`):
// find and load the repo (or one feature), and refuse to go on while any file is invalid. Each
// problem is written in the command's output format and returned as its exit code.

/** The repo with every feature, or only `feature`; or exit 3 after writing the usage error. */
export async function loadRepoFor(
  feature: string | undefined,
  isJson: boolean,
  context: CliContext,
): Promise<LoadedRepo | number> {
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  const readText = context.readText === undefined ? {} : { readText: context.readText };
  const repo = await loadRepo(
    search.root,
    feature === undefined ? readText : { ...readText, feature },
  );
  if (feature === undefined || repo.features.length > 0) return repo;
  const message = `unknown feature ${JSON.stringify(feature)}: no folder .continuum/features/${feature}/`;
  writeUsageError(context, isJson, "usage/unknown-feature", message);
  return EXIT_USAGE;
}

export interface LoadedFeatureRepo {
  readonly repo: LoadedRepo;
  readonly feature: LoadedFeature;
}

/** The repo loaded for one feature, with that feature; or exit 3 after writing the error. */
export async function loadFeature(
  feature: string,
  isJson: boolean,
  context: CliContext,
): Promise<LoadedFeatureRepo | number> {
  const repo = await loadRepoFor(feature, isJson, context);
  if (typeof repo === "number") return repo;
  // loadRepoFor returns a repo for a named feature only when that feature loaded.
  return { repo, feature: repo.features[0] as LoadedFeature };
}

/**
 * Writes every `invalid` finding and returns exit 2, or returns undefined when there is none.
 * Text output ends with `trailer`, the sentence saying what the command did not do.
 */
export function refuseInvalid(
  repo: LoadedRepo,
  isJson: boolean,
  context: CliContext,
  trailer: string,
): number | undefined {
  const invalid = collectFindings(repo).filter((finding: Finding) => finding.kind === "invalid");
  if (invalid.length === 0) return undefined;
  context.writeOut(
    isJson
      ? jsonEnvelope(false, null, invalid)
      : [...invalid.map(formatFindingLine), trailer, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}
