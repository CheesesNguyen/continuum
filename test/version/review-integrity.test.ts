import { describe, expect, test } from "vitest";
import type { CommentLedger, LedgerComment } from "../../src/schemas/comment-ledger.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { ReviewState } from "../../src/schemas/review-state.ts";
import type { ReviewInput, VersionSource } from "../../src/version/integrity.ts";
import { checkReview } from "../../src/version/integrity.ts";
import { buildVersion } from "../../src/version/publish.ts";

const DIR = ".continuum/features/alpha";
const STATE_FILE = `${DIR}/state/review.yaml`;
const LEDGER_FILE = `${DIR}/review/comments.yaml`;
const DEC_ID = "DEC-20261129-aaaa";
const NOW = new Date("2026-11-29T15:00:00Z");
const OTHER_HASH = `sha256:${"0".repeat(64)}`;

const question = (id: string): Contract["openQuestions"][number] => ({
  id,
  question: "Which limit?",
  kind: "question",
  raisedBy: "BA",
});

const contract: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [],
  messages: [],
  supportingMaterial: [],
  openQuestions: [question("OQ-001")],
};

const decision: Decision = {
  schemaVersion: 1,
  id: DEC_ID,
  feature: "alpha",
  what: "Use email",
  raisedBy: "BA",
  decidedBy: "PO",
  why: "Simple",
  createdAt: "2026-11-29T10:00:00Z",
  provenance: "stated",
};

function source<T>(file: string, value: T): VersionSource<T> {
  return { file, value, locate: (path) => ({ line: path.length + 1, column: 2 }) };
}

function v1(): ContractVersion {
  // v1 holds OQ-009, which the draft no longer has: a ledger may still resolve to it.
  const published = { ...contract, openQuestions: [question("OQ-009")] };
  const built = buildVersion({
    contract: published,
    decisions: [],
    history: [],
    readiness: { passed: true, findings: 0 },
    now: NOW,
  });
  if ("refused" in built) throw new Error("expected a version");
  return built;
}

function firstPublication(state: ReviewState) {
  const [publication] = state.publications;
  if (publication === undefined) throw new Error("expected a publication");
  return publication;
}

function reviewState(version: ContractVersion, overrides: Partial<ReviewState> = {}): ReviewState {
  return {
    schemaVersion: 1,
    feature: "alpha",
    pageId: "700001",
    publishedBy: "ba.example",
    publications: [
      {
        contractVersion: version.version,
        contentHash: version.contentHash,
        pageVersion: 1,
        recordedAt: "2026-11-29T15:05:00Z",
      },
    ],
    ...overrides,
  };
}

const comment = (ref: string, overrides: Partial<LedgerComment> = {}): LedgerComment => ({
  ref,
  confluenceId: "800010",
  kind: "footer",
  author: "Reviewer One",
  onVersion: "v1",
  anchor: null,
  text: "A question",
  resolution: null,
  ...overrides,
});

const ledger = (...comments: LedgerComment[]): CommentLedger => ({
  schemaVersion: 1,
  feature: "alpha",
  comments,
});

function input(overrides: Partial<ReviewInput> = {}): ReviewInput {
  const version = v1();
  return {
    id: "alpha",
    contract: source(`${DIR}/contract.yaml`, contract),
    versions: [source(`${DIR}/versions/v1.yaml`, version)],
    decisions: [source(`${DIR}/decisions/${DEC_ID}.yaml`, decision)],
    reviewState: source(STATE_FILE, reviewState(version)),
    commentLedger: source(LEDGER_FILE, ledger(comment("C1"))),
    failed: new Set<string>(),
    ...overrides,
  };
}

const summary = (findings: ReturnType<typeof checkReview>) =>
  findings.map((f) => [f.rule, f.kind, f.file, f.line, f.itemId]);

describe("checkReview — review state", () => {
  test("finds nothing in a consistent review state and ledger", () => {
    expect(checkReview(input())).toEqual([]);
  });

  test("finds nothing when the feature has no review files", () => {
    expect(checkReview(input({ reviewState: undefined, commentLedger: undefined }))).toEqual([]);
  });

  test("review/unknown-version: a publication names a version with no versions/ file", () => {
    // Arrange
    const state = reviewState(v1());
    const v2 = { ...firstPublication(state), contractVersion: "v2", pageVersion: 2 };
    const withV2 = { ...state, publications: [...state.publications, v2] };

    // Act
    const findings = checkReview(input({ reviewState: source(STATE_FILE, withV2) }));

    // Assert
    expect(findings).toEqual([
      {
        rule: "review/unknown-version",
        kind: "invalid",
        file: STATE_FILE,
        line: 4,
        column: 2,
        message: "the review state records v2 on page version 2, but there is no versions/v2.yaml",
      },
    ]);
  });

  test.each([
    ["equal", 1],
    ["lower", 0],
  ])(
    "review/page-version-order: a later publication on an %s page version (W2 M1)",
    (_name, offset) => {
      // Arrange
      const state = reviewState(v1());
      const first = firstPublication(state);
      const again = { ...first, pageVersion: first.pageVersion - 1 + offset };
      const reordered = {
        ...state,
        publications: [{ ...first, pageVersion: first.pageVersion + 1 }, again],
      };

      // Act
      const findings = checkReview(input({ reviewState: source(STATE_FILE, reordered) }));

      // Assert
      expect(findings.map((f) => f.rule)).toEqual(["review/page-version-order"]);
      expect(findings[0]?.message).toContain("not above");
    },
  );

  test("review/page-version-order: strictly rising page versions pass", () => {
    // Arrange
    const state = reviewState(v1());
    const first = firstPublication(state);
    const rising = {
      ...state,
      publications: [first, { ...first, pageVersion: first.pageVersion + 1 }],
    };

    // Act
    const findings = checkReview(input({ reviewState: source(STATE_FILE, rising) }));

    // Assert
    expect(findings).toEqual([]);
  });

  test("review/hash-mismatch: a publication's hash is not the hash of the version it names", () => {
    const state = reviewState(v1());
    const forged = {
      ...state,
      publications: [{ ...firstPublication(state), contentHash: OTHER_HASH }],
    };

    const findings = checkReview(input({ reviewState: source(STATE_FILE, forged) }));

    expect(summary(findings)).toEqual([
      ["review/hash-mismatch", "invalid", STATE_FILE, 4, undefined],
    ]);
  });

  test("a missing version is not reported while a version file failed to load", () => {
    const state = reviewState(v1());
    const v2 = { ...firstPublication(state), contractVersion: "v2" };

    const findings = checkReview(
      input({
        reviewState: source(STATE_FILE, { ...state, publications: [v2] }),
        failed: new Set(["versions"]),
      }),
    );

    expect(findings).toEqual([]);
  });

  test("integrity/wrong-feature: review files stored under another feature", () => {
    const version = v1();

    const findings = checkReview(
      input({
        reviewState: source(STATE_FILE, reviewState(version, { feature: "beta" })),
        commentLedger: source(LEDGER_FILE, { ...ledger(), feature: "beta" }),
      }),
    );

    expect(summary(findings)).toEqual([
      ["integrity/wrong-feature", "invalid", STATE_FILE, 2, undefined],
      ["integrity/wrong-feature", "invalid", LEDGER_FILE, 2, undefined],
    ]);
  });
});

