import { describe, expect, test } from "vitest";
import { TESTER_STEPS } from "../../src/schemas/workflow-state.ts";
import type { TesterStep } from "../../src/schemas/workflow-state.ts";
import {
  checkTesterTransition,
  isTesterStep,
  TESTER_START_STEP,
  TESTER_TRANSITIONS,
} from "../../src/workflow/tester-steps.ts";

// Phase 6 design: the Tester Workflow's Steps and legal moves. Pure table, no repo.

const LEGAL: ReadonlyArray<readonly [TesterStep, TesterStep]> = [
  ["design", "automate"],
  ["automate", "design"],
  ["automate", "verify"],
  ["verify", "verify"],
  ["verify", "design"],
  ["verify", "done"],
  ["done", "verify"],
];

describe("Tester Steps", () => {
  test("starts at design", () => {
    expect(TESTER_START_STEP).toBe("design");
  });

  test("the transition table has one row per Tester Step", () => {
    expect(Object.keys(TESTER_TRANSITIONS).sort()).toEqual([...TESTER_STEPS].sort());
  });

  test.each([...TESTER_STEPS])("isTesterStep accepts %s", (step) => {
    expect(isTesterStep(step)).toBe(true);
  });

  test.each(["plan", "implement", "escalated", "", "Design"])("isTesterStep rejects %j", (step) => {
    expect(isTesterStep(step)).toBe(false);
  });

  test.each(LEGAL)("%s → %s is legal", (from, to) => {
    expect(checkTesterTransition(from, to)).toEqual({ kind: "legal" });
  });

  test("every other move is illegal, and names the legal targets", () => {
    const allowed = new Set(LEGAL.map(([f, t]) => `${f}>${t}`));
    const illegal = TESTER_STEPS.flatMap((from) =>
      TESTER_STEPS.filter((to) => !allowed.has(`${from}>${to}`)).map((to) => [from, to] as const),
    );

    expect(illegal.length).toBe(TESTER_STEPS.length ** 2 - allowed.size);
    for (const [from, to] of illegal) {
      expect(checkTesterTransition(from, to)).toEqual({
        kind: "illegal",
        legal: TESTER_TRANSITIONS[from],
      });
    }
  });

  test("design cannot skip to verify or done", () => {
    expect(checkTesterTransition("design", "verify")).toEqual({
      kind: "illegal",
      legal: ["automate"],
    });
    expect(checkTesterTransition("design", "done").kind).toBe("illegal");
  });
});
