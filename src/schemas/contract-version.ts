import { z } from "zod";
import {
  ContentHash,
  ContractVersionRef,
  DecisionId,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";
import { Contract } from "./contract.ts";

// `versions/v<N>.yaml`: an immutable published snapshot of a Contract — a Contract Version.
// Review, Sign-off and Handoff always refer to one. Purely structural; whether `contentHash`
// matches the snapshot, `previous` matches v<N-1> and the file name matches `version` are
// integrity rules in version/ and `check` (P1-14).
//
// The snapshot carries its Decisions: `contentHash` is computed over `{ contract, decisions }`
// (the canonical form of both), so editing a published Decision is detected by `check`.
//
// Change vs Clarification is computed by `status`/`diff` from the two versions and the
// classification Decisions, never stored, because a Required Reviewer can escalate a
// Clarification to a Change after publish (GATE 1 decision 1).

/**
 * The canonicalisation the hash was computed over; equals `CANONICAL_ALGORITHM` in
 * src/version/canonical.ts (schemas/ may not import version/, so a test keeps them equal).
 */
export const HASH_INPUT_ALGORITHM = "c14n-v1";

export const PreviousVersion = z.strictObject({
  version: ContractVersionRef,
  contentHash: ContentHash,
});
export type PreviousVersion = z.infer<typeof PreviousVersion>;

/** One Decision file of the feature at publish time, with the hash of its canonical form. */
export const PublishedDecision = z.strictObject({
  id: DecisionId,
  contentHash: ContentHash,
});
export type PublishedDecision = z.infer<typeof PublishedDecision>;

/** The Readiness Gate result at publish time; `publish` records it and never requires a pass. */
export const ReadinessSummary = z.strictObject({
  passed: z.boolean(),
  findings: z.int().nonnegative(),
});
export type ReadinessSummary = z.infer<typeof ReadinessSummary>;

export const ContractVersion = z.strictObject({
  schemaVersion: SchemaVersion,
  /** `v<N>`, as in the file name `versions/v<N>.yaml` and Decision `classification.from/to`. */
  version: ContractVersionRef,
  contentHash: ContentHash,
  algorithm: z.literal(HASH_INPUT_ALGORITHM),
  /** `null` for v1. */
  previous: PreviousVersion.nullable(),
  /** Informational; not part of `contentHash`, so `check` does not detect an edit. */
  publishedAt: UtcDateTime,
  /**
   * Informational; never trusted — `status` (P1-15) recomputes the Readiness Gate from the
   * snapshot's contract and listed Decisions. Not part of `contentHash`.
   */
  readiness: ReadinessSummary,
  /** Every Decision file of the feature at publish time, sorted by `id`; may be empty. */
  decisions: z.array(PublishedDecision),
  contract: Contract,
});
export type ContractVersion = z.infer<typeof ContractVersion>;