describe("checkReview — comment ledger", () => {
  const withComments = (...comments: LedgerComment[]) =>
    input({ commentLedger: source(LEDGER_FILE, ledger(...comments)) });

  test("review/duplicate-ref: a ref is used twice", () => {
    const findings = checkReview(
      withComments(
        comment("C1", { confluenceId: "800011" }),
        comment("C2", { confluenceId: "800012" }),
        comment("C1", { confluenceId: "800013" }),
      ),
    );

    expect(findings).toEqual([
      {
        rule: "review/duplicate-ref",
        kind: "invalid",
        file: LEDGER_FILE,
        line: 4,
        column: 2,
        itemId: "C1",
        message: 'duplicate comment ref "C1"; refs are stable and never reused',
      },
    ]);
  });

  test("review/duplicate-comment: the same Confluence comment is in the ledger twice", () => {
    const findings = checkReview(withComments(comment("C1"), comment("C2")));

    expect(findings.map((f) => [f.rule, f.line, f.itemId, f.message])).toEqual([
      [
        "review/duplicate-comment",
        4,
        "C2",
        'C2 is Confluence comment "800010", which is already in the ledger as C1',
      ],
    ]);
  });

  test("direct-edit suggestions have no Confluence ID, so several are not duplicates", () => {
    const edit = { kind: "direct-edit" as const, confluenceId: null };

    expect(checkReview(withComments(comment("C1", edit), comment("C2", edit)))).toEqual([]);
  });

  test("a resolution may name an existing Decision, a current Open Question or one only in a published version", () => {
    const findings = checkReview(
      withComments(
        comment("C1", { confluenceId: "800011", resolution: DEC_ID }),
        comment("C2", { confluenceId: "800012", resolution: "OQ-001" }),
        comment("C3", { confluenceId: "800013", resolution: "OQ-009" }),
      ),
    );

    expect(findings).toEqual([]);
  });

  test("review/dangling-reference: a resolution names no Decision or Open Question", () => {
    // Act
    const findings = checkReview(
      withComments(
        comment("C1", { confluenceId: "800011", resolution: "DEC-20261129-bbbb" }),
        comment("C2", { confluenceId: "800012", resolution: "OQ-404" }),
      ),
    );

    // Assert
    expect(findings.map((f) => [f.rule, f.itemId, f.message])).toEqual([
      [
        "review/dangling-reference",
        "C1",
        'C1 is resolved by "DEC-20261129-bbbb", which is not a Decision of feature "alpha"',
      ],
      [
        "review/dangling-reference",
        "C2",
        'C2 is resolved by "OQ-404", which is not an Open Question of feature "alpha"',
      ],
    ]);
  });

  test("review/dangling-reference: a reply names a parent ref that is not in the ledger", () => {
    const findings = checkReview(withComments(comment("C1", { parent: "C7" })));

    expect(summary(findings)).toEqual([
      ["review/dangling-reference", "invalid", LEDGER_FILE, 4, "C1"],
    ]);
  });

  test("review/unknown-version: a comment was made on a version that does not exist", () => {
    const findings = checkReview(withComments(comment("C1", { onVersion: "v4" })));

    expect(findings.map((f) => [f.rule, f.itemId, f.message])).toEqual([
      ["review/unknown-version", "C1", "C1 was made on v4, but there is no versions/v4.yaml"],
    ]);
  });

  test("references into a source that failed to load are not checked", () => {
    const findings = checkReview({
      ...withComments(
        comment("C1", { confluenceId: "800011", resolution: "DEC-20261129-bbbb" }),
        comment("C2", { confluenceId: "800012", resolution: "OQ-404", onVersion: "v4" }),
      ),
      failed: new Set(["decisions", "versions"]),
    });

    expect(findings).toEqual([]);
  });

  test("Open Question resolutions are not checked without a contract.yaml", () => {
    const findings = checkReview({
      ...withComments(comment("C1", { resolution: "OQ-404" })),
      contract: undefined,
    });

    expect(findings).toEqual([]);
  });
});
