import { describe, expect, test } from "vitest";
import {
  BA_STEPS,
  BA_TRANSITIONS,
  checkTransition,
  isBaStep,
  isReadinessRecordedOnLeave,
  publishMove,
  START_STEP,
} from "../../src/workflow/ba-steps.ts";

// F1: the BA Step table. Every pair of Steps is checked against the table in the plan, so a
// changed row fails here before it reaches a command.

const TABLE: Readonly<Record<string, readonly string[]>> = {
  elicit: ["decompose"],
  decompose: ["elicit", "publish"],
  publish: ["resolve-review", "update"],
  "resolve-review": ["update", "publish"],
  update: ["elicit", "decompose", "publish"],
};

const PAIRS = BA_STEPS.flatMap((from) => BA_STEPS.map((to) => [from, to] as const));

describe("BA Steps (F1)", () => {
  test("the Step list is fixed and in Workflow order", () => {
    expect(BA_STEPS).toEqual(["elicit", "decompose", "publish", "resolve-review", "update"]);
    expect(START_STEP).toBe("elicit");
  });

  test("the transition table equals the plan's table", () => {
    expect(BA_TRANSITIONS).toEqual(TABLE);
  });

  test.each(PAIRS)("%s → %s is same, legal or illegal exactly as the table says", (from, to) => {
    // Act
    const result = checkTransition(from, to);

    // Assert
    if (from === to) {
      expect(result).toEqual({ kind: "same" });
    } else if (TABLE[from]?.includes(to) === true) {
      expect(result).toEqual({ kind: "legal" });
    } else {
      expect(result).toEqual({ kind: "illegal", legal: TABLE[from] });
    }
  });

  test("isBaStep accepts only the five Steps", () => {
    expect(BA_STEPS.every(isBaStep)).toBe(true);
    expect(["start", "Elicit", "implement", "", "publish "].some(isBaStep)).toBe(false);
  });

  test("only leaving decompose records a readiness result", () => {
    expect(BA_STEPS.filter(isReadinessRecordedOnLeave)).toEqual(["decompose"]);
  });

  test.each([
    [undefined, "move"],
    ["elicit", "refuse"],
    ["decompose", "move"],
    ["publish", "stay"],
    ["resolve-review", "move"],
    ["update", "move"],
  ] as const)("publish from %s: %s", (from, expected) => {
    expect(publishMove(from)).toBe(expected);
  });
});
