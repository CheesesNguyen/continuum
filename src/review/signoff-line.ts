import type { ContentHash, ContractVersionRef, FeatureId } from "../schemas/common.ts";

// The Sign-off line a Required Reviewer posts as a footer comment on the Review Surface:
//   continuum sign-off <feature> v<N> sha256:<first 16 hex of contentHash>
// A new Contract Version changes the version and the hash, so earlier Sign-offs stop matching.

const HASH_PREFIX_HEX_LENGTH = 16;
const HASH_SCHEME = "sha256:";

const LINE_PATTERN = new RegExp(
  String.raw`^continuum sign-off ([a-z0-9]+(?:-[a-z0-9]+)*) (v[1-9][0-9]*) (sha256:[0-9a-f]{${String(HASH_PREFIX_HEX_LENGTH)}})$`,
  "u",
);

export interface ParsedSignoffLine {
  readonly feature: string;
  readonly contractVersion: string;
  /** `sha256:` and the first 16 hex digits of the content hash. */
  readonly hashPrefix: string;
}

/** The hash as it appears in the line: `sha256:` and its first 16 hex digits. */
function hashPrefix(contentHash: ContentHash): string {
  return contentHash.slice(0, HASH_SCHEME.length + HASH_PREFIX_HEX_LENGTH);
}

export function signoffLine(
  feature: FeatureId,
  contractVersion: ContractVersionRef,
  contentHash: ContentHash,
): string {
  return `continuum sign-off ${feature} ${contractVersion} ${hashPrefix(contentHash)}`;
}

/** Parses a line after collapsing whitespace; `undefined` when it is not exactly the grammar. */
export function parseSignoffLine(text: string): ParsedSignoffLine | undefined {
  const match = LINE_PATTERN.exec(text.replace(/\s+/gu, " ").trim());
  if (match === null) return undefined;
  const [, feature, contractVersion, prefix] = match;
  if (feature === undefined || contractVersion === undefined || prefix === undefined) {
    return undefined;
  }
  return { feature, contractVersion, hashPrefix: prefix };
}
