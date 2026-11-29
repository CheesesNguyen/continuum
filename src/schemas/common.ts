import { z } from "zod";

// Shared primitives for every protocol schema. Schemas stay purely structural (regex, enums,
// literals, lengths) so they export cleanly to JSON Schema; cross-field and calendar rules live
// in ids/ and gate/.

/** How an item came to be: written by a person, inferred by AI, or AI-inferred then confirmed. */
export const Provenance = z.enum(["stated", "ai-inferred", "confirmed"]);
export type Provenance = z.infer<typeof Provenance>;

export const SUPPORTED_SCHEMA_VERSION = 1;

export const SchemaVersion = z.literal(SUPPORTED_SCHEMA_VERSION, {
  error: (issue) =>
    `Unsupported schemaVersion ${JSON.stringify(issue.input)}: this version of continuum ` +
    `reads schemaVersion ${String(SUPPORTED_SCHEMA_VERSION)} only`,
});
export type SchemaVersion = z.infer<typeof SchemaVersion>;

/**
 * A string with at least one visible character: not only whitespace and zero-width characters
 * (U+200B–U+200D, U+2060; U+FEFF is already in `\s`). Validates only; never trims.
 */
export const NonEmptyText = z
  .string()
  .regex(/[^\s\u200B-\u200D\u2060]/, { error: "Must not be empty or blank" });
export type NonEmptyText = z.infer<typeof NonEmptyText>;

export const FEATURE_ID_MAX_LENGTH = 64;

/** Feature ID = its directory name under `.continuum/features/`: a kebab-case slug. */
export const FeatureId = z
  .string()
  .max(FEATURE_ID_MAX_LENGTH)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { error: "Must be a kebab-case slug such as my-feature" });
export type FeatureId = z.infer<typeof FeatureId>;

export const Priority = z.enum(["P1", "P2", "P3"]);
export type Priority = z.infer<typeof Priority>;

export const Language = z.enum(["vi", "en"]);
export type Language = z.infer<typeof Language>;

// --- Sequential IDs inside one Contract (ADR-0006) -------------------------------------------

/**
 * Regex sources for the number part. Zero-padded to the kind's width, longer once the count
 * outgrows it (no leading zero then), never zero, at most 9 digits so it stays a safe integer.
 */
export const THREE_DIGIT_NUMBER = String.raw`(?:00[1-9]|0[1-9]\d|[1-9]\d{2,8})`;
export const TWO_DIGIT_NUMBER = String.raw`(?:0[1-9]|[1-9]\d{1,8})`;

const REQUIREMENT_ID_SOURCE = `REQ-${THREE_DIGIT_NUMBER}`;

const anchored = (source: string): RegExp => new RegExp(`^${source}$`);

const sequentialId = (source: string, example: string) =>
  z.string().regex(anchored(source), { error: `Must be an ID such as ${example}` });

export const RequirementId = sequentialId(REQUIREMENT_ID_SOURCE, "REQ-001");
export const AcceptanceCriterionId = sequentialId(
  `${REQUIREMENT_ID_SOURCE}\\.AC-${TWO_DIGIT_NUMBER}`,
  "REQ-001.AC-01",
);
export const FieldId = sequentialId(
  `${REQUIREMENT_ID_SOURCE}\\.FLD-${TWO_DIGIT_NUMBER}`,
  "REQ-001.FLD-01",
);
export const MessageId = sequentialId(`MSG-${THREE_DIGIT_NUMBER}`, "MSG-001");
export const OpenQuestionId = sequentialId(`OQ-${THREE_DIGIT_NUMBER}`, "OQ-001");
export const SupportingMaterialId = sequentialId(`SUP-${THREE_DIGIT_NUMBER}`, "SUP-001");

export type RequirementId = z.infer<typeof RequirementId>;
export type AcceptanceCriterionId = z.infer<typeof AcceptanceCriterionId>;
export type FieldId = z.infer<typeof FieldId>;
export type MessageId = z.infer<typeof MessageId>;
export type OpenQuestionId = z.infer<typeof OpenQuestionId>;
export type SupportingMaterialId = z.infer<typeof SupportingMaterialId>;

// --- Item IDs for Decisions, Escalations, Defects (date + 4 random hex digits) ---------------

export const ITEM_ID_PREFIXES = ["DEC", "ESC", "DEF"] as const;
export type ItemIdPrefix = (typeof ITEM_ID_PREFIXES)[number];

/**
 * `YYYYMMDD-xxxx`. Month 01–12 and day 01–31 are checked here; whether the day exists in that
 * month (Feb 29, Apr 31) is checked by `isValidItemIdDate` in src/ids/item-id.ts.
 */
export const ITEM_ID_SUFFIX = String.raw`(\d{4})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-[0-9a-f]{4}`;

const itemId = (prefix: ItemIdPrefix) =>
  z.string().regex(anchored(`${prefix}-${ITEM_ID_SUFFIX}`), {
    error: `Must be an ID such as ${prefix}-20261129-7f3a (UTC date + 4 lowercase hex digits)`,
  });

export const DecisionId = itemId("DEC");
export const EscalationId = itemId("ESC");
export const DefectId = itemId("DEF");

export type DecisionId = z.infer<typeof DecisionId>;
export type EscalationId = z.infer<typeof EscalationId>;
export type DefectId = z.infer<typeof DefectId>;
