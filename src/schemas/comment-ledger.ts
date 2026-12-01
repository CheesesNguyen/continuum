import { z } from "zod";
import {
  ContractItemId,
  ContractVersionRef,
  DecisionId,
  FeatureId,
  NonEmptyText,
  OpenQuestionId,
  SchemaVersion,
} from "./common.ts";
import { ConfluenceId } from "./review-state.ts";

// `review/comments.yaml`, the comment ledger: one entry per Confluence comment or direct-edit
// suggestion on the feature's page, and how it was resolved (REV-02). Written only by the CLI
// (`review pull`, `review edits`, `review map`). An unresolved entry carries forward and keeps
// `onVersion` as the version it was made on. Cross-file rules (refs unique, resolutions and
// versions exist) are `check` rules. The text comes from the org's own Confluence and stays in
// the org's own repo.

/** `C1`, `C2`, …: a ledger reference, stable across Contract Versions. */
export const CommentRef = z.string().regex(/^C[1-9][0-9]{0,8}$/, {
  error: "Must be a comment reference such as C1",
});
export type CommentRef = z.infer<typeof CommentRef>;

export const COMMENT_KINDS = ["footer", "inline", "direct-edit", "signoff"] as const;
export const CommentKind = z.enum(COMMENT_KINDS);
export type CommentKind = z.infer<typeof CommentKind>;

/** How a comment was resolved: a Decision, or an Open Question it was turned into. */
export const CommentResolution = z.union([DecisionId, OpenQuestionId], {
  error: "Must be a Decision ID such as DEC-20261129-7f3a or an Open Question ID such as OQ-001",
});
export type CommentResolution = z.infer<typeof CommentResolution>;

export const LedgerComment = z.strictObject({
  ref: CommentRef,
  /** The Confluence comment ID; `null` for a direct-edit suggestion, which has none. */
  confluenceId: ConfluenceId.nullable(),
  kind: CommentKind,
  /** As the Review Surface shows it; never used to confirm a Sign-off. */
  author: NonEmptyText,
  /** The Contract Version the comment was made on; kept when the comment carries forward. */
  onVersion: ContractVersionRef,
  /** The Contract item the comment is about, or `null` when it cannot be placed. */
  anchor: ContractItemId.nullable(),
  /** The ledger entry this one replies to. */
  parent: CommentRef.optional(),
  text: NonEmptyText,
  resolution: CommentResolution.nullable(),
});
export type LedgerComment = z.infer<typeof LedgerComment>;

export const CommentLedger = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: FeatureId,
  /** In `ref` order. */
  comments: z.array(LedgerComment),
});
export type CommentLedger = z.infer<typeof CommentLedger>;
