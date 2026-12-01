import type { Finding } from "../gate/report.ts";
import type { CommentLedger, LedgerComment } from "../schemas/comment-ledger.ts";
import type { Contract } from "../schemas/contract.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import type { ReviewState } from "../schemas/review-state.ts";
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

// --- Review state and comment ledger (Phase 4) ------------------------------------------------
// `state/review.yaml` binds page versions to published Contract Versions by version and hash.
// `review/comments.yaml` holds one entry per comment: its ref is unique and never reused, a
// Confluence comment appears once, and every reference (version, parent, resolution) exists.

export interface ReviewInput {
  /** The feature folder name. */
  readonly id: string;
  readonly contract?: VersionSource<Contract> | undefined;
  readonly versions: readonly VersionSource<ContractVersion>[];
  readonly decisions: readonly VersionSource<Decision>[];
  readonly reviewState?: VersionSource<ReviewState> | undefined;
  readonly commentLedger?: VersionSource<CommentLedger> | undefined;
  /** A reference into a source with a file that did not load is not checked. */
  readonly failed: ReadonlySet<string>;
}

/** Published versions by name; undefined when a version file did not load. */
function knownVersions(input: ReviewInput): ReadonlyMap<string, ContractVersion> | undefined {
  if (input.failed.has("versions")) return undefined;
  return new Map(input.versions.map((source) => [source.value.version, source.value]));
}

function reviewFeature(
  source: VersionSource<{ readonly feature: string }>,
  folder: string,
  subject: string,
): Finding[] {
  const { feature } = source.value;
  if (feature === folder) return [];
  const message = `${subject} has feature ${q(feature)} but is stored under feature ${q(folder)}`;
  return [at(source, ["feature"], "integrity/wrong-feature", message)];
}

/** Page versions must rise strictly in recording order, so list order cannot hide a re-publish. */
function pageVersionOrder(source: VersionSource<ReviewState>): Finding[] {
  return source.value.publications.flatMap((publication, i) => {
    const previous = source.value.publications[i - 1];
    if (previous === undefined || publication.pageVersion > previous.pageVersion) return [];
    const message = `publication ${String(i + 1)} is on page version ${String(publication.pageVersion)}, not above the ${String(previous.pageVersion)} recorded before it`;
    return [at(source, ["publications", i, "pageVersion"], "review/page-version-order", message)];
  });
}

function publications(
  source: VersionSource<ReviewState>,
  versions: ReadonlyMap<string, ContractVersion> | undefined,
): Finding[] {
  const order = pageVersionOrder(source);
  if (versions === undefined) return order;
  return [
    ...order,
    ...source.value.publications.flatMap((publication, i) => {
      const { contractVersion, pageVersion, contentHash } = publication;
      const version = versions.get(contractVersion);
      if (version === undefined) {
        const message = `the review state records ${contractVersion} on page version ${String(pageVersion)}, but there is no versions/${contractVersion}.yaml`;
        const path = ["publications", i, "contractVersion"];
        return [at(source, path, "review/unknown-version", message)];
      }
      if (version.contentHash === contentHash) return [];
      const message = `the review state records a contentHash for ${contractVersion} that is not the hash of ${contractVersion}`;
      return [at(source, ["publications", i, "contentHash"], "review/hash-mismatch", message)];
    }),
  ];
}

type CommentCheck = (comment: LedgerComment, index: number) => Finding[];

function firstIndexBy<K>(comments: readonly LedgerComment[], key: (c: LedgerComment) => K) {
  const first = new Map<K, LedgerComment>();
  for (const comment of comments) {
    if (!first.has(key(comment))) first.set(key(comment), comment);
  }
  return first;
}

