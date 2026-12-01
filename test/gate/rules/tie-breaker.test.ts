import { describe, expect, test } from "vitest";
import { checkReadiness } from "../../../src/gate/readiness.ts";
import { checkTieBreaker } from "../../../src/gate/rules/tie-breaker.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

// OQ-006 is the fixture's reviewer-conflict; DEC-20261129-bbbb resolves it, decidedBy "Product Owner".
const TIE_BREAKER = { id: "po", name: "Product Owner", confluenceUser: "po.example" };

function subject() {
  return gateFixture("open-questions/contract.yaml", "open-questions/decisions");
}

describe("gate/tie-breaker", () => {
  test("passes when the conflict is decided by the tie-breaker's name", () => {
    // Arrange
    const input = { ...subject(), tieBreaker: TIE_BREAKER };

    // Act
    const findings = checkTieBreaker(input);

    // Assert
    expect(findings).toEqual([]);
  });

  test("passes when decidedBy is the tie-breaker's ID, ignoring case and spacing", () => {
    const base = subject();
    const decisions = base.decisions.map((d) => ({
      ...d,
      value: { ...d.value, decidedBy: "  PO " },
    }));

    expect(checkTieBreaker({ ...base, decisions, tieBreaker: TIE_BREAKER })).toEqual([]);
  });

  test("fails when a reviewer-conflict is resolved by someone else", () => {
    // Arrange
    const input = { ...subject(), tieBreaker: { ...TIE_BREAKER, id: "qa", name: "Test Lead" } };

    // Act
    const findings = checkTieBreaker(input);

    // Assert
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      rule: "gate/tie-breaker",
      kind: "gate",
      itemId: "OQ-006",
      message:
        "OQ-006: reviewer-conflict must be decided by the tie-breaker qa; DEC-20261129-bbbb names someone else",
    });
  });

  test("without a tie-breaker the rule does nothing", () => {
    expect(checkTieBreaker(subject())).toEqual([]);
  });

  test("does not report conflicts that have no usable Decision yet", () => {
    // OQ-008 has no resolvedBy: gate/open-questions owns that failure.
    const findings = checkTieBreaker({ ...subject(), decisions: [], tieBreaker: TIE_BREAKER });

    expect(findings).toEqual([]);
  });

  test("two unresolved conflicts keep the Contract not-Ready", () => {
    // Arrange
    const input = { ...subject(), tieBreaker: { ...TIE_BREAKER, id: "qa", name: "Test Lead" } };

    // Act
    const rules = checkReadiness(input).map((f) => f.rule);

    // Assert
    expect(rules).toContain("gate/open-questions");
    expect(rules).toContain("gate/tie-breaker");
  });
});
