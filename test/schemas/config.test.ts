import { describe, expect, test } from "vitest";
import { Config } from "../../src/schemas/config.ts";

describe("Config schema", () => {
  test.each(["vi", "en"])("accepts language %s", (language) => {
    // Act
    const result = Config.safeParse({ schemaVersion: 1, language });

    // Assert
    expect(result.success).toBe(true);
  });

  test("rejects a language other than vi or en", () => {
    const result = Config.safeParse({ schemaVersion: 1, language: "fr" });

    expect(result.success).toBe(false);
  });

  test("rejects an unknown key", () => {
    const result = Config.safeParse({ schemaVersion: 1, language: "vi", approvers: [] });

    expect(result.success).toBe(false);
  });

  test("rejects an unsupported schemaVersion", () => {
    const result = Config.safeParse({ schemaVersion: 2, language: "vi" });

    expect(result.success).toBe(false);
  });

  test("requires language", () => {
    const result = Config.safeParse({ schemaVersion: 1 });

    expect(result.success).toBe(false);
  });
});

describe("Config.slots (F2)", () => {
  const withSlots = (slots: unknown) =>
    Config.safeParse({ schemaVersion: 1, language: "vi", slots });

  test("a config without slots stays valid", () => {
    expect(Config.safeParse({ schemaVersion: 1, language: "vi" }).success).toBe(true);
  });

  test("accepts the Spec Kit skill name speckit-clarify, with a hyphen", () => {
    expect(withSlots({ elicit: "speckit-clarify" }).success).toBe(true);
  });

  test("accepts all three Slots and a dotted toolkit name", () => {
    const result = withSlots({ elicit: "a.b", decompose: "x-1", "resolve-review": "y" });

    expect(result.success).toBe(true);
  });

  test("accepts an empty slots object", () => {
    expect(withSlots({}).success).toBe(true);
  });

  test.each([
    ["an uppercase name", "Speckit"],
    ["a name with a space", "spec kit"],
    ["a leading hyphen", "-clarify"],
    ["a trailing dot", "clarify."],
    ["a double hyphen", "a--b"],
    ["a slash", "a/b"],
    ["an empty name", ""],
    ["a name of 65 characters", "a".repeat(65)],
  ])("rejects %s", (_what, name) => {
    expect(withSlots({ elicit: name }).success).toBe(false);
  });

  test("accepts a name of exactly 64 characters", () => {
    expect(withSlots({ elicit: "a".repeat(64) }).success).toBe(true);
  });

  test("rejects an unknown Slot key", () => {
    expect(withSlots({ publish: "x" }).success).toBe(false);
  });

  test("rejects a non-string binding", () => {
    expect(withSlots({ elicit: 1 }).success).toBe(false);
  });
});

describe("Config Review Surface keys (Phase 4)", () => {
  const BA = { id: "business-owner", name: "Lan Tran", confluenceUser: "lan.tran" };
  const TESTER = { id: "qa-lead", name: "Minh Le", role: "Tester", confluenceUser: "minh.le" };
  const REVIEW = { edition: "dc", spaceKey: "CONT" };
  const parse = (extra: Record<string, unknown>) =>
    Config.safeParse({ schemaVersion: 1, language: "vi", ...extra });
  const messages = (result: ReturnType<typeof parse>) =>
    result.success ? [] : result.error.issues.map((issue) => issue.message);

  test("the old config still parses", () => {
    expect(parse({ slots: { elicit: "speckit-clarify" } }).success).toBe(true);
  });

  test("accepts review, reviewers with a Tester, tieBreaker and jira", () => {
    const result = parse({
      review: { ...REVIEW, parentPageId: "12345" },
      requiredReviewers: [BA, TESTER],
      tieBreaker: "business-owner",
      jira: { readyTransition: "Ready for Dev" },
    });

    expect(result.success).toBe(true);
  });

  test("accepts reviewers without review set, and no Tester", () => {
    expect(parse({ requiredReviewers: [BA] }).success).toBe(true);
  });

  test("the Tester is mandatory when review is set", () => {
    const result = parse({ review: REVIEW, requiredReviewers: [BA] });

    expect(messages(result).join("\n")).toContain("config/tester-reviewer-missing");
  });

  test("review with no reviewers at all has no Tester", () => {
    const result = parse({ review: REVIEW });

    expect(messages(result).join("\n")).toContain("config/tester-reviewer-missing");
  });

  test("duplicate reviewer IDs fail", () => {
    const result = parse({ requiredReviewers: [BA, { ...TESTER, id: BA.id }] });

    expect(result.success).toBe(false);
  });

  test("tieBreaker must name a reviewer", () => {
    const result = parse({ requiredReviewers: [BA], tieBreaker: "nobody" });

    expect(result.success).toBe(false);
  });

  test("tieBreaker with no reviewers fails", () => {
    expect(parse({ tieBreaker: "business-owner" }).success).toBe(false);
  });

  test("edition cloud is refused for now", () => {
    const result = parse({
      review: { ...REVIEW, edition: "cloud" },
      requiredReviewers: [TESTER],
    });

    expect(result.success).toBe(false);
  });

  test("more than 20 reviewers fail", () => {
    const many = Array.from({ length: 21 }, (_, index) => ({
      ...BA,
      id: `reviewer-${String(index)}`,
    }));

    expect(parse({ requiredReviewers: many }).success).toBe(false);
  });

  test("a reviewer role must be a Role", () => {
    expect(parse({ requiredReviewers: [{ ...BA, role: "Boss" }] }).success).toBe(false);
  });

  test("a reviewer with an unknown key fails", () => {
    expect(parse({ requiredReviewers: [{ ...BA, token: "x" }] }).success).toBe(false);
  });

  test("jira.readyTransition must not be blank", () => {
    expect(parse({ jira: { readyTransition: "  " } }).success).toBe(false);
  });

  test("two reviewers sharing one confluenceUser fail, ignoring case", () => {
    const result = parse({ requiredReviewers: [BA, { ...TESTER, confluenceUser: "LAN.Tran" }] });

    expect(messages(result).join("\n")).toContain("config/duplicate-confluence-user");
  });

  test.each([" lan.tran", "lan.tran ", "lan tran"])("confluenceUser %j is refused", (user) => {
    expect(parse({ requiredReviewers: [{ ...BA, confluenceUser: user }] }).success).toBe(false);
  });
});
