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

  test("rejects an unknown key such as requiredReviewers", () => {
    const result = Config.safeParse({ schemaVersion: 1, language: "vi", requiredReviewers: [] });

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
