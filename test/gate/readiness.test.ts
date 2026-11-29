import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, test } from "vitest";
import { checkReadiness } from "../../src/gate/readiness.ts";
import { sortFindings } from "../../src/gate/report.ts";
import { gateFixture, loadReadinessInput } from "../fixtures/synthetic/gate/load.ts";

const DIRECTORY_SEARCH = "features/directory-search";
const ROOM_BOOKING = "features/room-booking-series";

interface OracleRow {
  readonly rule: string;
  readonly itemId: string;
}

/** The `{rule, itemId}` rows of expected-gate.yaml, with short rule names mapped to `gate/…`. */
function oracle(): string[] {
  const path = fileURLToPath(
    new URL(`../fixtures/${DIRECTORY_SEARCH}/expected-gate.yaml`, import.meta.url),
  );
  const parsed = parse(readFileSync(path, "utf8")) as { as_found: { failures: OracleRow[] } };
  return parsed.as_found.failures.map((row) => `gate/${row.rule} ${row.itemId}`).sort();
}

describe("checkReadiness — real-document fixtures (SC2)", () => {
  test("directory-search as-found fails with exactly the oracle's {rule, itemId} set", () => {
    // Arrange
    const subject = loadReadinessInput(`${DIRECTORY_SEARCH}/as-found/contract.yaml`);
    const expected = oracle();

    // Act
    const findings = checkReadiness(subject);

    // Assert
    expect(expected).toHaveLength(53);
    expect(findings.map((f) => `${f.rule} ${f.itemId ?? ""}`).sort()).toEqual(expected);
  });

  test("directory-search resolved, with its Decisions, passes with zero findings", () => {
    const subject = loadReadinessInput(
      `${DIRECTORY_SEARCH}/resolved/contract.yaml`,
      `${DIRECTORY_SEARCH}/resolved/decisions`,
    );

    expect(checkReadiness(subject)).toEqual([]);
  });

  // No oracle for room-booking-series: these counts pin today's result (ai-inferred items, an
  // email Message without subject, unresolved Open Questions) so a change is noticed.
  test.each([
    [
      "v1.contract.yaml",
      { "gate/provenance": 8, "gate/message-refs": 1, "gate/open-questions": 1 },
    ],
    [
      "v2.contract.yaml",
      { "gate/provenance": 8, "gate/message-refs": 1, "gate/open-questions": 4 },
    ],
  ])("room-booking-series %s reports findings per rule %j", (file, expected) => {
    const findings = checkReadiness(loadReadinessInput(`${ROOM_BOOKING}/${file}`));

    const counts: Record<string, number> = {};
    for (const finding of findings) counts[finding.rule] = (counts[finding.rule] ?? 0) + 1;
    expect(counts).toEqual(expected);
  });
});

describe("checkReadiness", () => {
  test("runs every rule and returns the findings sorted by position", () => {
    // Arrange
    const subject = gateFixture("open-questions/contract.yaml", "open-questions/decisions");

    // Act
    const findings = checkReadiness(subject);

    // Assert
    expect(findings).toEqual(sortFindings(findings));
    expect(findings.every((f) => f.kind === "gate")).toBe(true);
    expect(findings.map((f) => f.itemId)).toEqual([
      "gate-questions",
      "OQ-001",
      "OQ-002",
      "OQ-003",
      "OQ-004",
      "OQ-007",
      "OQ-008",
      "OQ-009",
    ]);
  });

  test("collects findings from all six rules", () => {
    const rules = [
      "ears-parts.yaml",
      "requirement-coverage.yaml",
      "field-complete.yaml",
      "message-refs.yaml",
      "provenance.yaml",
      "open-questions/contract.yaml",
    ].flatMap((name) => checkReadiness(gateFixture(name)).map((f) => f.rule));

    expect(new Set(rules)).toEqual(
      new Set([
        "gate/ears-parts",
        "gate/requirement-coverage",
        "gate/field-complete",
        "gate/message-refs",
        "gate/open-questions",
        "gate/provenance",
      ]),
    );
  });

  test("never checks Supporting material: a broken SUP entry produces no finding", () => {
    // Arrange
    const subject = loadReadinessInput(
      `${DIRECTORY_SEARCH}/resolved/contract.yaml`,
      `${DIRECTORY_SEARCH}/resolved/decisions`,
    );
    const contract = subject.contract;
    if (contract === undefined) throw new Error("fixture has a contract");
    const brokenSup = {
      id: "SUP-099",
      kind: "document" as const,
      title: "Spec that does not exist",
      ref: "missing/nowhere.pdf",
    };
    const value = {
      ...contract.value,
      supportingMaterial: [...contract.value.supportingMaterial, brokenSup],
    };

    // Act
    const findings = checkReadiness({ ...subject, contract: { ...contract, value } });

    // Assert
    expect(findings).toEqual([]);
  });

  test("a feature with no loaded Contract has nothing to check", () => {
    expect(checkReadiness({ contract: undefined, decisions: [] })).toEqual([]);
  });
});
