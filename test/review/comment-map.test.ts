import { describe, expect, test } from "vitest";
import { applyCommentMap } from "../../src/review/comment-map.ts";
import type { CommentLedger } from "../../src/schemas/comment-ledger.ts";

// The comment map the resolve-review skill prints (`C1 → DEC-…, intended class: …`), applied to
// the ledger (P4-12, REV-02). Every name is invented.

const KNOWN = {
  decisions: new Set(["DEC-20261130-8c7f", "DEC-20261130-41d2"]),
  openQuestions: new Set(["OQ-001", "OQ-003"]),
};

const ledger: CommentLedger = {
  schemaVersion: 1,
  feature: "password-reset",
  comments: [
    ["C1", "footer"],
    ["C2", "inline"],
    ["C3", "footer"],
  ].map(([ref, kind]) => ({
    ref: ref as "C1",
    confluenceId: `80000${(ref as string).slice(1)}`,
    kind: kind as "footer",
    author: "Reviewer One",
    onVersion: "v1",
    anchor: null,
    text: `Comment ${ref as string}`,
    resolution: null,
  })),
};

const resolutions = (result: ReturnType<typeof applyCommentMap>) =>
  result.ok ? result.ledger.comments.map((c) => c.resolution) : result.problems;

describe("applyCommentMap", () => {
  test("a Decision line and an open Open Question line resolve their comments", () => {
    const text = [
      "C1 → DEC-20261130-8c7f, intended class: clarification",
      "C3 → OQ-003, open",
    ].join("\n");

    const result = applyCommentMap(ledger, text, KNOWN);

    expect(resolutions(result)).toEqual(["DEC-20261130-8c7f", null, "OQ-003"]);
    expect(result.ok && result.changed).toBe(2);
  });

  test("accepts -> for the arrow, blank lines and indentation", () => {
    const text = "\n  C2 -> DEC-20261130-41d2, intended class: change\n\n";

    expect(resolutions(applyCommentMap(ledger, text, KNOWN))).toEqual([
      null,
      "DEC-20261130-41d2",
      null,
    ]);
  });

  test("a line with both IDs resolves by the Decision", () => {
    const text = "C1 → DEC-20261130-8c7f, OQ-003, intended class: clarification";

    expect(resolutions(applyCommentMap(ledger, text, KNOWN))[0]).toBe("DEC-20261130-8c7f");
  });

  test("the same map twice changes nothing", () => {
    const text = "C1 → DEC-20261130-8c7f, intended class: clarification";
    const first = applyCommentMap(ledger, text, KNOWN);
    if (!first.ok) throw new Error("expected ok");

    const second = applyCommentMap(first.ledger, text, KNOWN);

    expect(second.ok && second.changed).toBe(0);
    expect(second.ok && second.ledger).toEqual(first.ledger);
  });

  test("refuses a ref the ledger does not have", () => {
    const result = applyCommentMap(ledger, "C9 → DEC-20261130-8c7f", KNOWN);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.problems.join("\n")).toContain("C9");
  });

  test("refuses a Decision or Open Question that does not exist", () => {
    const result = applyCommentMap(ledger, "C1 → DEC-20261130-0000\nC2 → OQ-009, open", KNOWN);

    expect(!result.ok && result.problems).toHaveLength(2);
  });

  test("refuses a line that is not a map line, and a line with no ID", () => {
    const result = applyCommentMap(
      ledger,
      "first comment is fine\nC1 → intended class: change",
      KNOWN,
    );

    expect(!result.ok && result.problems).toHaveLength(2);
  });

  test("one bad line writes nothing: the ledger is not returned", () => {
    const result = applyCommentMap(ledger, "C1 → DEC-20261130-8c7f\nC9 → OQ-001", KNOWN);

    expect(result.ok).toBe(false);
  });

  test("refuses an empty map", () => {
    expect(applyCommentMap(ledger, "  \n", KNOWN).ok).toBe(false);
  });
});
