import { describe, expect, test } from "vitest";
import { DEV_STEPS } from "../../src/schemas/workflow-state.ts";
import type { DevStep } from "../../src/schemas/workflow-state.ts";
import {
  checkDevTransition,
  DEV_START_STEP,
  DEV_TRANSITIONS,
  isDevStep,
} from "../../src/workflow/dev-steps.ts";

// F1, Phase 5 design: the DEV Workflow's Steps and legal moves. Pure table, no repo.

const LEGAL: ReadonlyArray<readonly [DevStep, DevStep]> = [
  ["plan", "implement"],
  ["plan", "escalated"],
  ["implement", "implement"],
  ["implement", "escalated"],
  ["implement", "finish"],
];
const RESUME_ONLY: ReadonlyArray<readonly [DevStep, DevStep]> = [
  ["escalated", "plan"],
  ["escalated", "implement"],
  ["finish", "implement"],
];

describe("DEV Steps", () => {
  test("starts at plan", () => {
    expect(DEV_START_STEP).toBe("plan");
  });

  test("the transition table has one row per DEV Step", () => {
    expect(Object.keys(DEV_TRANSITIONS).sort()).toEqual([...DEV_STEPS].sort());
  });

  test.each([...DEV_STEPS])("isDevStep accepts %s", (step) => {
    expect(isDevStep(step)).toBe(true);
  });

  test.each(["elicit", "resolve-review", "", "Plan"])("isDevStep rejects %j", (step) => {
    expect(isDevStep(step)).toBe(false);
  });

  test.each(LEGAL)("%s → %s is legal", (from, to) => {
    expect(checkDevTransition(from, to)).toEqual({ kind: "legal" });
  });

  test.each(RESUME_ONLY)("%s → %s is legal only through resume", (from, to) => {
    expect(checkDevTransition(from, to, "resume")).toEqual({ kind: "legal" });
    expect(checkDevTransition(from, to)).toEqual({ kind: "illegal", legal: [] });
  });

  test("every other move is illegal, and names the legal targets", () => {
    const allowed = new Set([...LEGAL, ...RESUME_ONLY].map(([f, t]) => `${f}>${t}`));
    const illegal = DEV_STEPS.flatMap((from) =>
      DEV_STEPS.filter((to) => !allowed.has(`${from}>${to}`)).map((to) => [from, to] as const),
    );

    expect(illegal.length).toBe(DEV_STEPS.length ** 2 - allowed.size);
    for (const [from, to] of illegal) {
      expect(checkDevTransition(from, to, "resume")).toEqual({
        kind: "illegal",
        legal: DEV_TRANSITIONS[from],
      });
    }
  });

  test("finish leaves only for implement, and only through resume (a code-fault Defect)", () => {
    expect(checkDevTransition("finish", "plan", "resume")).toEqual({ kind: "illegal", legal: [] });
  });

  test("resume does not widen a move out of any Step but escalated", () => {
    expect(checkDevTransition("plan", "finish", "resume")).toEqual({
      kind: "illegal",
      legal: ["implement", "escalated"],
    });
  });
});
