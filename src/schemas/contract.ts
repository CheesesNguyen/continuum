import { z } from "zod";
import {
  ContractItemId,
  DecisionId,
  FeatureId,
  NonEmptyText,
  OpenQuestionId,
  Priority,
  Provenance,
  RequirementId,
  SchemaVersion,
  SupportingMaterialId,
} from "./common.ts";
import { AcceptanceCriterion } from "./ears.ts";
import { Field } from "./field.ts";
import { Message } from "./message.ts";

// `contract.yaml`: the BA's working draft of a Contract. Purely structural so an incomplete draft
// parses; completeness and cross-references (story kind needs a story, ID prefixes match their
// Requirement, every Message is used, …) are Readiness Gate rules in gate/.
//
// Two spellings of "empty" are both accepted and mean the same thing: an absent optional list
// and `[]` (`fields`, `messages` on an AC, `relatesTo`, …), and an absent `resolvedBy` and
// `resolvedBy: null`. The diff (P1-18) must normalise each pair before comparing versions, so
// switching between them is never reported as a Change.

export const REQUIREMENT_KINDS = ["story", "constraint"] as const;
export const RequirementKind = z.enum(REQUIREMENT_KINDS);
export type RequirementKind = z.infer<typeof RequirementKind>;

/** A user story; each part may still be missing in a draft. */
export const Story = z.strictObject({
  who: NonEmptyText.optional(),
  what: NonEmptyText.optional(),
  why: NonEmptyText.optional(),
});
export type Story = z.infer<typeof Story>;

export const Requirement = z.strictObject({
  id: RequirementId,
  kind: RequirementKind,
  story: Story.optional(),
  title: NonEmptyText.optional(),
  priority: Priority.optional(),
  independentTest: NonEmptyText.optional(),
  provenance: Provenance,
  fields: z.array(Field).optional(),
  acceptanceCriteria: z.array(AcceptanceCriterion),
});
export type Requirement = z.infer<typeof Requirement>;

export const SUPPORTING_MATERIAL_KINDS = ["link", "image", "document", "note"] as const;

/** Helps people understand the Contract; never checked by a Gate, so it carries no provenance. */
export const SupportingMaterial = z.strictObject({
  id: SupportingMaterialId,
  kind: z.enum(SUPPORTING_MATERIAL_KINDS),
  title: NonEmptyText,
  /** A URL or a repo-relative path. */
  ref: NonEmptyText.optional(),
  version: NonEmptyText.optional(),
  note: NonEmptyText.optional(),
});
export type SupportingMaterial = z.infer<typeof SupportingMaterial>;

export const OPEN_QUESTION_KINDS = ["question", "missing-document", "reviewer-conflict"] as const;

export const OpenQuestion = z.strictObject({
  id: OpenQuestionId,
  kind: z.enum(OPEN_QUESTION_KINDS),
  question: NonEmptyText,
  /** IDs of the Contract items the question is about. */
  relatesTo: z.array(ContractItemId).optional(),
  raisedBy: NonEmptyText.optional(),
  /** The Decision that settles it; `null` or absent while it is still open. */
  resolvedBy: DecisionId.nullable().optional(),
});
export type OpenQuestion = z.infer<typeof OpenQuestion>;

export const Feature = z.strictObject({
  id: FeatureId,
  title: NonEmptyText,
  /** Markdown. */
  summary: NonEmptyText.optional(),
});
export type Feature = z.infer<typeof Feature>;

export const Contract = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: Feature,
  requirements: z.array(Requirement),
  messages: z.array(Message),
  supportingMaterial: z.array(SupportingMaterial),
  openQuestions: z.array(OpenQuestion),
});
export type Contract = z.infer<typeof Contract>;
