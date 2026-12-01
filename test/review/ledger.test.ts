import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  anchorForSelection,
  carriedComments,
  emptyLedger,
  intakeComments,
} from "../../src/review/ledger.ts";
import type { CommentLedger, LedgerComment } from "../../src/schemas/comment-ledger.ts";
import type { ReviewCommentsInput } from "../../src/schemas/review-comments-input.ts";

// Comment intake and carry-forward (P4-08, REV-02). The page is the P4-06 golden for
// `password-reset` v2; every name is invented.

const PAGE = readFileSync(
  new URL("../fixtures/review/page-minimal-en.xhtml.txt", import.meta.url),
  "utf8",
);
const FEATURE = "password-reset";
const LINE = "continuum sign-off password-reset v2 sha256:0123456789abcdef";

type InputComment = ReviewCommentsInput["comments"][number];

const footer = (id: string, text: string, extra: Partial<InputComment> = {}): InputComment => ({
  id,
  location: "footer",
  author: "Reviewer One",
  text,
  ...extra,
});

const inline = (
  id: string,
  selection: string,
  extra: Partial<InputComment> = {},
): InputComment => ({
  id,
  location: "inline",
  author: "Reviewer Two",
  text: `About "${selection}"`,
  selection,
  ...extra,
});

const pull = (...comments: InputComment[]): ReviewCommentsInput => ({
  pageId: "700100",
  comments,
});

function intake(
  input: ReviewCommentsInput,
  ledger: CommentLedger = emptyLedger(FEATURE),
  onVersion = "v2",
): CommentLedger {
  return intakeComments({ ledger, input, onVersion, page: PAGE });
}

const entry = (ledger: CommentLedger, ref: string): LedgerComment | undefined =>
  ledger.comments.find((c) => c.ref === ref);

describe("intakeComments: refs", () => {
  test("footer and inline comments get C1, C2, … in input order", () => {
    // Act
    const ledger = intake(pull(footer("800001", "First"), inline("800002", "send no email")));

    // Assert
    expect(ledger).toEqual({
      schemaVersion: 1,
      feature: FEATURE,
      comments: [
        {
          ref: "C1",
          confluenceId: "800001",
          kind: "footer",
          author: "Reviewer One",
          onVersion: "v2",
          anchor: null,
          text: "First",
          resolution: null,
        },
        {
          ref: "C2",
          confluenceId: "800002",
          kind: "inline",
          author: "Reviewer Two",
          onVersion: "v2",
          anchor: "REQ-001.AC-02",
          text: 'About "send no email"',
          resolution: null,
        },
      ],
    });
  });

  test("a known comment keeps its ref and new ones continue after the highest ref", () => {
    // Arrange
    const first = intake(pull(footer("800001", "First"), footer("800002", "Second")));
    const withEdit: CommentLedger = {
      ...first,
      comments: [
        ...first.comments,
        {
          ref: "C7",
          confluenceId: null,
          kind: "direct-edit",
          author: "Space Admin",
          onVersion: "v2",
          anchor: null,
          text: "edited text",
          resolution: null,
        },
      ],
    };

    // Act
    const ledger = intake(pull(footer("800003", "Third"), footer("800001", "First")), withEdit);

    // Assert
    expect(ledger.comments.map((c) => [c.ref, c.confluenceId])).toEqual([
      ["C1", "800001"],
      ["C2", "800002"],
      ["C7", null],
      ["C8", "800003"],
    ]);
  });

  test("refs stay in numeric order past C9", () => {
    // Arrange
    const ids = Array.from({ length: 11 }, (_, i) => footer(String(800001 + i), `N${String(i)}`));

    // Act
    const ledger = intake(pull(...ids));

    // Assert
    expect(ledger.comments.map((c) => c.ref).slice(8)).toEqual(["C9", "C10", "C11"]);
  });

  test("a comment no longer on Confluence stays in the ledger", () => {
    // Arrange
    const first = intake(pull(footer("800001", "First")));

    // Act
    const ledger = intake(pull(), first);

    // Assert
    expect(ledger).toEqual(first);
  });

  test("the same Confluence comment listed twice gets one entry", () => {
    // Act
    const ledger = intake(pull(footer("800001", "First"), footer("800001", "First")));

    // Assert
    expect(ledger.comments).toHaveLength(1);
  });
});

