import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { isContractReady, isVerifiedSignoff } from "../../src/ready/contract-ready.ts";
import { commentText, parseDcEvidence } from "../../src/review/evidence/dc-rest.ts";
import type { DcEvidence } from "../../src/review/evidence/dc-rest.ts";
import { verifySignoffs } from "../../src/review/signoff-verify.ts";
import type { SignoffVerifyInput } from "../../src/review/signoff-verify.ts";
import type { RequiredReviewer } from "../../src/schemas/config.ts";
import type { ReviewState } from "../../src/schemas/review-state.ts";

// SC3 and REV-05: a Sign-off counts only when the raw Data Center REST evidence (fetched by CI or
// the DEV, never by the BA's agent) holds the exact Sign-off line, posted by the reviewer, not by
// the publisher, on the bound page, after the page version that carries the Contract Version.

const HASH = `sha256:0123456789abcdef${"0".repeat(48)}`;
const VERSION = { version: "v3", contentHash: HASH };

const OWNER: RequiredReviewer = {
  id: "business-owner",
  name: "Reviewer One",
  role: "BA",
  confluenceUser: "reviewer.one",
};
const TESTER: RequiredReviewer = {
  id: "tester",
  name: "Reviewer Two",
  role: "Tester",
  confluenceUser: "reviewer.two",
};
const REVIEWERS: readonly RequiredReviewer[] = [OWNER, TESTER];

const PUBLICATION = {
  contractVersion: "v3",
  contentHash: HASH,
  pageVersion: 7,
  recordedAt: "2026-03-10T09:01:00Z",
};

const REVIEW: ReviewState = {
  schemaVersion: 1,
  feature: "checkout",
  pageId: "700100",
  publishedBy: "ba.person",
  publications: [PUBLICATION],
};

type Json = Record<string, unknown>;

