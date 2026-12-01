import type { DevStep } from "../schemas/workflow-state.ts";
import { DEV_STEPS } from "../schemas/workflow-state.ts";

// The DEV Workflow's Steps and their legal moves (Phase 5 design). Pure: commands ask this table
// before they write `state/dev.yaml`, and `check` uses the Step list (`state/unknown-step`).
// `escalated` is left only through `dev resume`, never by a plain move; so is `finish`, back to
// `implement`, when the base holds an open code-fault Defect (Phase 6, SC4).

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

/** Where `dev resume` may take a Workflow: back to the Step it stopped at, or to fix a Defect. */
const RESUME_TARGETS: Readonly<Partial<Record<DevStep, readonly DevStep[]>>> = Object.freeze({
  escalated: ["plan", "implement"],
  finish: ["implement"],
});

export type DevTransitionCheck =
  { readonly kind: "legal" } | { readonly kind: "illegal"; readonly legal: readonly DevStep[] };

export function isDevStep(value: string): value is DevStep {
  return (DEV_STEPS as readonly string[]).includes(value);
}

/**
 * Whether moving `from` → `to` is legal, or refused with the legal targets. `via: "resume"` is
 * how `dev resume` leaves `escalated`, or `finish` for `implement`; no other command may.
 */
export function checkDevTransition(from: DevStep, to: DevStep, via?: "resume"): DevTransitionCheck {
  if (DEV_TRANSITIONS[from].includes(to)) return { kind: "legal" };
  if (via === "resume" && RESUME_TARGETS[from]?.includes(to) === true) {
    return { kind: "legal" };
  }
  return { kind: "illegal", legal: DEV_TRANSITIONS[from] };
}
