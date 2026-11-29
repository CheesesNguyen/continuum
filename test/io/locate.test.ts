import { LineCounter, parseDocument } from "yaml";
import { describe, expect, test } from "vitest";
import { formatPath, locatePath } from "../../src/io/locate.ts";

function parse(text: string) {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { schema: "core", lineCounter });
  return { doc, lineCounter };
}

const TEXT = [
  "feature:", // 1
  "  id: password-reset", // 2
  "requirements:", // 3
  "  - id: REQ-001", // 4
  "    story:", // 5
  "      who: a user", // 6
  "    empty:", // 7
  "    items: [a, b]", // 8
  "",
].join("\n");

describe("formatPath", () => {
  test("joins keys with dots and array indexes with brackets", () => {
    expect(formatPath(["requirements", 2, "acceptanceCriteria", 0, "trigger"])).toBe(
      "requirements[2].acceptanceCriteria[0].trigger",
    );
  });

  test("returns an empty string for the document root", () => {
    expect(formatPath([])).toBe("");
  });

  test("quotes keys that are not plain identifiers", () => {
    expect(formatPath(["messages", "MSG-001", "a b"])).toBe('messages["MSG-001"]["a b"]');
  });

  test("starts with an index when the root is a sequence", () => {
    expect(formatPath([0, "id"])).toBe("[0].id");
  });
});

describe("locatePath", () => {
  test("points at a scalar value", () => {
    // Arrange
    const { doc, lineCounter } = parse(TEXT);

    // Act
    const position = locatePath(doc, lineCounter, ["feature", "id"]);

    // Assert
    expect(position).toEqual({ line: 2, column: 7 });
  });

  test("points at the key when the value is a block collection", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["requirements", 0, "story"])).toEqual({
      line: 5,
      column: 5,
    });
  });

  test("points at the key when the value is empty", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["requirements", 0, "empty"])).toEqual({
      line: 7,
      column: 5,
    });
  });

  test("points at a sequence item", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["requirements", 0, "items", 1])).toEqual({
      line: 8,
      column: 16,
    });
  });

  test("points at the nearest existing parent when a key is missing", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["requirements", 0, "story", "why"])).toEqual({
      line: 5,
      column: 5,
    });
  });

  test("points at the nearest existing parent when an index is out of range", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["requirements", 4, "id"])).toEqual({
      line: 3,
      column: 1,
    });
  });

  test("points at the start of the document for the root path and for an empty document", () => {
    const filled = parse(TEXT);
    const empty = parse("");

    expect(locatePath(filled.doc, filled.lineCounter, [])).toEqual({ line: 1, column: 1 });
    expect(locatePath(empty.doc, empty.lineCounter, ["feature"])).toEqual({ line: 1, column: 1 });
  });

  test("stops at a scalar when the path goes deeper than the document", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["feature", "id", "deeper"])).toEqual({
      line: 2,
      column: 7,
    });
  });
});

describe("locatePath with target key", () => {
  test("points at the key of a found entry even when its value is a scalar", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["feature", "id"], "key")).toEqual({ line: 2, column: 3 });
  });

  test("falls back to the nearest parent when the key does not exist", () => {
    const { doc, lineCounter } = parse(TEXT);

    expect(locatePath(doc, lineCounter, ["feature", "nope"], "key")).toEqual({
      line: 1,
      column: 1,
    });
  });
});
