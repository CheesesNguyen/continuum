import { describe, expect, test } from "vitest";
import { checkMessageRefs } from "../../../src/gate/rules/message-refs.ts";
import { gateFixture } from "../../fixtures/synthetic/gate/load.ts";

describe("gate/message-refs", () => {
  test("reports missing Messages on the AC and unused or incomplete Messages on the Message", () => {
    // Arrange
    const subject = gateFixture("message-refs.yaml");

    // Act
    const findings = checkMessageRefs(subject);

    // Assert
    expect(findings.map((f) => ({ itemId: f.itemId, line: f.line, message: f.message }))).toEqual([
      {
        itemId: "REQ-001.AC-02",
        line: 20,
        message: "REQ-001.AC-02: refers to MSG-009, which does not exist",
      },
      { itemId: "MSG-003", line: 40, message: "MSG-003: no acceptance criterion refers to it" },
      { itemId: "MSG-004", line: 44, message: "MSG-004: error needs text" },
      { itemId: "MSG-005", line: 47, message: "MSG-005: email needs subject, body" },
      { itemId: "MSG-006", line: 51, message: "MSG-006: notice needs text" },
      { itemId: "MSG-007", line: 54, message: "MSG-007: ui-text needs text" },
    ]);
    expect(new Set(findings.map((f) => `${f.rule} ${f.kind}`))).toEqual(
      new Set(["gate/message-refs gate"]),
    );
  });

  test("names every missing Message of one AC and every problem of one Message in one finding", () => {
    // Arrange
    const subject = gateFixture("message-refs.yaml");
    const contract = subject.contract;
    if (contract === undefined) throw new Error("fixture has a contract");
    const value = {
      ...contract.value,
      requirements: contract.value.requirements.map((requirement) => ({
        ...requirement,
        acceptanceCriteria: [
          {
            id: "REQ-001.AC-01",
            pattern: "ubiquitous" as const,
            response: "r",
            messages: [
              "MSG-001",
              "MSG-002",
              "MSG-004",
              "MSG-005",
              "MSG-006",
              "MSG-007",
              "MSG-008",
              "MSG-009",
            ],
            provenance: "stated" as const,
          },
        ],
      })),
      messages: [
        ...contract.value.messages,
        { id: "MSG-010", kind: "email" as const, provenance: "stated" as const },
      ],
    };

    // Act
    const findings = checkMessageRefs({ ...subject, contract: { ...contract, value } });

    // Assert
    expect(findings.map((f) => f.message)).toContain(
      "REQ-001.AC-01: refers to MSG-008, MSG-009, which do not exist",
    );
    expect(findings.map((f) => f.message)).toContain(
      "MSG-010: email needs subject, body; no acceptance criterion refers to it",
    );
  });
});