function duplicates(source: VersionSource<CommentLedger>): CommentCheck {
  const { comments } = source.value;
  const byRef = firstIndexBy(comments, (c) => c.ref);
  const byConfluenceId = firstIndexBy(comments, (c) => c.confluenceId);
  return (comment, i) => {
    const { ref, confluenceId } = comment;
    if (byRef.get(ref) !== comment) {
      const message = `duplicate comment ref ${q(ref)}; refs are stable and never reused`;
      return [at(source, ["comments", i, "ref"], "review/duplicate-ref", message, ref)];
    }
    const first = confluenceId === null ? undefined : byConfluenceId.get(confluenceId);
    if (first === undefined || first === comment || confluenceId === null) return [];
    const message = `${ref} is Confluence comment ${q(confluenceId)}, which is already in the ledger as ${first.ref}`;
    const path = ["comments", i, "confluenceId"];
    return [at(source, path, "review/duplicate-comment", message, ref)];
  };
}

interface ResolutionTargets {
  readonly decisions: ReadonlySet<string> | undefined;
  /** Open Questions of contract.yaml and every published version. */
  readonly questions: ReadonlySet<string> | undefined;
}

function resolutionTargets(input: ReviewInput): ResolutionTargets {
  const draft = input.contract?.value.openQuestions.map((oq) => oq.id);
  const canListQuestions = draft !== undefined && !input.failed.has("versions");
  const published = input.versions.flatMap((v) =>
    v.value.contract.openQuestions.map((oq) => oq.id),
  );
  return {
    decisions: input.failed.has("decisions")
      ? undefined
      : new Set(input.decisions.map((source) => source.value.id)),
    questions: canListQuestions ? new Set([...draft, ...published]) : undefined,
  };
}

function resolutions(
  source: VersionSource<CommentLedger>,
  folder: string,
  targets: ResolutionTargets,
): CommentCheck {
  return ({ ref, resolution }, i) => {
    if (resolution === null) return [];
    const isDecision = resolution.startsWith("DEC-");
    const known = isDecision ? targets.decisions : targets.questions;
    if (known === undefined || known.has(resolution)) return [];
    const what = isDecision ? "a Decision" : "an Open Question";
    const message = `${ref} is resolved by ${q(resolution)}, which is not ${what} of feature ${q(folder)}`;
    const path = ["comments", i, "resolution"];
    return [at(source, path, "review/dangling-reference", message, ref)];
  };
}

function parents(source: VersionSource<CommentLedger>): CommentCheck {
  const refs = new Set(source.value.comments.map((comment) => comment.ref));
  return ({ ref, parent }, i) => {
    if (parent === undefined || refs.has(parent)) return [];
    const message = `${ref} replies to ${parent}, which is not in the ledger`;
    return [at(source, ["comments", i, "parent"], "review/dangling-reference", message, ref)];
  };
}

function commentVersions(
  source: VersionSource<CommentLedger>,
  versions: ReadonlyMap<string, ContractVersion> | undefined,
): CommentCheck {
  return ({ ref, onVersion }, i) => {
    if (versions === undefined || versions.has(onVersion)) return [];
    const message = `${ref} was made on ${onVersion}, but there is no versions/${onVersion}.yaml`;
    return [at(source, ["comments", i, "onVersion"], "review/unknown-version", message, ref)];
  };
}

function ledgerChecks(input: ReviewInput, source: VersionSource<CommentLedger>): Finding[] {
  const versions = knownVersions(input);
  const checks: CommentCheck[] = [
    duplicates(source),
    commentVersions(source, versions),
    parents(source),
    resolutions(source, input.id, resolutionTargets(input)),
  ];
  return source.value.comments.flatMap((comment, i) => checks.flatMap((c) => c(comment, i)));
}

/** Every review state and comment ledger rule over one feature; findings unsorted. */
export function checkReview(input: ReviewInput): Finding[] {
  const { reviewState, commentLedger, id } = input;
  return [
    ...(reviewState === undefined
      ? []
      : [
          ...reviewFeature(reviewState, id, "The review state"),
          ...publications(reviewState, knownVersions(input)),
        ]),
    ...(commentLedger === undefined
      ? []
      : [
          ...reviewFeature(commentLedger, id, "The comment ledger"),
          ...ledgerChecks(input, commentLedger),
        ]),
  ];
}
