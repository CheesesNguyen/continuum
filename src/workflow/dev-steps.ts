import type { DevStep } from "../schemas/workflow-state.ts";
import { DEV_STEPS } from "../schemas/workflow-state.ts";

// The DEV Workflow's Steps and their legal moves (Phase 5 design). Pure: commands ask this table
// before they write `state/dev.yaml`, and `check` uses the Step list (`state/unknown-step`).
// `escalated` is left only through `dev resume`, never by a plain move; so is `finish`, back to
// `implement`, when the base holds an open code-fault Defect (Phase 6, SC4). From any Step,
// `dev resume` goes to `plan` when the base holds a newer Contract Version that is a Change (N1).

/** The Step `continuum dev start` sets. */
export const DEV_START_STEP: DevStep = "plan";

/**
 * From → the Steps a plain move may go to. `implement → implement` is the next phase;
 * `finish` has no way out.
 */
export const DEV_TRANSITIONS: Readonly<Record<DevStep, readonly DevStep[]>> = Object.freeze({
  plan: ["implement", "escalated"],
  implement: ["implement", "escalated", "finish"],
  escalated: [],
  finish: [],
});

/** Where `dev resume` may take a Workflow: the Step it stopped at, a Defect's phase, a Change. */
const RESUME_TARGETS: Readonly<Record<DevStep, readonly DevStep[]>> = Object.freeze({
  plan: ["plan"],
  implement: ["plan"],
  escalated: ["plan", "implement"],
  finish: ["plan", "implement"],
});

export type DevTransitionCheck =
  { readonly kind: "legal" } | { readonly kind: "illegal"; readonly legal: readonly DevStep[] };

export function isDevStep(value: string): value is DevStep {
  return (DEV_STEPS as readonly string[]).includes(value);
}

/**
 * Whether moving `from` → `to` is legal, or refused with the legal targets. `via: "resume"` is
 * how `dev resume` moves (`RESUME_TARGETS`); no other command may.
 */
export function checkDevTransition(from: DevStep, to: DevStep, via?: "resume"): DevTransitionCheck {
  if (DEV_TRANSITIONS[from].includes(to)) return { kind: "legal" };
  if (via === "resume" && RESUME_TARGETS[from].includes(to)) {
    return { kind: "legal" };
  }
  return { kind: "illegal", legal: DEV_TRANSITIONS[from] };
}
