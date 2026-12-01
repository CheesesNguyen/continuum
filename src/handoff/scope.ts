// The handoff scope check (HND-01): only a pull request that touches nothing but `.continuum/`
// may be merged by the handoff. Pure: the CI job or the DEV gives the changed paths
// (`git diff --name-only <base>...<head>`).

const SCOPE_PREFIX = ".continuum/";
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARACTER = /[\\\u0000-\u001f\u007f]/;

const isInside = (path: string): boolean =>
  path.startsWith(SCOPE_PREFIX) &&
  path.length > SCOPE_PREFIX.length &&
  !path.split("/").includes("..") &&
  !UNSAFE_CHARACTER.test(path);

/** The changed paths outside `.continuum/` (a path with `..`, a backslash or a control character counts as outside), sorted. */
export function outOfScope(paths: readonly string[]): string[] {
  return [...new Set(paths.filter((path) => !isInside(path)))].sort();
}

const SINGLE_PATH_STATUS = /^[AMDTUX]$/;
const TWO_PATH_STATUS = /^[RC][0-9]{0,3}$/;

/** The paths of one line: `--name-status` form only with a strict status and the right count. */
function pathsOfLine(line: string): string[] {
  const fields = line.split("\t");
  const [status = "", ...paths] = fields;
  if (SINGLE_PATH_STATUS.test(status) && paths.length === 1) return paths;
  if (TWO_PATH_STATUS.test(status) && paths.length === 2) return paths;
  // Anything else, including a plain name with a tab in it, is one path: outOfScope refuses it.
  return [line];
}

/**
 * The changed paths in a `--changed-files` text. A plain line is one path (`git diff
 * --no-renames --name-only`). A line in `git diff --name-status` form is a strict status, then
 * one path (A, M, D, T, U, X), or two for a rename or copy (R, C). Both paths count, because
 * rename detection would otherwise show only the new path and hide a file moved in from outside
 * `.continuum/`. A line that fits neither form stays whole and is out of scope.
 */
export function parseChangedPaths(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line !== "")
    .flatMap(pathsOfLine);
}
