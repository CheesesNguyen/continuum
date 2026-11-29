import { describe, expect, test } from "vitest";
import { checkRequirementCoverage } from "../../../src/gate/rules/requirement-coverage.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

describe("gate/requirement-coverage", () => {
  test.each([
    ["REQ-002", 22, "REQ-002: needs at least one acceptance criterion"],
    ["REQ-003", 32, "REQ-003: needs story.why"],
    ["REQ-004", 45, "REQ-004: needs story.who, story.what, story.why"],
    ["REQ-005", 55, "REQ-005: needs priority"],
    ["REQ-006", 64, "REQ-006: needs independentTest"],
  ])("reports %s at line %i", (itemId, line, message) => {
    // Arrange
    const subject = gateFixture("requirement-coverage.yaml");

    // Act
    const findings = checkRequirementCoverage(subject);

    // Assert
    expect(findings).toContainEqual({
      rule: "gate/requirement-coverage",
      kind: "gate",
      file: "synthetic/gate/requirement-coverage.yaml",
      itemId,
      line,
      column: 5,
      message,
    });
  });

  test("reports nothing else: complete story and constraint Requirements pass", () => {
    const findings = checkRequirementCoverage(gateFixture("requirement-coverage.yaml"));

    expect(findings.map((f) => f.itemId)).toEqual([
      "REQ-002",
      "REQ-003",
      "REQ-004",
      "REQ-005",
      "REQ-006",
    ]);
  });

  test("puts every problem of one Requirement in one finding", () => {
    // Arrange
    const subject = gateFixture("requirement-coverage.yaml");
    const contract = subject.contract;
    if (contract === undefined) throw new Error("fixture has a contract");
    const [first] = contract.value.requirements;
    if (first === undefined) throw new Error("fixture has a Requirement");
    const bare = { id: "REQ-009", kind: "story" as const, provenance: "stated" as const };
    const value = {
      ...contract.value,
      requirements: [first, { ...bare, story: { who: " " }, acceptanceCriteria: [] }],
    };

    // Act
    const findings = checkRequirementCoverage({ ...subject, contract: { ...contract, value } });

    // Assert
    expect(findings.map((f) => f.message)).toEqual([
      "REQ-009: needs at least one acceptance criterion, story.who, story.what, story.why, priority, independentTest",
    ]);
  });

  test("reports a Contract with no Requirement once, on the feature, with the feature ID", () => {
    // Arrange
    const subject = gateFixture("no-requirements.yaml");

    // Act
    const findings = checkRequirementCoverage(subject);

    // Assert
    expect(findings).toEqual([
      {
        rule: "gate/requirement-coverage",
        kind: "gate",
        file: "synthetic/gate/no-requirements.yaml",
        itemId: "gate-empty",
        line: 7,
        column: 1,
        message: "gate-empty: Contract has no Requirement",
      },
    ]);
  });
});
