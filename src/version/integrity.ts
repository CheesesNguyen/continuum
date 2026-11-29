import type { Finding } from "../gate/report.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import type { SignoffRecord } from "../schemas/signoff.ts";
import { decisionHash, versionHash, versionName, versionNumber } from "./publish.ts";

// Integrity of a feature's published Contract Versions (CTRT-03, SC3): each version still hashes
// to what was recorded, versions run v1..vN chained by `previous`, each file is named after its
// version, and every Decision a version lists still exists and is unchanged. Pure; called from
// the integrity pass in gate/integrity.ts. Every finding is `invalid`. Values from user files
// that are not schema-checked IDs are quoted with JSON.stringify, so control characters arrive
// escaped.

/** One loaded file with a position lookup (structurally the loader's `LoadedFile`). */
export interface VersionSource<T> {
  /** Repo-relative path with `/` separators. */
  readonly file: string;
  readonly value: T;
  readonly locate: (
    path: readonly PropertyKey[],
    target?: "value" | "key",
  ) => {
    readonly line: number;
    readonly column: number;
  };
}

export interface VersionsInput {
  readonly versions: readonly VersionSource<ContractVersion>[];
  readonly decisions: readonly VersionSource<Decision>[];
  /** Sources with a file that did not load; `versions` and `decisions` skip rules that need all. */
  readonly failed: ReadonlySet<string>;
}

type Path = readonly PropertyKey[];

const q = (value: string): string => JSON.stringify(value);

function at<T>(
  source: VersionSource<T>,
  path: Path,
  rule: string,
  message: string,
  itemId?: string,
) {
  const finding: Finding = {
    rule,
    kind: "invalid",
    file: source.file,
    ...source.locate(path),
    message,
  };
  return itemId === undefined ? finding : { ...finding, itemId };
}

function byNumber(versions: readonly VersionSource<ContractVersion>[]) {
  return [...versions].sort(
    (a, b) => versionNumber(a.value.version) - versionNumber(b.value.version),
  );
}

function fileName(source: VersionSource<ContractVersion>): Finding[] {
  const expected = `${source.value.version}.yaml`;
  const name = source.file.slice(source.file.lastIndexOf("/") + 1);
  if (name === expected) return [];
  const message = `Contract Version ${source.value.version} must be stored as ${q(expected)}, not ${q(name)}`;
  return [at(source, ["version"], "version/file-name", message)];
}

function hashMismatch(source: VersionSource<ContractVersion>): Finding[] {
  const { contract, decisions, contentHash, version } = source.value;
  if (versionHash(contract, decisions) === contentHash) return [];
  const message = `Contract Version ${version} was modified after publishing`;
  return [at(source, ["contentHash"], "version/hash-mismatch", message)];
}

/** `previous` must be null for v1, else name v<N-1> and, when v<N-1> is present, its hash. */
function chainProblem(version: ContractVersion, prior: ContractVersion | undefined) {
  const number = versionNumber(version.version);
  const { previous } = version;
  if (number === 1) {
    return previous === null
      ? undefined
      : `v1 is the first Contract Version, so previous must be null`;
  }
  const expected = versionName(number - 1);
  if (previous?.version !== expected) {
    return `${version.version}.previous must name ${expected}, not ${previous?.version ?? "null"}`;
  }
  if (prior === undefined || prior.contentHash === previous.contentHash) return undefined;
  return `${version.version}.previous.contentHash does not match ${expected}: ${expected} was replaced after ${version.version} was published`;
}

function chain(sorted: readonly VersionSource<ContractVersion>[]): Finding[] {
  const byName = new Map(sorted.map((source) => [source.value.version, source.value]));
  return sorted.flatMap((source) => {
    const prior = byName.get(versionName(versionNumber(source.value.version) - 1));
    const message = chainProblem(source.value, prior);
    return message === undefined ? [] : [at(source, ["previous"], "version/chain", message)];
  });
}

function gap(sorted: readonly VersionSource<ContractVersion>[], failed: ReadonlySet<string>) {
  const last = sorted.at(-1);
  if (last === undefined || failed.has("versions")) return [];
  const present = new Set(sorted.map((source) => versionNumber(source.value.version)));
  const max = versionNumber(last.value.version);
  const missing = Array.from({ length: max }, (_, i) => i + 1).filter((n) => !present.has(n));
  if (missing.length === 0) return [];
  const message = `Contract Versions must run v1 to ${last.value.version} with no gaps; missing: ${missing.map(versionName).join(", ")}`;
  return [at(last, ["version"], "version/gap", message)];
}

