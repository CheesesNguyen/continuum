import { SUPPORTED_SCHEMA_VERSION } from "../schemas/common.ts";
import type { Contract } from "../schemas/contract.ts";
import type {
  ContractVersion,
  PublishedDecision,
  ReadinessSummary,
} from "../schemas/contract-version.ts";
import { HASH_INPUT_ALGORITHM } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import { contentHash } from "./hash.ts";

// Turns the working draft into the next immutable Contract Version (CTRT-03). Pure: the CLI
// loads the draft, the Decisions and the published history, and writes the result.
//
// The version hash covers `{ contract, decisions }`, where `decisions` lists every Decision as
// `{ id, contentHash }`. Hashes are over parsed values (c14n-v1), so a formatting-only edit of
// the draft or a Decision publishes nothing.

const VERSION_PREFIX = "v";
/** `…T15:04:05.678Z` → `…T15:04:05Z`. */
const MILLISECONDS = /\.\d{3}Z$/;

/**
 * `now` as a UTC date-time cut to the second: the one form every recorded time takes
 * (`publishedAt`, Gate results `at`, a Decision's `createdAt`).
 */
export function utcSeconds(now: Date): string {
  return now.toISOString().replace(MILLISECONDS, "Z");
}

export interface BuildVersionInput {
  readonly contract: Contract;
  readonly decisions: readonly Decision[];
  /** Every published version of the feature, in any order. */
  readonly history: readonly ContractVersion[];
  readonly readiness: ReadinessSummary;
  readonly now: Date;
}

/** The draft hashes the same as the latest version, so there is nothing to publish. */
export interface Unchanged {
  readonly refused: "unchanged";
  readonly latest: string;
}

/** The content hash of one parsed Decision. */
export function decisionHash(decision: Decision): string {
  return contentHash(decision);
}

/** Every Decision as `{ id, contentHash }`, sorted by `id`. */
export function publishedDecisions(decisions: readonly Decision[]): PublishedDecision[] {
  return decisions
    .map((decision) => ({ id: decision.id, contentHash: decisionHash(decision) }))
    .sort((a, b) => (a.id < b.id ? -1 : Number(a.id > b.id)));
}

/** The hash recorded in a Contract Version: c14n-v1 SHA-256 of `{ contract, decisions }`. */
export function versionHash(contract: Contract, decisions: readonly PublishedDecision[]): string {
  return contentHash({ contract, decisions });
}

/** `v12` → 12. */
export function versionNumber(version: string): number {
  return Number(version.slice(VERSION_PREFIX.length));
}

/** `12` → `v12`. */
export function versionName(number: number): string {
  return `${VERSION_PREFIX}${String(number)}`;
}

/** The version with the highest number, or undefined when nothing is published. */
export function latestVersion(history: readonly ContractVersion[]): ContractVersion | undefined {
  return history.reduce<ContractVersion | undefined>(
    (latest, v) =>
      latest === undefined || versionNumber(v.version) > versionNumber(latest.version) ? v : latest,
    undefined,
  );
}

/** The next Contract Version, or `Unchanged` when the draft equals the latest version. */
export function buildVersion(input: BuildVersionInput): ContractVersion | Unchanged {
  const decisions = publishedDecisions(input.decisions);
  const hash = versionHash(input.contract, decisions);
  const latest = latestVersion(input.history);
  if (latest?.contentHash === hash) return { refused: "unchanged", latest: latest.version };
  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    version: versionName(latest === undefined ? 1 : versionNumber(latest.version) + 1),
    contentHash: hash,
    algorithm: HASH_INPUT_ALGORITHM,
    previous:
      latest === undefined ? null : { version: latest.version, contentHash: latest.contentHash },
    publishedAt: utcSeconds(input.now),
    readiness: input.readiness,
    decisions,
    contract: input.contract,
  };
}
