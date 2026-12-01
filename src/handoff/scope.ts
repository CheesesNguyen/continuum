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

/**
 * The changed paths in a `--changed-files` text. A plain line is one path (`git diff
 * --no-renames --name-only`). A line with tabs is `git diff --name-status` output: the status,
 * then one path, or two for a rename or copy. Both paths count, because rename detection would
 * otherwise show only the new path and hide a file moved in from outside `.continuum/`.
 */
export function parseChangedPaths(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line !== "")
    .flatMap((line) => (line.includes("\t") ? line.split("\t").slice(1) : [line]));
}
