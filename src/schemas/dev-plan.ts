import { z } from "zod";
import {
  AcceptanceCriterionId,
  ContractVersionRef,
  FeatureId,
  NonEmptyText,
  SchemaVersion,
} from "./common.ts";

// `dev/plan.yaml`: the DEV's plan for one Contract Version, split into phases. Each phase lists
// the ACs it completes. Written only by `continuum dev plan`. Purely structural: that every AC of
// the version is in some phase, that no AC is unknown and that no phase is empty or listed twice
// is plan coverage (`dev/*`, `verify/plan-uncovered`), not this schema.

/** At most this many phases in one plan. */
export const MAX_PLAN_PHASES = 30;

/** A phase of the DEV plan: `P1`, `P2`, … Also used by WorkflowState and Gate results. */
export const PhaseId = z
  .string()
  .regex(/^P[1-9][0-9]{0,2}$/, { error: "Must be a phase ID such as P1" });
export type PhaseId = z.infer<typeof PhaseId>;

export const DevPhase = z.strictObject({
  id: PhaseId,
  title: NonEmptyText,
  /** The ACs this phase completes. */
  acs: z.array(AcceptanceCriterionId),
  notes: NonEmptyText.optional(),
});
export type DevPhase = z.infer<typeof DevPhase>;

export const DevPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: FeatureId,
  /** The Contract Version the plan covers. */
  contractVersion: ContractVersionRef,
  /** In the order they are implemented. */
  phases: z.array(DevPhase).max(MAX_PLAN_PHASES),
});
export type DevPlan = z.infer<typeof DevPlan>;
