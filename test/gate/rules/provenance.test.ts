import { describe, expect, test } from "vitest";
import { checkProvenance } from "../../../src/gate/rules/provenance.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

describe("gate/provenance", () => {
  test("reports every ai-inferred Requirement, Field, AC and Message; stated and confirmed pass", () => {
    // Arrange
    const subject = gateFixture("provenance.yaml");

    // Act
    const findings = checkProvenance(subject);

    // Assert
    expect(findings).toEqual(
      [
        ["REQ-001", 8, 5],
        ["REQ-001.FLD-01", 14, 9],
        ["REQ-001.AC-01", 31, 9],
        ["MSG-001", 52, 5],
      ].map(([itemId, line, column]) => ({
        rule: "gate/provenance",
        kind: "gate",
        file: "synthetic/gate/provenance.yaml",
        itemId,
        line,
        column,
        message: `${String(itemId)}: still ai-inferred, needs BA confirmation`,
      })),
    );
  });
});
