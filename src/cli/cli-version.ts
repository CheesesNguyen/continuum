// What `continuum --version` prints. A compiled binary carries the build it came from, so two
// builds can be told apart. `scripts/build-binaries.ts` asks git once and passes the answer to
// `bun build --define`; the CLI never runs git. Run from source, the name is not defined.
// Files that are committed (the install manifest) keep the plain package version.

declare const CONTINUUM_BUILD_ID: string | undefined;

/** The build ID from `git rev-parse --short HEAD` and `git status --porcelain`; undefined output means git failed. */
export function buildIdFrom(commit: string | undefined, status: string | undefined): string {
  const id = commit?.trim() ?? "";
  if (id === "" || status === undefined) return "unknown";
  return status.trim() === "" ? id : `${id}.dirty`;
}

export function formatVersion(packageVersion: string, buildId: string | undefined): string {
  return buildId === undefined ? packageVersion : `${packageVersion}+${buildId}`;
}

export function cliVersion(packageVersion: string): string {
  const buildId = typeof CONTINUUM_BUILD_ID === "string" ? CONTINUUM_BUILD_ID : undefined;
  return formatVersion(packageVersion, buildId);
}