describe("anchorForSelection", () => {
  test.each([
    ["text inside one AC", "send no email", "REQ-001.AC-02"],
    ["a heading title", "Request a reset link", "REQ-001"],
    ["text of a Field", "email; mandatory: true", "REQ-001.FLD-01"],
    ["text of a Message", "within 30 minutes to choose", "MSG-002"],
    ["a selection spread over lines and spaces", "Reset  your password\nUse the link", "MSG-002"],
    ["an Open Question", "stay valid until it expires", "OQ-001"],
  ])("maps %s to its item", (_name, selection, expected) => {
    expect(anchorForSelection(PAGE, selection)).toBe(expected);
  });

  test.each([
    ["text in several items", "Reset your password"],
    ["text in no item", "nothing like this"],
    ["text above the first item", "To sign off this version"],
    ["a section heading after the items", "Carried-forward comments"],
    ["an item ID inside the anchor macro only", 'ac:name="anchor"'],
    ["a blank selection", "   "],
  ])("gives null for %s", (_name, selection) => {
    expect(anchorForSelection(PAGE, selection)).toBeNull();
  });

  test("decodes entities so a selection with < and & matches", () => {
    // Arrange
    const page =
      '<h3><ac:structured-macro ac:name="anchor" ac:schema-version="1"><ac:parameter ac:name="">MSG-001</ac:parameter></ac:structured-macro>MSG-001 error</h3>\n<p>Amount &lt; 5 &amp;&gt; more</p>\n';

    // Act / Assert
    expect(anchorForSelection(page, "Amount < 5 &> more")).toBe("MSG-001");
  });
});

describe("intakeComments: kinds and anchors", () => {
  test("an inline comment whose selection is ambiguous gets anchor null", () => {
    // Act
    const ledger = intake(pull(inline("800001", "Reset your password")));

    // Assert
    expect(entry(ledger, "C1")?.anchor).toBeNull();
  });

  test("an inline comment with no selection gets anchor null", () => {
    // Act
    const ledger = intake(pull({ id: "800001", location: "inline", author: "R", text: "Hm" }));

    // Assert
    expect(entry(ledger, "C1")).toMatchObject({ kind: "inline", anchor: null });
  });

  test("a footer comment holding the Sign-off line is split out as signoff", () => {
    // Act
    const ledger = intake(
      pull(
        footer("800001", LINE),
        footer("800002", `**${LINE}**`),
        footer("800003", `<p>  ${LINE.replace("v2 ", "v2\n")}  </p>`),
        footer("800004", `\`${LINE}\``),
      ),
    );

    // Assert
    expect(ledger.comments.map((c) => c.kind)).toEqual([
      "signoff",
      "signoff",
      "signoff",
      "signoff",
    ]);
  });

  test.each([
    ["another feature's line", LINE.replace("password-reset", "checkout")],
    ["a line with words around it", `I approve: ${LINE}`],
    ["a malformed line", LINE.replace("sha256:", "md5:")],
  ])("%s stays a footer comment", (_name, text) => {
    expect(entry(intake(pull(footer("800001", text))), "C1")?.kind).toBe("footer");
  });

  test("the Sign-off line in an inline comment stays inline", () => {
    // Act
    const ledger = intake(pull(inline("800001", "send no email", { text: LINE })));

    // Assert
    expect(entry(ledger, "C1")?.kind).toBe("inline");
  });

  test("a resolved comment on Confluence with no resolution in the ledger is still open", () => {
    // Act
    const ledger = intake(pull(inline("800001", "send no email", { resolved: true })));

    // Assert
    expect(entry(ledger, "C1")?.resolution).toBeNull();
    expect(carriedComments(ledger).map((c) => c.ref)).toEqual(["C1"]);
  });
});

