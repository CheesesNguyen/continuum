import type { TesterStep } from "../schemas/workflow-state.ts";
import { TESTER_STEPS } from "../schemas/workflow-state.ts";

// The Tester Workflow's Steps and their legal moves (Phase 6 design). Pure: commands ask this
// table before they write `state/tester.yaml`, and `check` uses the Step list
// (`state/unknown-step`). There is no `escalated` Step: a Tester-raised Escalation does not stop
// the Workflow (the affected case is reported `blocked`).

/** The Step `continuum tester start` sets. */
export const TESTER_START_STEP: TesterStep = "design";

/**
 * From → the Steps a move may go to. `verify → verify` is a re-run; `verify → design` is a
 * Contract Change that flagged cases; `done → verify` is a new DEV push.
 */
export const TESTER_TRANSITIONS: Readonly<Record<TesterStep, readonly TesterStep[]>> =
  Object.freeze({
    design: ["automate"],
    automate: ["design", "verify"],
    verify: ["verify", "design", "done"],
    done: ["verify"],
  });

export type TesterTransitionCheck =
  { readonly kind: "legal" } | { readonly kind: "illegal"; readonly legal: readonly TesterStep[] };

export function isTesterStep(value: string): value is TesterStep {
  return (TESTER_STEPS as readonly string[]).includes(value);
}

/** Whether moving `from` → `to` is legal, or refused with the legal targets. */
export function checkTesterTransition(from: TesterStep, to: TesterStep): TesterTransitionCheck {
  if (TESTER_TRANSITIONS[from].includes(to)) return { kind: "legal" };
  return { kind: "illegal", legal: TESTER_TRANSITIONS[from] };
}
