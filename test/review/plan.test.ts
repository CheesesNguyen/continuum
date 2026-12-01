import { describe, expect, test } from "vitest";
import type { ReviewPublishInput } from "../../src/review/plan.ts";
import {
  buildPageVersionPlan,
  buildReviewPublishPlan,
  reviewPlanText,
} from "../../src/review/plan.ts";
import { ReviewPlan, ReviewResultInput } from "../../src/schemas/review-plan.ts";

// The review plan (P4-11, REV-01): abstract Review Surface ops the BA Workflow Skill carries out
// through mcp-atlassian. Pure and deterministic; goldens are inline.

const HASH = "sha256:5e0f3a1c9b7d2e4f6a8c0b1d3e5f7a9c2b4d6e8f0a1c3e5b7d9f2a4c6e8b0d1f";
const BODY = "/repo/.continuum/.work/review/page-body.xhtml";

const FIRST: ReviewPublishInput = {
  feature: "password-reset",
  version: "v1",
  contentHash: HASH,
  review: { spaceKey: "PAY", parentPageId: "700000" },
  publisher: "ba.example",
  pageId: undefined,
  bodyFile: BODY,
};

const LATER: ReviewPublishInput = { ...FIRST, version: "v2", pageId: "700001" };

describe("buildReviewPublishPlan", () => {
  test("the first publish creates the page with no version comment, restricts it and labels it", () => {
    // Act
    const plan = buildReviewPublishPlan(FIRST);

    // Assert
    expect(plan).toEqual({
      schemaVersion: 1,
      kind: "review-publish",
      feature: "password-reset",
      version: "v1",
      contentHash: HASH,
      bodyFile: { path: BODY, written: true },
      steps: [
        {
          id: "upsert",
          op: "page.upsert",
          args: {
            mode: "create",
            spaceKey: "PAY",
            title: "continuum:password-reset",
            parentId: "700000",
            contentFormat: "storage",
            contentFile: BODY,
          },
        },
        {
          id: "restrict",
          op: "page.restrict",
          args: {
            pageId: { fromStep: "upsert" },
            editUsers: ["ba.example"],
            editGroups: [],
            read: "keep",
          },
          ifFails: "continue",
        },
        {
          id: "label",
          op: "page.label",
          args: { pageId: { fromStep: "upsert" }, name: "continuum" },
          ifFails: "continue",
        },
      ],
    });
  });

  test("a later publish updates the bound page with a version comment and restricts it again", () => {
    // Act
    const plan = buildReviewPublishPlan(LATER);

    // Assert
    expect(plan).toEqual({
      schemaVersion: 1,
      kind: "review-publish",
      feature: "password-reset",
      version: "v2",
      contentHash: HASH,
      bodyFile: { path: BODY, written: true },
      steps: [
        {
          id: "upsert",
          op: "page.upsert",
          args: {
            mode: "update",
            pageId: "700001",
            title: "continuum:password-reset",
            contentFormat: "storage",
            contentFile: BODY,
            versionComment: "continuum/password-reset/v2",
          },
        },
        {
          id: "restrict",
          op: "page.restrict",
          args: { pageId: "700001", editUsers: ["ba.example"], editGroups: [], read: "keep" },
          ifFails: "continue",
        },
      ],
    });
  });

  test("a create step never carries a version comment (W0-4)", () => {
    // Act
    const plan = buildReviewPublishPlan(FIRST);

    // Assert
    if ("unsafe" in plan) throw new Error("expected a plan");
    expect(plan.steps[0]?.args).not.toHaveProperty("versionComment");
  });

  test("no parent page: the create step has no parentId", () => {
    // Act
    const plan = buildReviewPublishPlan({ ...FIRST, review: { spaceKey: "PAY" } });

    // Assert
    if ("unsafe" in plan) throw new Error("expected a plan");
    expect(plan.steps[0]?.args).not.toHaveProperty("parentId");
  });

  test("the restrict step never sends view lists: it keeps what it reads first (W0-2)", () => {
    // Act
    const plans = [buildReviewPublishPlan(FIRST), buildReviewPublishPlan(LATER)];

    // Assert
    for (const plan of plans) {
      if ("unsafe" in plan) throw new Error("expected a plan");
      const restrict = plan.steps.find((step) => step.op === "page.restrict");
      expect(restrict?.args).toMatchObject({ read: "keep" });
      expect(restrict?.args).not.toHaveProperty("readUsers");
      expect(restrict?.args).not.toHaveProperty("readGroups");
    }
  });

  test("the schema refuses a restrict step that sends a view list", () => {
    // Arrange
    const plan = buildReviewPublishPlan(LATER);
    if ("unsafe" in plan) throw new Error("expected a plan");
    const steps = plan.steps.map((step) =>
      step.op === "page.restrict" ? { ...step, args: { ...step.args, readUsers: [] } } : step,
    );

    // Act
    const parsed = ReviewPlan.safeParse({ ...plan, steps });

    // Assert
    expect(parsed.success).toBe(false);
  });

  test("every emitted plan parses under the ReviewPlan schema", () => {
    // Act
    const plans = [buildReviewPublishPlan(FIRST), buildReviewPublishPlan(LATER)];

    // Assert
    for (const plan of plans) expect(ReviewPlan.safeParse(plan).success).toBe(true);
  });

  test.each([
    ["a space key with a space", { review: { spaceKey: "PAY TEAM" } }, "PAY TEAM"],
    ["a publisher with a quote", { publisher: "ba'x" }, "ba'x"],
    [
      "a body path with a space",
      { bodyFile: "/my repo/page-body.xhtml" },
      "/my repo/page-body.xhtml",
    ],
    [
      "a parent page that is not an ID",
      { review: { spaceKey: "PAY", parentPageId: "Home" } },
      "Home",
    ],
    ["a relative body path", { bodyFile: "page-body.xhtml" }, "page-body.xhtml"],
    ["an argument starting with -", { publisher: "-ba" }, "-ba"],
  ] as const)("refuses %s with the unsafe values", (_name, change, bad) => {
    // Act
    const plan = buildReviewPublishPlan({ ...FIRST, ...change });

    // Assert
    expect(plan).toEqual({ unsafe: [bad] });
  });

  test("a Windows absolute body path with forward slashes is accepted", () => {
    // Act
    const plan = buildReviewPublishPlan({ ...FIRST, bodyFile: "C:/repo/page-body.xhtml" });

    // Assert
    expect("unsafe" in plan).toBe(false);
  });

  test("the same input gives the same plan", () => {
    expect(JSON.stringify(buildReviewPublishPlan(LATER))).toBe(
      JSON.stringify(buildReviewPublishPlan(LATER)),
    );
  });
});

