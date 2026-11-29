import { z } from "zod";
import { AcceptanceCriterionId, MessageId, NonEmptyText, Provenance } from "./common.ts";

// Acceptance criteria are stored as an EARS pattern plus named parts (ADR-0006), never as a
// sentence. Every part is optional here so a draft parses; which parts each pattern needs is
// checked by the Readiness Gate (gate/rules/ears-parts), not by this schema.

export const EARS_PATTERNS = [
  "ubiquitous",
  "event",
  "state",
  "unwanted",
  "optional",
  "complex",
] as const;

export const EarsPattern = z.enum(EARS_PATTERNS);
export type EarsPattern = z.infer<typeof EarsPattern>;

export const AcceptanceCriterion = z.strictObject({
  id: AcceptanceCriterionId,
  pattern: EarsPattern,
  /** Event pattern: "When <trigger>". */
  trigger: NonEmptyText.optional(),
  /** State pattern: "While <state>". */
  state: NonEmptyText.optional(),
  /** Unwanted-behaviour pattern: "If <condition>, then". */
  condition: NonEmptyText.optional(),
  /** Optional-feature pattern: "Where <feature>". */
  feature: NonEmptyText.optional(),
  /** "the system shall <response>". */
  response: NonEmptyText.optional(),
  /** Messages this AC shows or sends, listed explicitly (never parsed from the text). */
  messages: z.array(MessageId).optional(),
  provenance: Provenance,
});
export type AcceptanceCriterion = z.infer<typeof AcceptanceCriterion>;
