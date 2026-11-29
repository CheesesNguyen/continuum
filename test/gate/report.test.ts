import { describe, expect, test } from "vitest";
import type { Finding } from "../../src/gate/report.ts";
import { sortFindings } from "../../src/gate/report.ts";

const base: Finding = {
  rule: "integrity/duplicate-id",
  kind: "invalid",
  file: "b.yaml",
  message: "m",
};

describe("sortFindings", () => {
  test("orders by file, line, column, rule, then item ID without mutating the input", () => {
    // Arrange
    const findings: Finding[] = [
      { ...base, file: "b.yaml", line: 2, column: 1 },
      { ...base, file: "a.yaml", line: 9, column: 1 },
      { ...base, file: "b.yaml", line: 1, column: 5, rule: "integrity/z" },
      { ...base, file: "b.yaml", line: 1, column: 5, rule: "integrity/a", itemId: "REQ-002" },
      { ...base, file: "b.yaml", line: 1, column: 5, rule: "integrity/a", itemId: "REQ-001" },
      { ...base, file: "b.yaml", line: 1, column: 2 },
      { ...base, file: "b.yaml" },
    ];
    const before = [...findings];

    // Act
    const sorted = sortFindings(findings);

    // Assert
    expect(findings).toEqual(before);
    expect(sorted.map((f) => [f.file, f.line, f.column, f.rule, f.itemId])).toEqual([
      ["a.yaml", 9, 1, "integrity/duplicate-id", undefined],
      ["b.yaml", undefined, undefined, "integrity/duplicate-id", undefined],
      ["b.yaml", 1, 2, "integrity/duplicate-id", undefined],
      ["b.yaml", 1, 5, "integrity/a", "REQ-001"],
      ["b.yaml", 1, 5, "integrity/a", "REQ-002"],
      ["b.yaml", 1, 5, "integrity/z", undefined],
      ["b.yaml", 2, 1, "integrity/duplicate-id", undefined],
    ]);
  });

  test("breaks a full tie on the message so the order never depends on input order", () => {
    const one = { ...base, message: "b" };
    const two = { ...base, message: "a" };

    expect(sortFindings([one, two])).toEqual(sortFindings([two, one]));
  });
});
