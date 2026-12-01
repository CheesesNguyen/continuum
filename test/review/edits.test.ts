import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { suggestEdits } from "../../src/review/edits.ts";

// Direct-edit suggestions (P4-09, REV-03) on recorded text pairs. Every name is invented.

const BASE = readFileSync(new URL("../fixtures/review/edits/base.md.txt", import.meta.url), "utf8");
const WHO = { editor: "Space Admin", pageVersion: 4 } as const;

const edit = (from: string, to: string): string => {
  expect(BASE).toContain(from);
  return BASE.replace(from, to);
};

describe("suggestEdits", () => {
  test("gives one suggestion with the nearest item ID for one hunk", () => {
    const edited = edit("older than 30 minutes", "older than 10 minutes");

    const result = suggestEdits({ ...WHO, base: BASE, edited });

    expect(result).toEqual([
      {
        editor: "Space Admin",
        pageVersion: 4,
        anchor: "REQ-002.AC-01",
        removed: "When a link is older than 30 minutes, the system shall refuse it.",
        added: "When a link is older than 10 minutes, the system shall refuse it.",
      },
    ]);
  });

  test("gives anchor null for an edit above the first item", () => {
    const edited = edit("Intro paragraph from the BA.", "Intro paragraph from someone else.");

    const result = suggestEdits({ ...WHO, base: BASE, edited });

    expect(result).toHaveLength(1);
    expect(result[0]?.anchor).toBeNull();
  });

  test("gives no suggestion for an unchanged text", () => {
    expect(suggestEdits({ ...WHO, base: BASE, edited: BASE })).toEqual([]);
  });

  test("ignores a difference in line endings and trailing blanks", () => {
    const edited = BASE.replace(/\n/gu, "\r\n") + "\n\n";

    expect(suggestEdits({ ...WHO, base: BASE, edited })).toEqual([]);
  });

  test("reports a deleted section with its full text", () => {
    const section = [
      "## REQ-002 Reset links expire",
      "",
      "### REQ-002.AC-01",
      "",
      "When a link is older than 30 minutes, the system shall refuse it.",
      "",
    ].join("\n");

    const result = suggestEdits({ ...WHO, base: BASE, edited: edit(section, "") });

    expect(result).toHaveLength(1);
    expect(result[0]?.added).toBe("");
    expect(result[0]?.removed).toBe(section.trim());
    expect(result[0]?.anchor).toBe("REQ-002");
  });

  test("anchors an added section to the item above it", () => {
    const edited = edit(
      "the system shall show the same message.\n",
      "the system shall show the same message.\n\nAlso log the attempt.\n",
    );

    const result = suggestEdits({ ...WHO, base: BASE, edited });

    expect(result).toEqual([
      { ...WHO, anchor: "REQ-001.AC-02", removed: "", added: "Also log the attempt." },
    ]);
  });

  test("gives one suggestion per separate hunk, in page order", () => {
    const edited = edit("registered email", "known email").replace("has expired", "is gone");

    const result = suggestEdits({ ...WHO, base: BASE, edited });

    expect(result.map((s) => s.anchor)).toEqual(["REQ-001.AC-01", "MSG-001"]);
  });

  test("is deterministic", () => {
    const edited = edit("30 minutes", "5 minutes");

    expect(suggestEdits({ ...WHO, base: BASE, edited })).toEqual(
      suggestEdits({ ...WHO, base: BASE, edited }),
    );
  });
});

describe("suggestEdits size bound", () => {
  const lines = (prefix: string, count: number): string =>
    Array.from({ length: count }, (_, i) => `${prefix} line ${String(i)}`).join("\n");

  test("refuses two texts that differ over too many lines", () => {
    expect(() =>
      suggestEdits({ ...WHO, base: lines("a", 2500), edited: lines("b", 2500) }),
    ).toThrow(/too many lines/u);
  });

  test("still compares long texts when only a few lines differ", () => {
    const base = lines("same", 5000);
    const edited = base.replace("same line 2500", "changed line 2500");

    const result = suggestEdits({ ...WHO, base, edited });

    expect(result).toHaveLength(1);
    expect(result[0]?.added).toBe("changed line 2500");
  });
});