function fixture(name: string): unknown {
  const url = new URL(`../fixtures/atlassian/dc/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as unknown;
}

/** Deep copy of a fixture with one change applied. */
function edited(name: string, change: (value: Json) => void): unknown {
  const value = structuredClone(fixture(name)) as Json;
  change(value);
  return value;
}

const results = (value: Json): Json[] => value["results"] as Json[];
const first = (value: Json): Json => results(value)[0] ?? {};
const field = (value: Json, key: string): Json => value[key] as Json;

function parsed(page: unknown, comments: unknown): DcEvidence {
  const result = parseDcEvidence(page, comments);
  if (!result.ok) throw new Error(`evidence does not parse: ${result.errors.join("; ")}`);
  return result.value;
}

function input(
  evidence: DcEvidence | string,
  overrides: Partial<SignoffVerifyInput> = {},
): SignoffVerifyInput {
  const value =
    typeof evidence === "string" ? parsed(fixture("page-version"), fixture(evidence)) : evidence;
  return {
    feature: "checkout",
    version: VERSION,
    review: REVIEW,
    reviewers: REVIEWERS,
    evidence: value,
    ...overrides,
  };
}

const withComments = (comments: unknown): DcEvidence => parsed(fixture("page-version"), comments);

const rules = (result: ReturnType<typeof verifySignoffs>): string[] =>
  result.findings.map((finding) => `${finding.reviewerId ?? "-"} ${finding.rule}`);

const plain = (result: ReturnType<typeof verifySignoffs>) =>
  result.signoffs.map(({ reviewerId, contractVersion, contentHash }) => ({
    reviewerId,
    contractVersion,
    contentHash,
  }));

describe("parseDcEvidence: only raw DC REST JSON is evidence", () => {
  test("parses the recorded page and comment responses", () => {
    // Act
    const result = parseDcEvidence(fixture("page-version"), fixture("comments-mixed"));

    // Assert
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.page).toMatchObject({ id: "700100", version: { number: 7 } });
    expect(result.value.comments.map((c) => c.id)).toEqual([
      "800010",
      "800011",
      "800012",
      "800013",
      "800014",
    ]);
  });

  test("refuses MCP-shaped comments: a display name and no username (W0-1)", () => {
    // Arrange: mcp-atlassian's simplified comment output
    const mcp = [
      {
        id: "800001",
        author: "Reviewer One",
        body: "continuum sign-off checkout v3 sha256:0123456789abcdef",
        created: "2026-03-11 17:00:00 +07",
      },
    ];

    // Act
    const result = parseDcEvidence(fixture("page-version"), mcp);

    // Assert
    expect(result.ok).toBe(false);
  });

  test("refuses a comment whose author has no username", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      field(first(value), "history")["createdBy"] = { type: "known", displayName: "Reviewer One" };
    });

    // Act
    const result = parseDcEvidence(fixture("page-version"), comments);

    // Assert
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join("\n")).toContain("history.createdBy.username");
  });

  test("refuses a paged response: a Sign-off could be on the next page", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      value["_links"] = { next: "/rest/api/content/700100/child/comment?start=2" };
    });

    // Act
    const result = parseDcEvidence(fixture("page-version"), comments);

    // Assert
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join("\n")).toContain("next page");
  });

  test("refuses a date without a time zone", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      field(first(value), "history")["createdDate"] = "2026-03-11 10:00:00";
    });

    // Act
    const result = parseDcEvidence(fixture("page-version"), comments);

    // Assert
    expect(result.ok).toBe(false);
  });

  test("refuses a page response with no version", () => {
    // Arrange
    const page = edited("page-version", (value) => {
      delete value["version"];
    });

    // Act
    const result = parseDcEvidence(page, fixture("comments-signed-off"));

    // Assert
    expect(result.ok).toBe(false);
  });

  test("refuses the same comment listed twice", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      value["results"] = [...results(value), first(value)];
    });

    // Act
    const result = parseDcEvidence(fixture("page-version"), comments);

    // Assert
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join("\n")).toContain("800001");
  });
});

describe("commentText: markup removed, whitespace collapsed", () => {
  test.each([
    ["<p>continuum sign-off a v1 sha256:0123456789abcdef</p>"],
    ["<p><strong>continuum sign-off a v1 sha256:0123456789abcdef</strong></p>"],
    ["<p>  continuum&nbsp;sign-off\n a   v1 sha256:0123456789abcdef </p><p></p>"],
    ["<p>continuum&#160;sign-off a v1 sha256:0123456789abcdef<br/></p>"],
    ["<p>continuum&#xA0;sign-off&#x20;a v1 sha256:0123456789abcdef</p>"],
  ])("%s", (storage) => {
    // Act
    const text = commentText(storage);

    // Assert
    expect(text).toBe("continuum sign-off a v1 sha256:0123456789abcdef");
  });

  test("leaves an unknown or out-of-range entity as written, so the line does not match", () => {
    // Act
    const text = commentText("<p>continuum&bogus;sign-off&#x110000;a</p>");

    // Assert
    expect(text).toBe("continuum&bogus;sign-off&#x110000;a");
  });

  test("keeps the text of every element, so extra words stay visible", () => {
    // Act
    const text = commentText(
      "<p>continuum sign-off a v1 sha256:0123456789abcdef</p><p>but not REQ-002</p>",
    );

    // Assert
    expect(text).toBe("continuum sign-off a v1 sha256:0123456789abcdef but not REQ-002");
  });
});

describe("verifySignoffs: the only VerifiedSignoff factory", () => {
  test("the exact line by each reviewer, after the page version, verifies both", () => {
    // Act
    const result = verifySignoffs(input("comments-signed-off"));

    // Assert
    expect(result.findings).toEqual([]);
    expect(plain(result)).toEqual([
      { reviewerId: "business-owner", contractVersion: "v3", contentHash: HASH },
      { reviewerId: "tester", contractVersion: "v3", contentHash: HASH },
    ]);
  });

  test("a mixed thread verifies the one reviewer who posted the line", () => {
    // Act
    const result = verifySignoffs(input("comments-mixed"));

    // Assert
    expect(result.signoffs.map((s) => s.reviewerId)).toEqual(["business-owner"]);
    expect(rules(result)).toEqual(["tester ready/evidence-no-line"]);
  });

  test.each([
    [
      "comments-signoff-wrong-author",
      ["business-owner ready/evidence-wrong-author", "tester ready/evidence-wrong-author"],
    ],
    [
      "comments-signoff-by-publisher",
      ["business-owner ready/evidence-publisher", "tester ready/evidence-publisher"],
    ],
    [
      "comments-signoff-wrong-version",
      ["business-owner ready/evidence-no-line", "tester ready/evidence-no-line"],
    ],
    [
      "comments-signoff-wrong-hash",
      ["business-owner ready/evidence-no-line", "tester ready/evidence-no-line"],
    ],
    [
      "comments-signoff-stale",
      ["business-owner ready/evidence-stale", "tester ready/evidence-no-line"],
    ],
    [
      "comments-signoff-deleted",
      ["business-owner ready/evidence-deleted", "tester ready/evidence-no-line"],
    ],
    [
      "comments-signoff-edited-away",
      ["business-owner ready/evidence-no-line", "tester ready/evidence-no-line"],
    ],
  ])("%s fails with its own rule code", (name, expected) => {
    // Act
    const result = verifySignoffs(input(name));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(expected);
  });

  test("a line for another version names what it found", () => {
    // Act
    const result = verifySignoffs(input("comments-signoff-wrong-version"));

    // Assert
    expect(result.findings[0]?.message).toContain("v2");
    expect(result.findings[0]?.commentId).toBe("800022");
  });

  test("a different hash prefix for the right version fails", () => {
    // Arrange: the comments sign off v3 with hash 0123…, but v3 now has another hash
    const other = `sha256:fedcba9876543210${"0".repeat(48)}`;
    const review = { ...REVIEW, publications: [{ ...PUBLICATION, contentHash: other }] };

    // Act
    const result = verifySignoffs(
      input("comments-signed-off", { version: { version: "v3", contentHash: other }, review }),
    );

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual([
      "business-owner ready/evidence-no-line",
      "tester ready/evidence-no-line",
    ]);
  });

  test("evidence for another page is refused for everyone", () => {
    // Arrange
    const page = edited("page-version", (value) => {
      value["id"] = "700999";
    });

    // Act
    const result = verifySignoffs(input(parsed(page, fixture("comments-signed-off"))));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-wrong-page"]);
  });

  test("a comment on another page is refused for everyone", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      field(first(value), "container")["id"] = "700999";
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-wrong-page"]);
    expect(result.findings[0]?.commentId).toBe("800001");
  });

  test("evidence of another page version is refused: the timing check needs the recorded one", () => {
    // Arrange
    const page = edited("page-version", (value) => {
      field(value, "version")["number"] = 8;
    });

    // Act
    const result = verifySignoffs(input(parsed(page, fixture("comments-signed-off"))));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-invalid"]);
    expect(result.findings[0]?.message).toContain("page version 7");
  });

  test("the latest publication of the version decides the page version", () => {
    // Arrange: v3 was re-published as page version 9 after a direct edit
    const review = {
      ...REVIEW,
      publications: [PUBLICATION, { ...PUBLICATION, pageVersion: 9 }],
    };

    // Act
    const result = verifySignoffs(input("comments-signed-off", { review }));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(result.findings[0]?.message).toContain("page version 9");
  });

  test("a version never recorded as published on the page is refused", () => {
    // Arrange
    const review = { ...REVIEW, publications: [{ ...PUBLICATION, contractVersion: "v2" }] };

    // Act
    const result = verifySignoffs(input("comments-signed-off", { review }));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-invalid"]);
  });

  test("a review state of another feature is refused", () => {
    // Act
    const result = verifySignoffs(input("comments-signed-off", { feature: "payments" }));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-invalid"]);
  });

  test("a reviewer who is also the publisher cannot sign off their own version (decision 4)", () => {
    // Arrange
    const reviewers = [{ ...OWNER, confluenceUser: "ba.person" }, TESTER];

    // Act
    const result = verifySignoffs(input("comments-signoff-by-publisher", { reviewers }));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual([
      "business-owner ready/evidence-publisher",
      "tester ready/evidence-publisher",
    ]);
  });

  test("a recorded publishedBy the server does not confirm refuses the evidence (H1)", () => {
    // Arrange: an agent rewrote publishedBy; the fetched page says ba.person created and saved it
    const review = { ...REVIEW, publishedBy: "someone.else" };
    const reviewers = [{ ...OWNER, confluenceUser: "ba.person" }, TESTER];

    // Act
    const result = verifySignoffs(input("comments-signoff-by-publisher", { review, reviewers }));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual(["- ready/evidence-invalid"]);
    expect(result.findings[0]?.message).toContain('created by "ba.person"');
  });

  test("the page creator is a publisher even when another account saved the page version (H1 probe)", () => {
    // Arrange: review probe input. The BA is a reviewer, publishedBy is forged to "nobody", a
    // space admin saved the current page version, and the BA posted the line.
    const page = edited("page-version", (value) => {
      field(value, "version")["by"] = { type: "known", username: "space.admin" };
    });
    const comments = edited("comments-signed-off", (value) => {
      const comment = first(value);
      field(comment, "history")["createdBy"] = { type: "known", username: "ba.person" };
      field(comment, "version")["by"] = { type: "known", username: "ba.person" };
      value["results"] = [comment];
    });
    const reviewers = [{ ...OWNER, confluenceUser: "ba.person" }, TESTER];
    const evidence = parsed(page, comments);

    // Act: with the forged publishedBy, and with it naming the space admin who really saved it
    const forged = verifySignoffs(
      input(evidence, { reviewers, review: { ...REVIEW, publishedBy: "nobody" } }),
    );
    const saver = verifySignoffs(
      input(evidence, { reviewers, review: { ...REVIEW, publishedBy: "space.admin" } }),
    );

    // Assert
    expect(forged.signoffs).toEqual([]);
    expect(rules(forged)).toEqual(["- ready/evidence-invalid"]);
    expect(saver.signoffs).toEqual([]);
    expect(rules(saver)).toEqual([
      "business-owner ready/evidence-publisher",
      "tester ready/evidence-publisher",
    ]);
  });

  test("refuses a page response with no creator in history", () => {
    // Arrange
    const page = edited("page-version", (value) => {
      delete value["history"];
    });

    // Act
    const result = parseDcEvidence(page, fixture("comments-signed-off"));

    // Assert
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.join("\n")).toContain("history");
  });

  test.each([
    ['<p><span style="display:none">LINE</span></p>'],
    ['<p style="color:white">LINE</p>'],
    [
      '<ac:structured-macro ac:name="expand"><ac:rich-text-body><p>LINE</p></ac:rich-text-body></ac:structured-macro>',
    ],
  ])("a line inside styling or a macro that can hide it does not count (L1): %s", (storage) => {
    // Arrange
    const line = "continuum sign-off checkout v3 sha256:0123456789abcdef";
    const comments = edited("comments-signed-off", (value) => {
      field(field(first(value), "body"), "storage")["value"] = storage.replace("LINE", line);
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(result.signoffs.map((s) => s.reviewerId)).toEqual(["tester"]);
    expect(rules(result)).toEqual(["business-owner ready/evidence-no-line"]);
  });

  test("every Sign-off the factory makes carries the runtime brand", () => {
    // Act
    const result = verifySignoffs(input("comments-signed-off"));

    // Assert
    expect(result.signoffs).toHaveLength(2);
    expect(result.signoffs.every(isVerifiedSignoff)).toBe(true);
  });

  test("a line last edited by someone else is not the reviewer's", () => {
    // Arrange: a space admin edited reviewer.one's comment
    const comments = edited("comments-signed-off", (value) => {
      field(first(value), "version")["by"] = { type: "known", username: "someone.else" };
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(result.signoffs.map((s) => s.reviewerId)).toEqual(["tester"]);
    expect(rules(result)).toEqual(["business-owner ready/evidence-wrong-author"]);
  });

  test("a comment created at the same instant as the page version is stale", () => {
    // Arrange: 16:00 at +07:00 is the page version's 09:00Z
    const comments = edited("comments-signed-off", (value) => {
      field(first(value), "history")["createdDate"] = "2026-03-10T16:00:00.000+07:00";
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(rules(result)).toEqual(["business-owner ready/evidence-stale"]);
  });

  test("an inline comment or a reply holding the line is not a footer Sign-off", () => {
    // Arrange
    const comments = edited("comments-signed-off", (value) => {
      const [one, two] = results(value);
      field(one ?? {}, "extensions")["location"] = "inline";
      (two ?? {})["container"] = { id: "800001", type: "comment", status: "current" };
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(result.signoffs).toEqual([]);
    expect(rules(result)).toEqual([
      "business-owner ready/evidence-no-line",
      "tester ready/evidence-no-line",
    ]);
  });

  test("a fresh valid line wins over the same reviewer's stale one", () => {
    // Arrange
    const comments = edited("comments-signoff-stale", (value) => {
      const fresh = structuredClone(first(value));
      fresh["id"] = "800030";
      field(fresh, "history")["createdDate"] = "2026-03-12T10:00:00.000Z";
      value["results"] = [...results(value), fresh];
    });

    // Act
    const result = verifySignoffs(input(withComments(comments)));

    // Assert
    expect(result.signoffs.map((s) => s.reviewerId)).toEqual(["business-owner"]);
  });

  test("the same input gives the same result", () => {
    // Act
    const once = verifySignoffs(input("comments-mixed"));
    const twice = verifySignoffs(input("comments-mixed"));

    // Assert
    expect(twice).toEqual(once);
  });
});

describe("Contract Ready takes only the factory's output (SC3)", () => {
  const gate = { passed: true, findings: 0, reasons: [] };
  const required = REVIEWERS.map((reviewer) => reviewer.id);

  test("verified Sign-offs of both reviewers make the version Ready", () => {
    // Arrange
    const { signoffs } = verifySignoffs(input("comments-signed-off"));

    // Act
    const ready = isContractReady({
      version: VERSION,
      gate,
      signoffs,
      requiredReviewers: required,
    });

    // Assert
    expect(ready).toEqual({ ready: true, reasons: [] });
  });

  test("a BA who wrote signoffs/*.yaml and posted the lines gets no Sign-off", () => {
    // Arrange: repo records cannot enter the factory; the only Confluence lines are the BA's own
    const { signoffs } = verifySignoffs(input("comments-signoff-by-publisher"));

    // Act
    const ready = isContractReady({
      version: VERSION,
      gate,
      signoffs,
      requiredReviewers: required,
    });

    // Assert
    expect(signoffs).toEqual([]);
    expect(ready.ready).toBe(false);
  });
});
