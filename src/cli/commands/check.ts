import { checkIntegrity } from "../../gate/integrity.ts";
import type { Config, RequiredReviewer } from "../../schemas/config.ts";
import { checkReadiness } from "../../gate/readiness.ts";
import type { Finding } from "../../gate/report.ts";
import { sortFindings } from "../../gate/report.ts";
import type { LoadedRepo } from "../../io/repo.ts";
import { loadRepo } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { plural } from "../../render/plural.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import {
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  repoProblem,
  writeUsageError,
} from "../output.ts";

// `continuum check [feature] [--json]`: loads every file of every feature (or one feature) and
// reports YAML/schema problems and integrity findings, then runs the Readiness Gate on each
// feature whose files are structurally valid. Exit 2 when any file is invalid, else 1 when any
// Readiness Gate rule fails, else 0.

export interface CheckOptions {
  readonly json?: boolean;
}

/** Whether `file` is the feature folder itself or a file inside it. */
function isInFeature(file: string, dir: string): boolean {
  return file === dir || file.startsWith(`${dir}/`);
}

/** The reviewer named by `tieBreaker`, if any; the schema guarantees it is a Required Reviewer. */
export function tieBreakerOf(config: Config | undefined): RequiredReviewer | undefined {
  return config?.requiredReviewers?.find((reviewer) => reviewer.id === config.tieBreaker);
}

/** Readiness Gate findings for each feature with no `invalid` finding (structure first). */
function gateFindings(repo: LoadedRepo, structural: readonly Finding[]): Finding[] {
  const invalidFiles = [
    ...new Set(structural.filter((f) => f.kind === "invalid").map((f) => f.file)),
  ];
  return repo.features
    .filter((feature) => !invalidFiles.some((file) => isInFeature(file, feature.dir)))
    .flatMap((feature) =>
      checkReadiness({ ...feature, tieBreaker: tieBreakerOf(repo.config?.value) }),
    );
}

/** Every problem in the loaded repo: load errors, integrity and Readiness Gate findings, sorted. */
export function collectFindings(repo: LoadedRepo): Finding[] {
  const loadErrors = [...repo.errors, ...repo.features.flatMap((feature) => feature.errors)];
  const structural = [...loadErrors.map(loadErrorToFinding), ...checkIntegrity(repo.features)];
  return sortFindings([...structural, ...gateFindings(repo, structural)]);
}

/** 2 when any finding is `invalid`, else 1 when any is `gate`, else 0. */
export function exitCodeFor(findings: readonly Finding[]): number {
  if (findings.some((finding) => finding.kind === "invalid")) return EXIT_INVALID_FILES;
  return findings.length > 0 ? EXIT_GATE_FAILED : EXIT_OK;
}

function textReport(featureCount: number, findings: readonly Finding[]): string {
  const lines = findings.map(formatFindingLine);
  const outcome = findings.length === 0 ? "no problems" : plural(findings.length, "problem");
  return [...lines, `${plural(featureCount, "feature")} checked: ${outcome}`, ""].join("\n");
}

export async function runCheck(
  feature: string | undefined,
  options: CheckOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  const loadOptions = context.readText === undefined ? {} : { readText: context.readText };
  const repo = await loadRepo(
    search.root,
    feature === undefined ? loadOptions : { ...loadOptions, feature },
  );
  if (feature !== undefined && repo.features.length === 0) {
    const message = `unknown feature "${feature}": no folder .continuum/features/${feature}/`;
    writeUsageError(context, isJson, "usage/unknown-feature", message);
    return EXIT_USAGE;
  }
  const findings = collectFindings(repo);
  const data = { features: repo.features.map((loaded) => loaded.id) };
  context.writeOut(
    isJson
      ? jsonEnvelope(findings.length === 0, data, findings)
      : textReport(repo.features.length, findings),
  );
  return exitCodeFor(findings);
}
