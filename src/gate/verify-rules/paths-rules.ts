import { outOfScope } from "../../handoff/scope.ts";
import type { Config } from "../../schemas/config.ts";
import { DEFAULT_TESTER_TESTS_DIR } from "../../schemas/config.ts";
import type { Finding } from "../report.ts";
import { isTesterOwnedPath, isTesterTestPath } from "../tester-paths.ts";
import { fold, isContinuumPath, isExempt, withSlashes } from "./paths.ts";

// The `verify` rules that read only the changed paths, the branch and the PR author, against
// the trusted config (P5-11). Pure. Every path here is already unquoted from git's form.

const CI_WORKFLOWS_DIR = ".github/workflows";
const CI_CONTINUUM_DIR = ".github/continuum/";
const CI_WORKFLOW_FILE = /^continuum-.*\.ya?ml$/;
const q = (value: string): string => JSON.stringify(value);

const finding = (rule: string, file: string, message: string): Finding => ({
  rule,
  kind: "gate",
  file,
  message,
});

/** The changed paths that are code: outside `.continuum/` and outside the trusted exempt paths. */
export function codePaths(paths: readonly string[], trusted: Config): string[] {
  const exempt = trusted.dev?.exemptPaths ?? [];
  return paths.filter((path) => !isContinuumPath(path) && !isExempt(path, exempt));
}

/** `verify/no-feature`: code from a branch that is not `dev/<feature>` of a feature on the base. */
export function noFeature(code: readonly string[], featureOnBase: string | undefined): Finding[] {
  if (featureOnBase !== undefined) return [];
  return code.map((path) =>
    finding(
      "verify/no-feature",
      path,
      `${q(path)} is code, and the branch is not dev/<feature> for a feature on the base branch: work on dev/<feature>, or add the path prefix to dev.exemptPaths in its own pull request`,
    ),
  );
}

/** `verify/handoff-scope`: a `ba/<feature>` pull request touches a path outside `.continuum/`. */
export function handoffScope(paths: readonly string[], branch: string | undefined): Finding[] {
  if (branch?.startsWith("ba/") !== true) return [];
  return outOfScope(paths).map((path) =>
    finding(
      "verify/handoff-scope",
      path,
      `${q(path)} is outside .continuum/; a BA pull request changes only .continuum/`,
    ),
  );
}

function isCiPath(path: string): boolean {
  if (isTesterTestPath(withSlashes(path), CI_CONTINUUM_DIR)) return true;
  if (!isTesterTestPath(withSlashes(path), CI_WORKFLOWS_DIR)) return false;
  const name = fold(path).split("/").at(-1) ?? "";
  return CI_WORKFLOW_FILE.test(name);
}

/** `verify/ci-changed`: the Continuum CI files change. */
export function ciChanged(paths: readonly string[]): Finding[] {
  return paths
    .filter(isCiPath)
    .map((path) =>
      finding(
        "verify/ci-changed",
        path,
        `${q(path)} is a Continuum CI file; change CI files in their own pull request`,
      ),
    );
}

/**
 * `verify/tester-test-edited`: a Tester-owned path changes (the trusted Tester folder, or any
 * feature's `test-spec.yaml`, `test-runs/`, `defects/`) and the author is no trusted Tester.
 */
export function testerTestEdited(
  paths: readonly string[],
  trusted: Config,
  prAuthor: string | undefined,
): Finding[] {
  const tests = trusted.dev?.testerTests;
  const dir = tests?.dir ?? DEFAULT_TESTER_TESTS_DIR;
  const testers = (tests?.testers ?? []).map((login) => login.toLowerCase());
  if (prAuthor !== undefined && testers.includes(prAuthor.toLowerCase())) return [];
  const who =
    prAuthor === undefined
      ? "no --pr-author was given"
      : `${q(prAuthor)} is not a Tester in the trusted config`;
  return paths
    .filter((path) => isTesterOwnedPath(withSlashes(path), dir))
    .map((path) =>
      finding(
        "verify/tester-test-edited",
        path,
        `only a trusted Tester may change ${q(path)} (the Tester tests folder ${dir}, a Test Spec, a TestRun or a Defect), and ${who}; leave it to the Tester and raise a test-dispute`,
      ),
    );
}
