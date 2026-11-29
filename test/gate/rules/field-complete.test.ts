import { describe, expect, test } from "vitest";
import { checkFieldComplete } from "../../../src/gate/rules/field-complete.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

describe("gate/field-complete", () => {
  test("reports each incomplete Field once with what it needs; none counts as described", () => {
    // Arrange
    const subject = gateFixture("field-complete.yaml");

    // Act
    const findings = checkFieldComplete(subject);

    // Assert
    expect(findings).toEqual(
      [
        ["REQ-001.FLD-02", 23, "REQ-001.FLD-02: needs mandatory"],
        ["REQ-001.FLD-03", 31, "REQ-001.FLD-03: needs limits"],
        ["REQ-001.FLD-04", 38, "REQ-001.FLD-04: needs limits (limits: {} describes nothing)"],
        ["REQ-001.FLD-05", 46, "REQ-001.FLD-05: needs format"],
        ["REQ-001.FLD-06", 53, "REQ-001.FLD-06: needs limits, format, default"],
        ["REQ-001.FLD-08", 67, "REQ-001.FLD-08: limits maxSizeMb does not fit type date"],
        [
          "REQ-001.FLD-09",
          77,
          "REQ-001.FLD-09: needs format; limits maxItems, allowed do not fit type text",
        ],
        ["REQ-001.FLD-14", 124, "REQ-001.FLD-14: limits min does not fit type boolean"],
      ].map(([itemId, line, message]) => ({
        rule: "gate/field-complete",
        kind: "gate",
        file: "synthetic/gate/field-complete.yaml",
        itemId,
        line,
        column: 9,
        message,
      })),
    );
  });
});