/** A listed Decision that no longer exists: one finding at its entry in each version. */
function deletedDecisions(
  sorted: readonly VersionSource<ContractVersion>[],
  current: ReadonlyMap<string, VersionSource<Decision>>,
): Finding[] {
  return sorted.flatMap((source) =>
    source.value.decisions.flatMap((entry, j) => {
      if (current.has(entry.id)) return [];
      const message = `Decision ${q(entry.id)} was published in ${source.value.version} but no longer exists; Decisions are never deleted`;
      return [at(source, ["decisions", j, "id"], "version/decision-missing", message, entry.id)];
    }),
  );
}

/** A listed Decision edited since: one finding in the Decision file, naming the first version. */
function editedDecisions(
  sorted: readonly VersionSource<ContractVersion>[],
  current: ReadonlyMap<string, VersionSource<Decision>>,
): Finding[] {
  return [...current.values()].flatMap((decision) => {
    const hash = decisionHash(decision.value);
    const { id } = decision.value;
    const first = sorted.find((source) =>
      source.value.decisions.some((entry) => entry.id === id && entry.contentHash !== hash),
    );
    if (first === undefined) return [];
    const message = `Decision ${q(id)} was changed after it was published in ${first.value.version}; record a new Decision instead`;
    return [at(decision, ["id"], "version/decision-changed", message, id)];
  });
}

function decisionChanges(input: VersionsInput, sorted: readonly VersionSource<ContractVersion>[]) {
  if (input.failed.has("decisions")) return [];
  const current = new Map(input.decisions.map((source) => [source.value.id, source]));
  return [...deletedDecisions(sorted, current), ...editedDecisions(sorted, current)];
}

/** Every Contract Version rule over one feature; findings unsorted. */
export function checkVersions(input: VersionsInput): Finding[] {
  const sorted = byNumber(input.versions);
  return [
    ...sorted.flatMap(fileName),
    ...sorted.flatMap(hashMismatch),
    ...chain(sorted),
    ...gap(sorted, input.failed),
    ...decisionChanges(input, sorted),
  ];
}

// --- Sign-off records -----------------------------------------------------------------------------
// A Sign-off record is bound to content by its version and hash: `signoffs/<reviewerId>--v<N>.yaml`
// must name a published version and carry exactly that version's `contentHash`.

export interface SignoffsInput {
  readonly versions: readonly VersionSource<ContractVersion>[];
  readonly signoffs: readonly VersionSource<SignoffRecord>[];
  /** With `versions` failed, a missing version may be in the broken file: not reported. */
  readonly failed: ReadonlySet<string>;
}

function signoffFileName(source: VersionSource<SignoffRecord>, subject: string): Finding[] {
  const { reviewerId, contractVersion } = source.value;
  const expected = `${reviewerId}--${contractVersion}.yaml`;
  const name = source.file.slice(source.file.lastIndexOf("/") + 1);
  if (name === expected) return [];
  const message = `${subject} for ${contractVersion} must be stored as ${q(expected)}, not ${q(name)}`;
  return [at(source, ["reviewerId"], "signoff/file-name", message)];
}

/** The record must name a published version and carry exactly that version's hash. */
function signoffBinding(
  source: VersionSource<SignoffRecord>,
  subject: string,
  version: ContractVersion | undefined,
  isVersionListComplete: boolean,
): Finding[] {
  const { contractVersion, contentHash } = source.value;
  if (version === undefined) {
    if (!isVersionListComplete) return [];
    const message = `${subject} names ${contractVersion}, but there is no versions/${contractVersion}.yaml`;
    return [at(source, ["contractVersion"], "signoff/unknown-version", message)];
  }
  if (version.contentHash === contentHash) return [];
  const message = `${subject} has a contentHash that is not the hash of ${contractVersion}; it signs off other content`;
  return [at(source, ["contentHash"], "signoff/hash-mismatch", message)];
}

/** Every Sign-off record rule over one feature; findings unsorted. */
export function checkSignoffs(input: SignoffsInput): Finding[] {
  const versions = new Map(input.versions.map((source) => [source.value.version, source.value]));
  const isComplete = !input.failed.has("versions");
  return input.signoffs.flatMap((source) => {
    const subject = `Sign-off record of ${q(source.value.reviewerId)}`;
    const version = versions.get(source.value.contractVersion);
    return [
      ...signoffFileName(source, subject),
      ...signoffBinding(source, subject, version, isComplete),
    ];
  });
}
