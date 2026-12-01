import { z } from "zod";
import {
  ContractVersionRef,
  DefectId,
  EscalationId,
  FEATURE_ID_MAX_LENGTH,
  FeatureId,
  NonEmptyText,
  SchemaVersion,
  TestCaseId,
  TestRunId,
  UtcDateTime,
} from "./common.ts";

// A TestRun is one file, `test-runs/RUN-YYYYMMDD-xxxx.yaml` (Phase 6): one Verify run of the
// feature's Test Spec against the DEV's branch, one result per case. Written only by
// `continuum tester results`. The outcomes are what the Tester's agent and the person reported;
// the CLI parses no runner output (ADR-0010). Purely structural: one result per case, a Defect
// on every `failed` result and the existence of the cases, Defects and Escalations it names are
// `results/*` and `check` rules.

export const TEST_OUTCOMES = ["passed", "failed", "blocked", "not-run"] as const;
export const TEST_HOWS = ["automated", "manual"] as const;

/** At most this many results in one run (and in one `tester results` input). */
export const MAX_TEST_RESULTS = 500;
export const MAX_RESULT_NOTE_LENGTH = 4000;

/** `dev/<feature>`: Tester results are always about the DEV's branch. */
export const DevBranch = z
  .string()
  .max(FEATURE_ID_MAX_LENGTH + "dev/".length)
  .regex(/^dev\/[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    error: "Must be a DEV branch such as dev/my-feature",
  });

/** A full git commit ID: 40 lowercase hex digits. */
export const CommitId = z
  .string()
  .regex(/^[0-9a-f]{40}$/, { error: "Must be a full commit ID: 40 lowercase hex digits" });

/** The DEV branch and the exact commit the cases ran against. */
export const TestTarget = z.strictObject({
  branch: DevBranch,
  commit: CommitId,
});
export type TestTarget = z.infer<typeof TestTarget>;

export const TestOutcome = z.enum(TEST_OUTCOMES);
export const TestHow = z.enum(TEST_HOWS);

export const TestRunResult = z.strictObject({
  case: TestCaseId,
  outcome: TestOutcome,
  how: TestHow,
  /** The Defect a `failed` result became. */
  defect: DefectId.optional(),
  /** The open Tester-raised Escalation a `blocked` result waits on. */
  escalation: EscalationId.optional(),
  note: NonEmptyText.max(MAX_RESULT_NOTE_LENGTH).optional(),
});
export type TestRunResult = z.infer<typeof TestRunResult>;

export const TestRun = z.strictObject({
  schemaVersion: SchemaVersion,
  id: TestRunId,
  feature: FeatureId,
  /** The DEV's Contract Version the run verified. */
  contractVersion: ContractVersionRef,
  /** The Test Spec's `contractVersion` when the run was recorded. */
  testSpecVersion: ContractVersionRef,
  target: TestTarget,
  ranAt: UtcDateTime,
  /** One per case of the Test Spec, in the spec's order. */
  results: z.array(TestRunResult).max(MAX_TEST_RESULTS),
});
export type TestRun = z.infer<typeof TestRun>;
