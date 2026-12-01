import { z } from "zod";
import {
  ContractItemId,
  ContractVersionRef,
  DecisionId,
  EscalationId,
  FeatureId,
  NonEmptyText,
  OpenQuestionId,
  Provenance,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";

// A Decision is one file, `decisions/DEC-YYYYMMDD-xxxx.yaml`: what was decided, who raised it,
// who decided, why, and what was rejected (CTRT-05). Purely structural; cross-file rules (file
// name equals `id`, `resolves` names existing Open Questions, `feature` equals the folder) are
// `check` and Readiness Gate rules.
//
// Conventions with no schema field:
// - A Decision invented for a test fixture starts its `why` with `[fixture-only]`.
// - A decision whose reason was never recorded is not a Decision: it stays an Open Question.

export const RejectedOption = z.strictObject({
  option: NonEmptyText,
  why: NonEmptyText,
});
export type RejectedOption = z.infer<typeof RejectedOption>;

/** Clarification keeps Contract Ready; Change needs fresh Sign-off (CTRT-08). */
export const CLASSIFICATION_OUTCOMES = ["clarification", "change"] as const;

/** The Contract header (title, summary) is one item in `diff`; only `classification.items` may name it. */
export const FEATURE_HEADER_ITEM = "feature";

/** How the differences between two Contract Versions were classified, and for which items. */
export const Classification = z.strictObject({
  from: ContractVersionRef,
  to: ContractVersionRef,
  items: z.array(z.union([ContractItemId, z.literal(FEATURE_HEADER_ITEM)])).min(1),
  outcome: z.enum(CLASSIFICATION_OUTCOMES),
});
export type Classification = z.infer<typeof Classification>;

export const Decision = z.strictObject({
  schemaVersion: SchemaVersion,
  id: DecisionId,
  feature: FeatureId,
  what: NonEmptyText,
  raisedBy: NonEmptyText,
  decidedBy: NonEmptyText,
  why: NonEmptyText,
  rejected: z.array(RejectedOption).optional(),
  resolves: z.array(OpenQuestionId).optional(),
  /** IDs of any Contract items the Decision touches. */
  relatesTo: z.array(ContractItemId).optional(),
  createdAt: UtcDateTime,
  provenance: Provenance,
  classification: Classification.optional(),
  /**
   * The Escalations this Decision answers. They may live on another branch (`dev/<feature>`),
   * so `check` does not require them in the tree; `dev resume` and `verify` check the link.
   */
  answers: z.array(EscalationId).optional(),
});
export type Decision = z.infer<typeof Decision>;

/**
 * What a person or agent supplies to `decision add`: a Decision without the keys the CLI
 * generates (`schemaVersion`, `id`, `feature`, `createdAt`, F5).
 */
export const DecisionDraft = Decision.omit({
  schemaVersion: true,
  id: true,
  feature: true,
  createdAt: true,
});
export type DecisionDraft = z.infer<typeof DecisionDraft>;
