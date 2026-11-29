import { describe, expect, test } from "vitest";
import { checkOpenQuestions } from "../../../src/gate/rules/open-questions.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

const DEC_A = "DEC-20261129-aaaa";
const DEC_C = "DEC-20261129-cccc";

function questionsFixture() {
  return gateFixture("open-questions/contract.yaml", "open-questions/decisions");
}

describe("gate/open-questions", () => {
  test("reports each Open Question that is not resolved by a Decision that resolves it", () => {
    // Arrange
    const subject = questionsFixture();

    // Act
    const findings = checkOpenQuestions(subject);

    // Assert
    expect(findings).toEqual(
      [
        ["OQ-001", 12, "OQ-001: unresolved question, needs resolvedBy"],
        ["OQ-002", 15, "OQ-002: unresolved question, needs resolvedBy"],
        ["OQ-003", 19, "OQ-003: resolvedBy names DEC-20261129-0404, which does not exist"],
        ["OQ-004", 23, `OQ-004: ${DEC_A} does not list OQ-004 in resolves`],
        ["OQ-007", 35, "OQ-007: unresolved missing-document, needs resolvedBy"],
        ["OQ-008", 38, "OQ-008: unresolved reviewer-conflict, needs resolvedBy"],
        ["OQ-009", 41, `OQ-009: ${DEC_C} is ai-inferred and needs BA confirmation`],
      ].map(([itemId, line, message]) => ({
        rule: "gate/open-questions",
        kind: "gate",
        file: "synthetic/gate/open-questions/contract.yaml",
        itemId,
        line,
        column: 5,
        message,
      })),
    );
  });

  test("a reviewer-conflict passes only when its Decision names who decided", () => {
    // Arrange
    const subject = questionsFixture();
    const decisions = subject.decisions.map((decision) => ({
      ...decision,
      value: { ...decision.value, decidedBy: " " },
    }));

    // Act
    const findings = checkOpenQuestions({ ...subject, decisions });

    // Assert
    expect(findings.find((f) => f.itemId === "OQ-006")?.message).toBe(
      "OQ-006: reviewer-conflict needs a Decision with decidedBy; DEC-20261129-bbbb has none",
    );
    expect(findings.find((f) => f.itemId === "OQ-005")).toBeUndefined();
  });

  test("no Decisions at all: a resolvedBy names a Decision that does not exist", () => {
    const subject = { ...questionsFixture(), decisions: [] };

    const findings = checkOpenQuestions(subject);

    expect(findings.find((f) => f.itemId === "OQ-005")?.message).toBe(
      `OQ-005: resolvedBy names ${DEC_A}, which does not exist`,
    );
  });

  test("an ai-inferred Decision closes its Open Question once the BA confirms it", () => {
    // Arrange
    const subject = questionsFixture();
    const decisions = subject.decisions.map((decision) => ({
      ...decision,
      value: { ...decision.value, provenance: "confirmed" as const },
    }));

    // Act
    const findings = checkOpenQuestions({ ...subject, decisions });

    // Assert
    expect(findings.find((f) => f.itemId === "OQ-009")).toBeUndefined();
  });

  test("a stated Decision closes its Open Question", () => {
    const subject = questionsFixture();
    const decisions = subject.decisions.map((decision) => ({
      ...decision,
      value: { ...decision.value, provenance: "stated" as const },
    }));

    const findings = checkOpenQuestions({ ...subject, decisions });

    expect(findings.find((f) => f.itemId === "OQ-009")).toBeUndefined();
  });
});