describe("buildPageVersionPlan", () => {
  test("reads the page version when the create result carried none (gap G1)", () => {
    // Act
    const plan = buildPageVersionPlan("password-reset", "v1", "700001");

    // Assert
    expect(plan).toEqual({
      schemaVersion: 1,
      kind: "review-version",
      feature: "password-reset",
      version: "v1",
      steps: [{ id: "version", op: "page.version", args: { pageId: "700001" } }],
    });
    expect(ReviewPlan.safeParse(plan).success).toBe(true);
  });
});

describe("reviewPlanText", () => {
  test("lists the body file, then one line per step with its arguments", () => {
    // Arrange
    const plan = buildReviewPublishPlan(FIRST);
    if ("unsafe" in plan) throw new Error("expected a plan");

    // Act
    const text = reviewPlanText(plan);

    // Assert
    expect(text).toBe(
      [
        `  written by continuum: ${BODY}`,
        `  upsert: page.upsert mode=create spaceKey=PAY title=continuum:password-reset parentId=700000 contentFormat=storage contentFile=${BODY}`,
        "  restrict: page.restrict pageId=<upsert> editUsers=ba.example editGroups= read=keep (if it fails: continue)",
        "  label: page.label pageId=<upsert> name=continuum (if it fails: continue)",
        "",
      ].join("\n"),
    );
  });

  test("a page.version plan has no body file line", () => {
    // Act
    const text = reviewPlanText(buildPageVersionPlan("password-reset", "v1", "700001"));

    // Assert
    expect(text).toBe("  version: page.version pageId=700001\n");
  });
});

describe("ReviewResultInput", () => {
  test("accepts a create result with no page version (gap G1)", () => {
    // Act
    const parsed = ReviewResultInput.safeParse({
      contractVersion: "v1",
      pageId: "700001",
      publishedBy: "ba.example",
    });

    // Assert
    expect(parsed.success).toBe(true);
  });

  test.each([
    ["an unknown key", { extra: 1 }],
    ["a page version of 0", { pageVersion: 0 }],
    ["a page ID that is not digits", { pageId: "abc" }],
    ["a publisher with a space", { publishedBy: "ba example" }],
  ])("refuses %s", (_name, change) => {
    // Act
    const parsed = ReviewResultInput.safeParse({
      contractVersion: "v1",
      pageId: "700001",
      pageVersion: 1,
      publishedBy: "ba.example",
      ...change,
    });

    // Assert
    expect(parsed.success).toBe(false);
  });
});
