import { z } from "zod";
import {
  ContractVersionRef,
  FeatureId,
  NonEmptyText,
  RepoPath,
  Role,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";
import { PhaseId } from "./dev-plan.ts";

// `state/<role>.yaml`: where one Role's Workflow stands on a feature — its current Step and the
// result of every Gate run so far. References only (Step and Gate names, a Contract Version):
// no host-specific keys, so a Host Switch loses nothing. Strict, so a host key is rejected.

export const GATE_OUTCOMES = ["passed", "failed"] as const;

/**
 * The DEV Workflow's Steps (`state/dev.yaml`). A DEV state at any other Step is
 * `state/unknown-step` in `check`; the legal moves live in src/workflow/dev-steps.ts.
 */
export const DEV_STEPS = ["plan", "implement", "escalated", "finish"] as const;
export type DevStep = (typeof DEV_STEPS)[number];

/**
 * The Tester Workflow's Steps (`state/tester.yaml`, Phase 6). A Tester state at any other Step
 * is `state/unknown-step` in `check`; the legal moves live in src/workflow/tester-steps.ts.
 */
export const TESTER_STEPS = ["design", "automate", "verify", "done"] as const;
export type TesterStep = (typeof TESTER_STEPS)[number];

/** At most this many files in one Gate result's `changedFiles`. */
export const MAX_GATE_CHANGED_FILES = 500;

/** One run of a Gate at the end of a Step. */
export const GateResult = z.strictObject({
  gate: NonEmptyText,
  step: NonEmptyText,
  /** The Contract Version the Step's result was checked against. */
  contractVersion: ContractVersionRef.optional(),
  outcome: z.enum(GATE_OUTCOMES),
  at: UtcDateTime,
  /** How many findings the Gate reported. */
  findings: z.int().nonnegative(),
  /** The DEV plan phase a Phase Gate ran for. */
  phase: PhaseId.optional(),
  /** The files the phase changed, as the Workflow Skill reported them to `gate record`. */
  changedFiles: z.array(RepoPath).max(MAX_GATE_CHANGED_FILES).optional(),
});
export type GateResult = z.infer<typeof GateResult>;

export const WorkflowState = z.strictObject({
  schemaVersion: SchemaVersion,
  role: Role,
  feature: FeatureId,
  workflow: NonEmptyText,
  currentStep: NonEmptyText,
  contractVersion: ContractVersionRef.optional(),
  /** The DEV plan phase the Workflow is on (DEV only). */
  currentPhase: PhaseId.optional(),
  /** In the order the Gates ran. */
  gateResults: z.array(GateResult),
});
export type WorkflowState = z.infer<typeof WorkflowState>;
