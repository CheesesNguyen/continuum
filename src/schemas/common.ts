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
export const REVIEWER_ID_MAX_LENGTH = 64;

const KEBAB_CASE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slug = (maxLength: number, example: string) =>
  z
    .string()
    .max(maxLength)
    .regex(KEBAB_CASE_SLUG, { error: `Must be a kebab-case slug such as ${example}` });

/** Feature ID = its directory name under `.continuum/features/`: a kebab-case slug. */
export const FeatureId = slug(FEATURE_ID_MAX_LENGTH, "my-feature");
export type FeatureId = z.infer<typeof FeatureId>;

/** A Required Reviewer's slug, used in the Sign-off record file name `<reviewerId>--v<N>.yaml`. */
export const ReviewerId = slug(REVIEWER_ID_MAX_LENGTH, "business-owner");
export type ReviewerId = z.infer<typeof ReviewerId>;

/** V1 has three Roles; Required Reviewers are not Roles. */
export const ROLES = ["BA", "DEV", "Tester"] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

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

const anchored = (source: string): RegExp => new RegExp(`^(?:${source})$`);

const sequentialId = (source: string, example: string, what = "an ID") =>
  z.string().regex(anchored(source), { error: `Must be ${what} such as ${example}` });

const AC_ID_SOURCE = `${REQUIREMENT_ID_SOURCE}\\.AC-${TWO_DIGIT_NUMBER}`;
const FIELD_ID_SOURCE = `${REQUIREMENT_ID_SOURCE}\\.FLD-${TWO_DIGIT_NUMBER}`;
const MESSAGE_ID_SOURCE = `MSG-${THREE_DIGIT_NUMBER}`;
const OPEN_QUESTION_ID_SOURCE = `OQ-${THREE_DIGIT_NUMBER}`;
const SUPPORTING_MATERIAL_ID_SOURCE = `SUP-${THREE_DIGIT_NUMBER}`;

export const RequirementId = sequentialId(REQUIREMENT_ID_SOURCE, "REQ-001");
export const AcceptanceCriterionId = sequentialId(AC_ID_SOURCE, "REQ-001.AC-01");
export const FieldId = sequentialId(FIELD_ID_SOURCE, "REQ-001.FLD-01");
export const MessageId = sequentialId(MESSAGE_ID_SOURCE, "MSG-001");
export const OpenQuestionId = sequentialId(OPEN_QUESTION_ID_SOURCE, "OQ-001");
export const SupportingMaterialId = sequentialId(SUPPORTING_MATERIAL_ID_SOURCE, "SUP-001");

/**
 * Any item inside one Contract: one of the six sequential ID kinds above. One anchored regex
 * (an alternation of the six sources), so a typo gets a single message and the JSON Schema
 * export is a single `pattern`. Whether the item exists is a `check` / Readiness Gate rule.
 */
export const ContractItemId = sequentialId(
  [
    REQUIREMENT_ID_SOURCE,
    AC_ID_SOURCE,
    FIELD_ID_SOURCE,
    MESSAGE_ID_SOURCE,
    OPEN_QUESTION_ID_SOURCE,
    SUPPORTING_MATERIAL_ID_SOURCE,
  ]
    .map((source) => `(?:${source})`)
    .join("|"),
  "REQ-001, REQ-001.AC-01, REQ-001.FLD-01, MSG-001, OQ-001 or SUP-001",
  "a Contract item ID",
);

export type RequirementId = z.infer<typeof RequirementId>;
export type AcceptanceCriterionId = z.infer<typeof AcceptanceCriterionId>;
export type FieldId = z.infer<typeof FieldId>;
export type MessageId = z.infer<typeof MessageId>;
export type OpenQuestionId = z.infer<typeof OpenQuestionId>;
export type SupportingMaterialId = z.infer<typeof SupportingMaterialId>;
export type ContractItemId = z.infer<typeof ContractItemId>;

/** A Test Spec case: `TC-001`, `TC-012`, `TC-1000`; zero-padded to three digits, never zero. */
export const TestCaseId = sequentialId(`TC-${THREE_DIGIT_NUMBER}`, "TC-001", "a test case ID");
export type TestCaseId = z.infer<typeof TestCaseId>;

// --- Shared formats for published versions and timestamps ------------------------------------

/** `sha256:<64 lowercase hex>`, as written by `contentHash` in src/version/hash.ts. */
export const ContentHash = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/, { error: "Must be sha256: followed by 64 lowercase hex digits" });
export type ContentHash = z.infer<typeof ContentHash>;

/** A Contract Version file name without extension: `v1`, `v2`, … */
export const ContractVersionRef = z
  .string()
  .regex(/^v[1-9][0-9]*$/, { error: "Must be a Contract Version such as v1" });
export type ContractVersionRef = z.infer<typeof ContractVersionRef>;

/**
 * `YYYY-MM-DDTHH:MM:SS[.fff]Z`, always UTC. Kept as a string (YAML timestamps are not resolved);
 * whether the day exists in that month is not checked here.
 */
export const UtcDateTime = z
  .string()
  .regex(
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,3})?Z$/,
    { error: "Must be a UTC date-time such as 2026-11-29T10:15:00Z" },
  );
export type UtcDateTime = z.infer<typeof UtcDateTime>;

// --- Repo paths ------------------------------------------------------------------------------

const MAX_REPO_PATH_LENGTH = 1024;

/**
 * A path relative to the repo root with `/` separators, such as `src/reset.ts` or `docs/`: not
 * absolute, no `..` segment, no backslash, no control character. Used by Gate results
 * (`changedFiles`) and the DEV config (`testerTests.dir`, `exemptPaths`). Never resolved here.
 */
export const RepoPath = z
  .string()
  .max(MAX_REPO_PATH_LENGTH)
  .regex(/^(?!\/)(?!(?:.*\/)?\.\.(?:\/|$))[^\\\p{Cc}]+$/u, {
    error: "Must be a repo-relative path such as src/reset.ts (no leading /, no .., no \\)",
  });
export type RepoPath = z.infer<typeof RepoPath>;

// --- Item IDs for Decisions, Escalations, Defects, TestRuns (date + 4 random hex digits) ------

export const ITEM_ID_PREFIXES = ["DEC", "ESC", "DEF", "RUN"] as const;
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
/** A TestRun (Phase 6): `test-runs/RUN-YYYYMMDD-xxxx.yaml`. */
export const TestRunId = itemId("RUN");

export type DecisionId = z.infer<typeof DecisionId>;
export type EscalationId = z.infer<typeof EscalationId>;
export type DefectId = z.infer<typeof DefectId>;
export type TestRunId = z.infer<typeof TestRunId>;
