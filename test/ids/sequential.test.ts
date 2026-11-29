import { describe, expect, test } from "vitest";
import {
  formatSequentialId,
  nextSequentialId,
  parseSequentialId,
  SequentialIdError,
  type SequentialKind,
} from "../../src/ids/sequential.ts";

describe("parseSequentialId", () => {
  test.each([
    ["REQ-001", { kind: "REQ", number: 1 }],
    ["REQ-1000", { kind: "REQ", number: 1000 }],
    ["MSG-012", { kind: "MSG", number: 12 }],
    ["OQ-004", { kind: "OQ", number: 4 }],
    ["SUP-002", { kind: "SUP", number: 2 }],
    ["REQ-001.AC-02", { kind: "AC", number: 2, parent: "REQ-001" }],
    ["REQ-007.FLD-03", { kind: "FLD", number: 3, parent: "REQ-007" }],
    ["REQ-001.AC-100", { kind: "AC", number: 100, parent: "REQ-001" }],
  ])("parses %s", (id, expected) => {
    // Act
    const result = parseSequentialId(id);

    // Assert
    expect(result).toEqual({ ok: true, value: expected });
  });

  test("omits parent for top-level IDs", () => {
    const result = parseSequentialId("MSG-001");

    expect(result.ok && "parent" in result.value).toBe(false);
  });

  test.each(["REQ-1", "AC-02", "MSG-001.AC-01", "req-001", "REQ-+01", "", "DEC-20261129-7f3a"])(
    "returns a typed error for %j",
    (id) => {
      // Act
      const result = parseSequentialId(id);

      // Assert
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.error).toBeInstanceOf(SequentialIdError);
      expect(result.error.code).toBe("invalid-id");
      expect(result.error.message).toContain(JSON.stringify(id));
    },
  );
});

describe("formatSequentialId", () => {
  test.each<[SequentialKind, number, string | undefined, string]>([
    ["REQ", 1, undefined, "REQ-001"],
    ["REQ", 1000, undefined, "REQ-1000"],
    ["MSG", 12, undefined, "MSG-012"],
    ["OQ", 4, undefined, "OQ-004"],
    ["SUP", 2, undefined, "SUP-002"],
    ["AC", 2, "REQ-001", "REQ-001.AC-02"],
    ["FLD", 3, "REQ-010", "REQ-010.FLD-03"],
    ["AC", 123, "REQ-001", "REQ-001.AC-123"],
  ])("formats %s %i (parent %s) as %s", (kind, number, parent, expected) => {
    expect(formatSequentialId(kind, number, parent)).toBe(expected);
  });

  test("round-trips with parseSequentialId", () => {
    const id = formatSequentialId("FLD", 7, "REQ-042");

    expect(parseSequentialId(id)).toEqual({
      ok: true,
      value: { kind: "FLD", number: 7, parent: "REQ-042" },
    });
  });

  test.each([
    ["AC", 1, undefined, "missing-parent"],
    ["FLD", 1, undefined, "missing-parent"],
    ["REQ", 1, "REQ-001", "unexpected-parent"],
    ["AC", 1, "REQ-1", "invalid-parent"],
    ["AC", 1, "MSG-001", "invalid-parent"],
    ["REQ", 0, undefined, "invalid-number"],
    ["REQ", -1, undefined, "invalid-number"],
    ["REQ", 1.5, undefined, "invalid-number"],
    ["REQ", 1_000_000_000, undefined, "invalid-number"],
    ["XYZ", 1, undefined, "invalid-kind"],
  ])("throws %s for kind %s number %s parent %s", (kind, number, parent, code) => {
    // Act
    const act = () => formatSequentialId(kind as "REQ", number, parent);

    // Assert
    expect(act).toThrow(SequentialIdError);
    expect(act).toThrow(expect.objectContaining({ code }) as Error);
  });
});

describe("nextSequentialId", () => {
  test("returns number 1 when there are no existing IDs", () => {
    expect(nextSequentialId([], "REQ")).toBe("REQ-001");
  });

  test("returns max + 1 and keeps gaps (never renumbers)", () => {
    // Arrange
    const existing = ["REQ-001", "REQ-004", "REQ-002"];

    // Act
    const next = nextSequentialId(existing, "REQ");

    // Assert
    expect(next).toBe("REQ-005");
    expect(existing).toEqual(["REQ-001", "REQ-004", "REQ-002"]);
  });

  test("counts only IDs of the requested kind", () => {
    const existing = ["REQ-009", "MSG-002", "REQ-001.AC-05", "OQ-003"];

    expect(nextSequentialId(existing, "MSG")).toBe("MSG-003");
    expect(nextSequentialId(existing, "SUP")).toBe("SUP-001");
  });

  test("counts child IDs only under the given parent Requirement", () => {
    const existing = ["REQ-001.AC-01", "REQ-001.AC-03", "REQ-002.AC-07", "REQ-001.FLD-09"];

    expect(nextSequentialId(existing, "AC", "REQ-001")).toBe("REQ-001.AC-04");
    expect(nextSequentialId(existing, "AC", "REQ-002")).toBe("REQ-002.AC-08");
    expect(nextSequentialId(existing, "AC", "REQ-003")).toBe("REQ-003.AC-01");
    expect(nextSequentialId(existing, "FLD", "REQ-001")).toBe("REQ-001.FLD-10");
  });

  test("grows past the padding width", () => {
    expect(nextSequentialId(["REQ-999"], "REQ")).toBe("REQ-1000");
  });

  test("throws on a malformed existing ID instead of ignoring it", () => {
    const act = () => nextSequentialId(["REQ-001", "REQ-7"], "REQ");

    expect(act).toThrow(SequentialIdError);
    expect(act).toThrow(/"REQ-7"/);
  });

  test("throws when a child kind has no parent", () => {
    expect(() => nextSequentialId([], "AC")).toThrow(SequentialIdError);
  });
});
