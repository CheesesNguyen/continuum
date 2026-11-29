import { describe, expect, test } from "vitest";
import { plural } from "../../src/render/plural.ts";

describe("plural", () => {
  test.each([
    [0, "finding", "0 findings"],
    [1, "finding", "1 finding"],
    [2, "finding", "2 findings"],
    [1, "Open Question", "1 Open Question"],
    [3, "Escalation", "3 Escalations"],
  ])("plural(%i, %j) is %j", (count, word, expected) => {
    // Act
    const text = plural(count, word);

    // Assert
    expect(text).toBe(expected);
  });
});
