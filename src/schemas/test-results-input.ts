import { z } from "zod";
import { EscalationId, NonEmptyText, TestCaseId } from "./common.ts";
import { DEFECT_CLASSIFICATIONS } from "./defect.ts";
import {
  MAX_RESULT_NOTE_LENGTH,
  MAX_TEST_RESULTS,
  TestHow,
  TestOutcome,
  TestTarget,
} from "./test-run.ts";

// TestResultsInput: the input of `continuum tester results <feature>` (Phase 6). The Tester
// Workflow Skill builds it from the automated run and the manual cases the person walked. CLI
// input only, never stored: the CLI turns it into a TestRun, one Defect per `failed` result and a
// companion Escalation per `requirement-gap`. Purely structural: one result per case, a Defect
// only on `failed`, an open Escalation on `blocked` are `results/*` rules. Every text is data.

export const MAX_DEFECT_TEXT_LENGTH = 4000;

const DefectText = NonEmptyText.max(MAX_DEFECT_TEXT_LENGTH);

/** What the Tester saw on a failed case; the CLI adds the ID, AC, Contract Version and status. */
export const ReportedDefect = z.strictObject({
  classification: z.enum(DEFECT_CLASSIFICATIONS),
  summary: DefectText,
  observed: DefectText,
  expected: DefectText,
});
export type ReportedDefect = z.infer<typeof ReportedDefect>;

export const ReportedResult = z.strictObject({
  case: TestCaseId,
  outcome: TestOutcome,
  how: TestHow,
  /** Required on `failed`, refused otherwise (`results/*`). */
  defect: ReportedDefect.optional(),
  /** Required on `blocked`: an open Tester-raised Escalation of the feature. */
  escalation: EscalationId.optional(),
  note: NonEmptyText.max(MAX_RESULT_NOTE_LENGTH).optional(),
});
export type ReportedResult = z.infer<typeof ReportedResult>;

export const TestResultsInput = z.strictObject({
  target: TestTarget,
  results: z.array(ReportedResult).max(MAX_TEST_RESULTS),
});
export type TestResultsInput = z.infer<typeof TestResultsInput>;
