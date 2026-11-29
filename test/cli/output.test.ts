import { describe, expect, test } from "vitest";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../../src/cli/output.ts";

/** Raw C0/C1 controls and bidi overrides: none may reach a terminal. Newline is checked apart. */
const RAW_CONTROL = new RegExp(String.raw`[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]`);
const HOSTILE = "a\u001b]0;evil\u0007b\u001b[2Jc\nd\u009be\u202ef\u2066g\u007f";
const ESCAPED = String.raw`a\u{1B}]0;evil\u{07}b\u{1B}[2Jc\u{0A}d\u{9B}e\u{202E}f\u{2066}g\u{7F}`;

describe("escapeControls", () => {
  test("replaces C0, C1, DEL and bidi controls with \\u{XX} notation", () => {
    // Act
    const escaped = escapeControls(HOSTILE);

    // Assert
    expect(escaped).toBe(ESCAPED);
    expect(escaped).not.toMatch(RAW_CONTROL);
  });

  test("leaves ordinary text, including Vietnamese, unchanged", () => {
    expect(escapeControls('Cải tiến "Danh bạ" — REQ-001.AC-01')).toBe(
      'Cải tiến "Danh bạ" — REQ-001.AC-01',
    );
  });
});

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

describe("formatFindingLine — hostile values", () => {
  test("escapes control characters in the file, rule and message", () => {
    const line = formatFindingLine({
      rule: `r${HOSTILE}`,
      kind: "invalid",
      file: `${HOSTILE}.yaml`,
      line: 1,
      column: 2,
      message: `m ${HOSTILE}`,
    });

    expect(line).not.toMatch(RAW_CONTROL);
    expect(line).toBe(`${ESCAPED}.yaml:1:2 r${ESCAPED}: m ${ESCAPED}`);
  });
});

describe("writeUsageError", () => {
  test("escapes control characters in a text usage error on stderr", () => {
    const written: string[] = [];
    const writers = { writeOut: () => undefined, writeErr: (text: string) => written.push(text) };

    writeUsageError(writers, false, "usage/x", `unknown feature "${HOSTILE}"`);

    expect(written).toEqual([`continuum: unknown feature "${ESCAPED}"\n`]);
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

  test("escapes every control and bidi character, and the text still parses back to the input", () => {
    // Arrange
    const finding = {
      rule: "integrity/feature-id",
      kind: "invalid" as const,
      file: `${HOSTILE}.yaml`,
      message: HOSTILE,
    };

    // Act
    const text = jsonEnvelope(false, { features: [HOSTILE] }, [finding]);

    // Assert
    expect(text.replaceAll("\n", "")).not.toMatch(RAW_CONTROL);
    expect(JSON.parse(text)).toEqual({
      ok: false,
      data: { features: [HOSTILE] },
      errors: [finding],
    });
  });
});
