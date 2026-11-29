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
