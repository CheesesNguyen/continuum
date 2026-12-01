import { DEFAULT_TESTER_TESTS_DIR } from "../schemas/config.ts";

// The protected Tester tests folder (DEV-04). Pure path logic, no file system access: the
// caller (`hook pre-edit`, `verify`) handles symlinks, which these functions cannot see.
// Comparison ignores letter case, so a case-insensitive file system cannot hide a path; on a
// case-sensitive one this over-protects `Tests/Continuum/`, which is the safe side.

/** `hook pre-edit` refuses an edit inside the protected folder (exit 2). */
export const HOOK_TESTER_TEST_PROTECTED = "hook/tester-test-protected";

export type TesterPathCheck =
  { readonly protected: boolean; readonly path: string } | { readonly protected: false };

/** Segments of a `/`-separated path with `.`, empty and `..` resolved; undefined above the root. */
function segmentsOf(path: string): string[] | undefined {
  const out: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.pop() === undefined) return undefined;
      continue;
    }
    out.push(segment);
  }
  return out;
}

// Upper then lower case: `ſ` (long s) and `ﬀ` only reach ASCII through upper case, and APFS
// folds them, so lower case alone let `teſts/continuum/` past the check.
const fold = (segments: readonly string[]): string[] =>
  segments.map((s) => s.normalize("NFC").toUpperCase().toLowerCase());

function startsWith(target: readonly string[], prefix: readonly string[]): boolean {
  const t = fold(target);
  const p = fold(prefix);
  return p.length <= t.length && p.every((segment, i) => segment === t[i]);
}

/** True when the repo-relative `path` is the folder `dir` or anything under it. */
export function isTesterTestPath(path: string, dir: string = DEFAULT_TESTER_TESTS_DIR): boolean {
  const target = segmentsOf(path);
  const folder = segmentsOf(dir);
  if (target === undefined || folder === undefined) return false;
  return startsWith(target, folder);
}

// Tester-owned paths (Phase 6): the Tester folder and, in a feature folder, `test-spec.yaml`,
// `test-runs/` and `defects/`. `isTesterOwnedPath` is the protecting side (case-folded, `..`
// resolved, `\\` as `/`); `isTesterOwnedPathExact` is the allowing side for `verify/tester-scope`
// (byte for byte, refusing `.`, `..`, empty segments, `\\` and control characters).

const FEATURES = [".continuum", "features"];
const FEATURE_FILE = "test-spec.yaml";
const FEATURE_FOLDERS = ["test-runs", "defects"];

type Same = (a: string, b: string) => boolean;
const sameFolded: Same = (a, b) => fold([a])[0] === fold([b])[0];
const sameExact: Same = (a, b) => a === b;

/** `segments` is a Test Spec, TestRun or Defect path of `feature` (any feature when undefined). */
function isFeatureOwned(segments: readonly string[], feature: string | undefined, same: Same) {
  const [dot, features, id, first, ...rest] = segments;
  if (dot === undefined || features === undefined || id === undefined || first === undefined) {
    return false;
  }
  if (!same(dot, FEATURES[0] ?? "") || !same(features, FEATURES[1] ?? "")) return false;
  if (feature !== undefined && !same(id, feature)) return false;
  if (rest.length === 0 && same(first, FEATURE_FILE)) return true;
  return FEATURE_FOLDERS.some((folder) => same(first, folder));
}

function isUnder(target: readonly string[], prefix: readonly string[], same: Same): boolean {
  return prefix.length <= target.length && prefix.every((s, i) => same(s, target[i] ?? ""));
}

/** True when the repo-relative `path` is Tester-owned: protecting side, folded. */
export function isTesterOwnedPath(
  path: string,
  dir: string = DEFAULT_TESTER_TESTS_DIR,
  feature?: string,
): boolean {
  const target = segmentsOf(path.replaceAll("\\", "/"));
  const folder = segmentsOf(dir);
  if (target === undefined || folder === undefined) return false;
  return isUnder(target, folder, sameFolded) || isFeatureOwned(target, feature, sameFolded);
}

// eslint-disable-next-line no-control-regex
const UNCLEAN = /[\\\u0000-\u001f\u007f]/;

/** True when `path` is, byte for byte and with no `.`/`..`/empty segment, Tester-owned for `feature`. */
export function isTesterOwnedPathExact(path: string, dir: string, feature: string): boolean {
  if (UNCLEAN.test(path)) return false;
  const target = path.split("/");
  if (target.some((s) => s === "" || s === "." || s === "..")) return false;
  const folder = dir.split("/").filter((s) => s !== "");
  if (folder.length > 0 && isUnder(target, folder, sameExact)) return true;
  return isFeatureOwned(target, feature, sameExact);
}

/**
 * Checks a path from a hook input, absolute or relative to `repoRoot`. A path that resolves
 * outside the repo is not protected (and carries no repo path).
 */
export function checkTesterPath(
  filePath: string,
  repoRoot: string,
  dir: string = DEFAULT_TESTER_TESTS_DIR,
): TesterPathCheck {
  if (filePath === "") return { protected: false };
  const absolute = filePath.startsWith("/") ? filePath : `${repoRoot}/${filePath}`;
  const target = segmentsOf(absolute);
  const root = segmentsOf(repoRoot);
  if (target === undefined || root === undefined || !startsWith(target, root)) {
    return { protected: false };
  }
  const path = target.slice(root.length).join("/");
  return { protected: isTesterTestPath(path, dir), path };
}

/** The message `hook pre-edit` prints on exit 2. Only the repo path and the folder are quoted. */
export function testerPathMessage(path: string, dir: string): string {
  return `${HOOK_TESTER_TEST_PROTECTED}: ${path} is inside ${dir}, which only a Tester may change. Leave it, or raise a test-dispute.`;
}
