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
