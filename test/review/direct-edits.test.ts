import { describe, expect, test } from "vitest";
import { addEditSuggestions } from "../../src/review/direct-edits.ts";
import type { EditSuggestion } from "../../src/review/edits.ts";
import { emptyLedger } from "../../src/review/ledger.ts";
import type { CommentLedger } from "../../src/schemas/comment-ledger.ts";

// Direct-edit suggestions become ledger entries of kind `direct-edit` (P4-12, REV-03).

const FEATURE = "password-reset";
const suggestion = (extra: Partial<EditSuggestion> = {}): EditSuggestion => ({
  editor: "Space Admin",
  pageVersion: 4,
  anchor: "REQ-002.AC-01",
  removed: "older than 30 minutes",
  added: "older than 10 minutes",
  ...extra,
});

describe("addEditSuggestions", () => {
  test("appends one direct-edit entry per suggestion with the next ref and no Confluence ID", () => {
    const start: CommentLedger = {
      ...emptyLedger(FEATURE),
      comments: [
        {
          ref: "C4",
          confluenceId: "800004",
          kind: "footer",
          author: "Reviewer One",
          onVersion: "v1",
          anchor: null,
          text: "Hello",
          resolution: null,
        },
      ],
    };

    const { ledger, added } = addEditSuggestions(
      start,
      [suggestion(), suggestion({ anchor: null })],
      "v2",
    );

    expect(added).toBe(2);
    expect(ledger.comments.map((c) => c.ref)).toEqual(["C4", "C5", "C6"]);
    expect(ledger.comments[1]).toMatchObject({
      confluenceId: null,
      kind: "direct-edit",
      author: "Space Admin",
      onVersion: "v2",
      anchor: "REQ-002.AC-01",
      resolution: null,
    });
    expect(ledger.comments[1]?.text).toContain("older than 30 minutes");
    expect(ledger.comments[1]?.text).toContain("older than 10 minutes");
    expect(ledger.comments[1]?.text).toContain("page version 4");
  });

  test("a deletion and an addition read as such", () => {
    const { ledger } = addEditSuggestions(
      emptyLedger(FEATURE),
      [suggestion({ added: "" }), suggestion({ removed: "", added: "A new line." })],
      "v1",
    );

    expect(ledger.comments[0]?.text).toContain("Removed");
    expect(ledger.comments[0]?.text).not.toContain("Added");
    expect(ledger.comments[1]?.text).toContain("Added");
    expect(ledger.comments[1]?.text).not.toContain("Removed");
  });

  test("the same suggestion again adds nothing", () => {
    const first = addEditSuggestions(emptyLedger(FEATURE), [suggestion()], "v2");

    const second = addEditSuggestions(first.ledger, [suggestion()], "v2");

    expect(second.added).toBe(0);
    expect(second.ledger).toEqual(first.ledger);
  });

  test("the same change on another page version is a new suggestion", () => {
    const first = addEditSuggestions(emptyLedger(FEATURE), [suggestion()], "v2");

    const second = addEditSuggestions(first.ledger, [suggestion({ pageVersion: 6 })], "v2");

    expect(second.added).toBe(1);
  });
});
