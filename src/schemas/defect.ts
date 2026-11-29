import { z } from "zod";
import {
  AcceptanceCriterionId,
  ContractVersionRef,
  DefectId,
  FeatureId,
  NonEmptyText,
  SchemaVersion,
  TestCaseId,
  UtcDateTime,
} from "./common.ts";

// A Defect is one file, `defects/DEF-YYYYMMDD-xxxx.yaml`: a failed test case found when
// verifying finished work, always linked to the acceptance criterion it checks. Purely
// structural; whether `acId` and `testCaseId` exist in the Contract Version and Test Spec is a
// `check` rule.

/** code-fault routes to DEV, requirement-gap to BA, wrong-test to Tester. */
export const DEFECT_CLASSIFICATIONS = ["code-fault", "requirement-gap", "wrong-test"] as const;
export const DEFECT_STATUSES = ["open", "fixed", "rejected", "closed"] as const;

export const Defect = z.strictObject({
  schemaVersion: SchemaVersion,
  id: DefectId,
  feature: FeatureId,
  /** The Contract Version the work was verified against. */
  contractVersion: ContractVersionRef,
  acId: AcceptanceCriterionId,
  testCaseId: TestCaseId,
  classification: z.enum(DEFECT_CLASSIFICATIONS),
  summary: NonEmptyText,
  observed: NonEmptyText,
  expected: NonEmptyText,
  status: z.enum(DEFECT_STATUSES),
  createdAt: UtcDateTime,
});
export type Defect = z.infer<typeof Defect>;
