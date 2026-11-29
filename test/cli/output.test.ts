import { describe, expect, test } from "vitest";
import { formatFindingLine, jsonEnvelope, loadErrorToFinding } from "../../src/cli/output.ts";

describe("formatFindingLine", () => {
  test("prints file:line:col rule: message", () => {
    // Arrange
    const finding = {
      rule: "integrity/duplicate-id",
      kind: "invalid" as const,
      itemId: "REQ-001",
      file: "a.yaml",
      line: 3,
      column: 7,
      message: "duplicate ID REQ-001",
    };

    // Act
    const line = formatFindingLine(finding);

    // Assert
    expect(line).toBe("a.yaml:3:7 integrity/duplicate-id: duplicate ID REQ-001");
  });

  test("prints only the file when the finding has no position", () => {
    const line = formatFindingLine({
      rule: "file/missing",
      kind: "invalid",
      file: "a.yaml",
      message: "gone",
    });

    expect(line).toBe("a.yaml file/missing: gone");
  });
});

describe("loadErrorToFinding", () => {
  test.each([
    ["yaml-syntax", "yaml/syntax"],
    ["yaml-duplicate-key", "yaml/duplicate-key"],
    ["yaml-unsafe", "yaml/unsafe"],
    ["schema", "schema/invalid"],
    ["file-missing", "file/missing"],
    ["file-unreadable", "file/unreadable"],
  ] as const)("maps %s to rule %s", (code, rule) => {
    const finding = loadErrorToFinding({
      file: "a.yaml",
      line: 1,
      column: 1,
      path: "",
      message: "m",
      code,
    });

    expect(finding.rule).toBe(rule);
  });

  test("puts the value path in front of the message", () => {
    const finding = loadErrorToFinding({
      file: "a.yaml",
      line: 2,
      column: 11,
      path: "feature.id",
      message: "bad",
      code: "schema",
    });

    expect(finding).toEqual({
      rule: "schema/invalid",
      kind: "invalid",
      file: "a.yaml",
      line: 2,
      column: 11,
      message: "feature.id: bad",
    });
  });
});

describe("jsonEnvelope", () => {
  test("writes ok, data, errors in that order with finding keys in a fixed order", () => {
    // Arrange
    const finding = {
      message: "m",
      file: "a.yaml",
      kind: "invalid" as const,
      rule: "r",
      column: 2,
      itemId: "REQ-001",
      line: 1,
    };

    // Act
    const text = jsonEnvelope(false, { features: ["alpha"] }, [finding]);

    // Assert
    expect(text).toBe(
      [
        "{",
        '  "ok": false,',
        '  "data": {',
        '    "features": [',
        '      "alpha"',
        "    ]",
        "  },",
        '  "errors": [',
        "    {",
        '      "rule": "r",',
        '      "kind": "invalid",',
        '      "itemId": "REQ-001",',
        '      "file": "a.yaml",',
        '      "line": 1,',
        '      "column": 2,',
        '      "message": "m"',
        "    }",
        "  ]",
        "}",
        "",
      ].join("\n"),
    );
  });

  test("leaves out absent optional keys and writes null data", () => {
    const text = jsonEnvelope(false, null, [{ rule: "usage/x", message: "m" }]);

    expect(JSON.parse(text)).toEqual({
      ok: false,
      data: null,
      errors: [{ rule: "usage/x", message: "m" }],
    });
  });
});
