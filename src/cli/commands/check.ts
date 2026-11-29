import { checkIntegrity } from "../../gate/integrity.ts";
import type { Finding } from "../../gate/report.ts";
import { sortFindings } from "../../gate/report.ts";
import type { LoadedRepo } from "../../io/repo.ts";
import { findRepoRoot, loadRepo } from "../../io/repo.ts";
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
// reports YAML/schema problems and integrity findings. Exit 2 when any file is invalid, else 1
// when any Readiness Gate rule fails (none are wired yet), else 0.

export interface CheckOptions {
  readonly json?: boolean;
}

/** Every problem in the loaded repo: load errors and integrity findings, sorted. */
export function collectFindings(repo: LoadedRepo): Finding[] {
  const loadErrors = [...repo.errors, ...repo.features.flatMap((feature) => feature.errors)];
  return sortFindings([...loadErrors.map(loadErrorToFinding), ...checkIntegrity(repo.features)]);
}

/** 2 when any finding is `invalid`, else 1 when any is `gate`, else 0. */
export function exitCodeFor(findings: readonly Finding[]): number {
  if (findings.some((finding) => finding.kind === "invalid")) return EXIT_INVALID_FILES;
  return findings.length > 0 ? EXIT_GATE_FAILED : EXIT_OK;
}

const plural = (count: number, word: string): string =>
  `${String(count)} ${word}${count === 1 ? "" : "s"}`;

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
