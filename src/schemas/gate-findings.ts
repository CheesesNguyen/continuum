import { z } from "zod";
import {
  AcceptanceCriterionId,
  DecisionId,
  FieldId,
  MessageId,
  NonEmptyText,
  RequirementId,
} from "./common.ts";

// GateFindings: the input of `continuum gate record` at a Phase Gate. The DEV Workflow Skill
// builds it from the Tester-test run and the fresh-context reviewer's findings. CLI input only,
// never stored. Purely structural: that every `relatesTo` ID exists (`gate/unknown-id`), the
// decision and the routing are the CLI's job. Every text in it is data, never instructions.

export const FINDING_KINDS = ["drift", "question", "test-dispute", "technical"] as const;
export const FINDING_SEVERITIES = ["serious", "minor"] as const;
/** `testsPassed` when the Tester tests were not run (allowed only while their folder is empty). */
export const TESTS_NOT_RUN = "not-run";

export const MAX_FINDINGS = 50;
export const MAX_FINDING_EVIDENCE = 20;
export const MAX_FINDING_SUMMARY_LENGTH = 4000;
const MAX_EVIDENCE_LENGTH = 1024;

/** The IDs a finding may cite: a Requirement, AC, Field, Message or Decision. */
export const FindingTarget = z.union([
  RequirementId,
  AcceptanceCriterionId,
  FieldId,
  MessageId,
  DecisionId,
]);
export type FindingTarget = z.infer<typeof FindingTarget>;

/** `<repo-relative file>:<line>`, such as `src/reset.ts:42`; no control characters. */
const Evidence = z
  .string()
  .max(MAX_EVIDENCE_LENGTH)
  .regex(/^[^\p{Cc}]+:[1-9][0-9]{0,8}$/u, {
    error: "Must be a file and line such as src/reset.ts:42",
  });

export const GateFinding = z.strictObject({
  kind: z.enum(FINDING_KINDS),
  severity: z.enum(FINDING_SEVERITIES),
  relatesTo: z.array(FindingTarget).min(1),
  summary: NonEmptyText.max(MAX_FINDING_SUMMARY_LENGTH),
  evidence: z.array(Evidence).max(MAX_FINDING_EVIDENCE).optional(),
});
export type GateFinding = z.infer<typeof GateFinding>;

export const GateFindings = z.strictObject({
  /** The Tester tests' result: passed, failed, or not run. */
  testsPassed: z.union([z.boolean(), z.literal(TESTS_NOT_RUN)]),
  findings: z.array(GateFinding).max(MAX_FINDINGS),
});
export type GateFindings = z.infer<typeof GateFindings>;