describe("intakeComments: replies", () => {
  test("a reply attaches to its parent, even when listed first", () => {
    // Act
    const ledger = intake(
      pull(footer("800002", "Agreed", { parentId: "800001" }), inline("800001", "send no email")),
    );

    // Assert
    expect(entry(ledger, "C1")).toMatchObject({
      confluenceId: "800002",
      parent: "C2",
      anchor: "REQ-001.AC-02",
    });
    expect(entry(ledger, "C2")?.parent).toBeUndefined();
  });

  test("a reply takes its parent's anchor", () => {
    // Act
    const ledger = intake(
      pull(inline("800001", "send no email"), footer("800002", "Agreed", { parentId: "800001" })),
    );

    // Assert
    expect(entry(ledger, "C2")?.anchor).toBe("REQ-001.AC-02");
  });

  test("a reply to a parent already in the ledger attaches to that entry", () => {
    // Arrange
    const first = intake(pull(footer("800001", "First")), emptyLedger(FEATURE), "v1");

    // Act
    const ledger = intake(pull(footer("800002", "Reply", { parentId: "800001" })), first);

    // Assert
    expect(entry(ledger, "C2")?.parent).toBe("C1");
  });

  test("a reply whose parent is unknown has no parent", () => {
    // Act
    const ledger = intake(pull(footer("800002", "Reply", { parentId: "800001" })));

    // Assert
    expect(entry(ledger, "C1")?.parent).toBeUndefined();
  });

  test("a reply holding the Sign-off line stays a footer comment", () => {
    // Act
    const ledger = intake(
      pull(footer("800001", "First"), footer("800002", LINE, { parentId: "800001" })),
    );

    // Assert
    expect(entry(ledger, "C2")?.kind).toBe("footer");
  });
});

describe("intakeComments: carry-forward and re-pull", () => {
  const V1 = intake(
    pull(
      footer("800001", "Open on v1"),
      footer("800002", "Resolved on v1"),
      footer("800003", LINE.replace("v2", "v1")),
    ),
    emptyLedger(FEATURE),
    "v1",
  );
  const RESOLVED: CommentLedger = {
    ...V1,
    comments: V1.comments.map((c) => (c.ref === "C2" ? { ...c, resolution: "OQ-001" } : c)),
  };

  test("an unresolved comment pulled again on a later version keeps its origin onVersion", () => {
    // Act
    const ledger = intake(pull(footer("800001", "Open on v1"), footer("800004", "New")), RESOLVED);

    // Assert
    expect(entry(ledger, "C1")?.onVersion).toBe("v1");
    expect(entry(ledger, "C3")?.kind).toBe("signoff");
    expect(entry(ledger, "C4")?.onVersion).toBe("v2");
    expect(entry(ledger, "C2")?.resolution).toBe("OQ-001");
  });

  test("carriedComments lists unresolved non-Sign-off comments with their origin version", () => {
    // Act
    const carried = carriedComments(RESOLVED);

    // Assert
    expect(carried).toEqual([
      { ref: "C1", onVersion: "v1", anchor: null, author: "Reviewer One", text: "Open on v1" },
    ]);
  });

  test("re-pulling the same input changes nothing", () => {
    // Arrange
    const input = pull(
      footer("800001", "Open on v1"),
      inline("800005", "send no email"),
      footer("800006", "Reply", { parentId: "800005" }),
    );
    const once = intake(input, RESOLVED);

    // Act
    const twice = intake(input, once);

    // Assert
    expect(twice).toEqual(once);
  });

  test("an edited comment keeps its entry and origin, takes the new text, and is open again", () => {
    // Act
    const ledger = intake(pull(footer("800002", "Resolved on v1, reworded")), RESOLVED);

    // Assert
    expect(entry(ledger, "C2")).toMatchObject({
      onVersion: "v1",
      resolution: null,
      text: "Resolved on v1, reworded",
    });
  });

  test("an unchanged comment keeps its resolution", () => {
    // Arrange
    const same = entry(RESOLVED, "C2")?.text ?? "";

    // Act
    const ledger = intake(pull(footer("800002", same)), RESOLVED);

    // Assert
    expect(entry(ledger, "C2")?.resolution).toBe("OQ-001");
  });

  test("a Sign-off comment edited away from the line becomes a footer comment", () => {
    // Act
    const ledger = intake(pull(footer("800003", "Withdrawn")), RESOLVED);

    // Assert
    expect(entry(ledger, "C3")?.kind).toBe("footer");
  });

  test("neither the ledger nor the input is mutated", () => {
    // Arrange
    const input = pull(footer("800001", "Changed"), footer("800009", "New"));
    const ledgerCopy = structuredClone(RESOLVED);
    const inputCopy = structuredClone(input);

    // Act
    intake(input, RESOLVED);

    // Assert
    expect(RESOLVED).toEqual(ledgerCopy);
    expect(input).toEqual(inputCopy);
  });
});
