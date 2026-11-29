import { z } from "zod";
import {
  ContractItemId,
  ContractVersionRef,
  DecisionId,
  EscalationId,
  FeatureId,
  NonEmptyText,
  Role,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";

// An Escalation is one file, `escalations/ESC-YYYYMMDD-xxxx.yaml`: a Gate outcome that stopped a
// Workflow and routed a question to the Role that owns it (requirement questions to BA,
// technical questions to DEV). Purely structural; cross-file rules (file name equals `id`,
// `relatesTo` and `resolvedBy` exist, an answered Escalation has an answer) are `check` rules.

export const ESCALATION_STATUSES = ["open", "answered", "closed"] as const;

/** The Step, and the Gate at its end, where the question came up. */
export const Origin = z.strictObject({
  step: NonEmptyText,
  gate: NonEmptyText.optional(),
});
export type Origin = z.infer<typeof Origin>;

export const Escalation = z.strictObject({
  schemaVersion: SchemaVersion,
  id: EscalationId,
  feature: FeatureId,
  raisedBy: NonEmptyText,
  /** The Role the question is routed to. */
  ownerRole: Role,
  question: NonEmptyText,
  origin: Origin,
  /** IDs of any Contract items the question is about. */
  relatesTo: z.array(ContractItemId).optional(),
  /** The Contract Version the Workflow was working from. */
  contractVersion: ContractVersionRef,
  status: z.enum(ESCALATION_STATUSES),
  answer: NonEmptyText.optional(),
  /** The Decision the answer became, when it changed or clarified the Contract. */
  resolvedBy: DecisionId.optional(),
  createdAt: UtcDateTime,
});
export type Escalation = z.infer<typeof Escalation>;
