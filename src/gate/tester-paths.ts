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

const fold = (segments: readonly string[]): string[] =>
  segments.map((s) => s.normalize("NFC").toLowerCase());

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
  const target = segmentsOf(filePath);
  if (target === undefined) return { protected: false };
  let relative = target;
  if (filePath.startsWith("/")) {
    const root = segmentsOf(repoRoot);
    if (root === undefined || !startsWith(target, root)) return { protected: false };
    relative = target.slice(root.length);
  }
  const path = relative.join("/");
  return { protected: isTesterTestPath(path, dir), path };
}

/** The message `hook pre-edit` prints on exit 2. Only the repo path and the folder are quoted. */
export function testerPathMessage(path: string, dir: string): string {
  return `${HOOK_TESTER_TEST_PROTECTED}: ${path} is inside ${dir}, which only a Tester may change. Leave it, or raise a test-dispute.`;
}
