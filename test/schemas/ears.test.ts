import { describe, expect, test } from "vitest";
import { AcceptanceCriterion, EARS_PATTERNS, EarsPattern } from "../../src/schemas/ears.ts";

const validAc = {
  id: "REQ-001.AC-01",
  pattern: "event",
  trigger: "the user submits a known email address",
  response: "send MSG-002 to that address",
  messages: ["MSG-002"],
  provenance: "stated",
};

describe("EarsPattern", () => {
  test.each([...EARS_PATTERNS])("accepts %s", (pattern) => {
    expect(EarsPattern.safeParse(pattern).success).toBe(true);
  });

  test.each(["maybe", "Event", "", "when"])("rejects %j", (pattern) => {
    expect(EarsPattern.safeParse(pattern).success).toBe(false);
  });
});

describe("AcceptanceCriterion", () => {
  test("accepts an event AC with trigger, response and messages", () => {
    // Act
    const result = AcceptanceCriterion.safeParse(validAc);

    // Assert
    expect(result.success).toBe(true);
    expect(result.data).toEqual(validAc);
  });

  test("accepts a complex AC that uses every EARS part", () => {
    // Arrange
    const ac = {
      id: "REQ-003.AC-12",
      pattern: "complex",
      feature: "two-factor sign-in is enabled",
      state: "the account is locked",
      trigger: "the user requests a reset",
      condition: "the request comes from an unknown device",
      response: "ask for the second factor before sending the link",
      provenance: "confirmed",
    };

    // Act
    const result = AcceptanceCriterion.safeParse(ac);

    // Assert
    expect(result.success).toBe(true);
  });

  test("accepts a draft AC with only id, pattern and provenance", () => {
    // Arrange
    const draft = { id: "REQ-001.AC-02", pattern: "state", provenance: "ai-inferred" };

    // Act
    const result = AcceptanceCriterion.safeParse(draft);

    // Assert
    expect(result.success).toBe(true);
  });

  test("keeps Vietnamese text unchanged", () => {
    // Arrange
    const ac = {
      ...validAc,
      trigger: "người dùng nhập từ khóa và dừng gõ 400 ms",
      response: "hiển thị gợi ý khớp từ khóa",
    };

    // Act
    const result = AcceptanceCriterion.safeParse(ac);

    // Assert
    expect(result.data?.trigger).toBe("người dùng nhập từ khóa và dừng gõ 400 ms");
    expect(result.data?.response).toBe("hiển thị gợi ý khớp từ khóa");
  });

  test("rejects a misspelt part such as tigger and names the key", () => {
    // Arrange
    const { trigger, ...rest } = validAc;
    const ac = { ...rest, tigger: trigger };

    // Act
    const result = AcceptanceCriterion.safeParse(ac);

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["tigger"] });
  });

  test.each([
    ["trigger", "   "],
    ["response", ""],
    ["state", "​"],
  ])("rejects a blank %s", (part, value) => {
    // Act
    const result = AcceptanceCriterion.safeParse({ ...validAc, [part]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([part]);
  });

  test.each([
    ["id", "REQ-1.AC-01"],
    ["id", "REQ-001.AC-1"],
    ["id", "REQ-001"],
    ["messages", ["MSG-1"]],
    ["provenance", "guessed"],
  ])("rejects a bad %s %j", (key, value) => {
    expect(AcceptanceCriterion.safeParse({ ...validAc, [key]: value }).success).toBe(false);
  });

  test("requires id, pattern and provenance", () => {
    // Act
    const result = AcceptanceCriterion.safeParse({});

    // Assert
    const paths = result.error?.issues.map((issue) => issue.path[0]);
    expect(paths).toEqual(["id", "pattern", "provenance"]);
  });
});
