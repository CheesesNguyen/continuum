// The BA Workflow's Steps and their legal transitions (F1, D1, D26). Pure: commands ask this
// table before they write `state/ba.yaml`, and `check` uses the Step list (`state/unknown-step`).
// Start, Publish and Update have no Slot; Elicit, Decompose and Resolve Review are Slots.

export const BA_STEPS = ["elicit", "decompose", "publish", "resolve-review", "update"] as const;
export type BaStep = (typeof BA_STEPS)[number];

/** The Step `continuum start` sets; no other command creates a BA state at it. */
export const START_STEP: BaStep = "elicit";
/** The Step `continuum publish` moves to (D26). */
export const PUBLISH_STEP: BaStep = "publish";
/** The Step whose entry needs a sync plan first (D25). */
export const UPDATE_STEP: BaStep = "update";
/** Leaving this Step records a `readiness` Gate result (recorded, never required). */
const READINESS_ON_LEAVE: BaStep = "decompose";

/** From → the Steps it may move to, in the plan's order. Anything else is refused. */
export const BA_TRANSITIONS: Readonly<Record<BaStep, readonly BaStep[]>> = Object.freeze({
  elicit: ["decompose"],
  decompose: ["elicit", "publish"],
  publish: ["resolve-review", "update"],
  "resolve-review": ["update", "publish"],
  update: ["elicit", "decompose", "publish"],
});

export type TransitionCheck =
  | { readonly kind: "same" }
  | { readonly kind: "legal" }
  | { readonly kind: "illegal"; readonly legal: readonly BaStep[] };

export function isBaStep(value: string): value is BaStep {
  return (BA_STEPS as readonly string[]).includes(value);
}

/** Whether moving `from` → `to` is a no-op, legal, or refused (with the legal targets). */
export function checkTransition(from: BaStep, to: BaStep): TransitionCheck {
  if (from === to) return { kind: "same" };
  const legal = BA_TRANSITIONS[from];
  return legal.includes(to) ? { kind: "legal" } : { kind: "illegal", legal };
}

export function isReadinessRecordedOnLeave(step: BaStep): boolean {
  return step === READINESS_ON_LEAVE;
}

/**
 * What `publish` does to the BA Step (D26): `move` to publish (also when there is no state
 * yet), `stay` when already at publish, `refuse` from a Step that cannot reach publish.
 */
export function publishMove(from: BaStep | undefined): "move" | "stay" | "refuse" {
  if (from === undefined) return "move";
  const check = checkTransition(from, PUBLISH_STEP);
  if (check.kind === "same") return "stay";
  return check.kind === "legal" ? "move" : "refuse";
}
