import { describe, expect, test } from "vitest";
import { checkEarsParts } from "../../../src/gate/rules/ears-parts.ts";
import type { GateSubject } from "../../../src/gate/rules/common.ts";
import type { AcceptanceCriterion } from "../../../src/schemas/ears.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

const RULE = "gate/ears-parts";

/** A Contract with one constraint Requirement holding `acs`; every position is line 1. */
function subjectWith(acs: readonly AcceptanceCriterion[]): GateSubject {
  return {
    contract: {
      file: "c.yaml",
      locate: () => ({ line: 1, column: 1 }),
      value: {
        schemaVersion: 1,
        feature: { id: "alpha", title: "Alpha" },
        requirements: [
          {
            id: "REQ-001",
            kind: "constraint",
            provenance: "stated",
            acceptanceCriteria: [...acs],
          },
        ],
        messages: [],
        supportingMaterial: [],
        openQuestions: [],
      },
    },
    decisions: [],
  };
}

describe("gate/ears-parts", () => {
  test("reports each failing AC once, with its ID, line and what is wrong", () => {
    // Arrange
    const subject = gateFixture("ears-parts.yaml");

    // Act
    const findings = checkEarsParts(subject);

    // Assert
    expect(findings.map((f) => ({ itemId: f.itemId, line: f.line, message: f.message }))).toEqual([
      {
        itemId: "REQ-001.AC-02",
        line: 18,
        message: "REQ-001.AC-02: pattern ubiquitous needs response",
      },
      {
        itemId: "REQ-001.AC-03",
        line: 21,
        message: "REQ-001.AC-03: pattern ubiquitous does not use trigger",
      },
      { itemId: "REQ-001.AC-04", line: 26, message: "REQ-001.AC-04: pattern event needs trigger" },
      { itemId: "REQ-001.AC-05", line: 30, message: "REQ-001.AC-05: pattern state needs state" },
      {
        itemId: "REQ-001.AC-06",
        line: 34,
        message: "REQ-001.AC-06: pattern unwanted needs condition",
      },
      {
        itemId: "REQ-001.AC-07",
        line: 38,
        message: "REQ-001.AC-07: pattern optional needs feature",
      },
      {
        itemId: "REQ-001.AC-08",
        line: 42,
        message: "REQ-001.AC-08: pattern event does not use state",
      },
      {
        itemId: "REQ-001.AC-09",
        line: 48,
        message:
          "REQ-001.AC-09: pattern complex needs at least two of trigger, state, condition, feature",
      },
      {
        itemId: "REQ-001.AC-10",
        line: 53,
        message: "REQ-001.AC-10: pattern complex needs response",
      },
    ]);
  });

  test("every finding is a gate finding in the Contract file, with a column", () => {
    const findings = checkEarsParts(gateFixture("ears-parts.yaml"));

    expect(new Set(findings.map((f) => `${f.rule} ${f.kind} ${f.file}`))).toEqual(
      new Set([`${RULE} gate synthetic/gate/ears-parts.yaml`]),
    );
    expect(findings.every((f) => f.column === 9)).toBe(true);
  });

  test("treats whitespace-only and zero-width parts as missing", () => {
    // Arrange
    const subject = subjectWith([
      {
        id: "REQ-001.AC-01",
        pattern: "event",
        trigger: "   ",
        response: "\u200B",
        provenance: "stated",
      },
    ]);

    // Act
    const findings = checkEarsParts(subject);

    // Assert
    expect(findings.map((f) => f.message)).toEqual([
      "REQ-001.AC-01: pattern event needs trigger, response",
    ]);
  });

  test("puts every problem of one AC in one finding", () => {
    const subject = subjectWith([
      { id: "REQ-001.AC-01", pattern: "state", trigger: "x", feature: "y", provenance: "stated" },
    ]);

    const findings = checkEarsParts(subject);

    expect(findings.map((f) => f.message)).toEqual([
      "REQ-001.AC-01: pattern state needs state, response; does not use trigger, feature",
    ]);
  });

  test("a whitespace-only unused part is not reported as used", () => {
    const subject = subjectWith([
      {
        id: "REQ-001.AC-01",
        pattern: "ubiquitous",
        state: " ",
        response: "r",
        provenance: "stated",
      },
    ]);

    expect(checkEarsParts(subject)).toEqual([]);
  });
});
