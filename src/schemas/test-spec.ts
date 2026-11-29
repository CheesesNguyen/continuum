import { z } from "zod";
import {
  AcceptanceCriterionId,
  ContractVersionRef,
  FeatureId,
  NonEmptyText,
  Provenance,
  SchemaVersion,
  TestCaseId,
} from "./common.ts";

// `test-spec.yaml`: the Tester's Test Spec — test cases derived from one Contract Version, each
// linked to the acceptance criteria it checks, written without reference to the implementation.
// Purely structural; whether every AC is covered and every linked AC exists are Gate rules.

export const TEST_CASE_KINDS = ["happy", "boundary", "error"] as const;

export const TestCase = z.strictObject({
  id: TestCaseId,
  /** The acceptance criteria this case checks; at least one. */
  acs: z.array(AcceptanceCriterionId).min(1),
  kind: z.enum(TEST_CASE_KINDS),
  title: NonEmptyText,
  preconditions: z.array(NonEmptyText).optional(),
  steps: z.array(NonEmptyText).min(1),
  expected: z.array(NonEmptyText).min(1),
  automated: z.boolean().optional(),
  provenance: Provenance,
});
export type TestCase = z.infer<typeof TestCase>;

export const TestSpec = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: FeatureId,
  /** The Contract Version the cases were derived from. */
  contractVersion: ContractVersionRef,
  cases: z.array(TestCase),
});
export type TestSpec = z.infer<typeof TestSpec>;
