import { describe, expect, test } from "vitest";
import { FIELD_TYPES, Field, FieldLimits, FieldType, NONE } from "../../src/schemas/field.ts";

const validField = {
  id: "REQ-001.FLD-01",
  name: "Email",
  type: "email",
  mandatory: true,
  limits: { maxLength: 255 },
  format: "local-part@domain",
  default: "none",
  provenance: "stated",
};

describe("FieldType", () => {
  test.each([...FIELD_TYPES])("accepts %s", (type) => {
    expect(FieldType.safeParse(type).success).toBe(true);
  });

  test.each(["string", "Textbox", "", "dropdown"])("rejects %j", (type) => {
    expect(FieldType.safeParse(type).success).toBe(false);
  });
});

describe("FieldLimits", () => {
  test("accepts every limit together", () => {
    // Arrange
    const limits = {
      minLength: 1,
      maxLength: 100,
      min: -5,
      max: 2.5,
      maxItems: 3,
      maxSizeMb: 0.5,
      allowed: ["Draft", "Đã xác nhận"],
    };

    // Act
    const result = FieldLimits.safeParse(limits);

    // Assert
    expect(result.data).toEqual(limits);
  });

  test("accepts an empty object", () => {
    expect(FieldLimits.safeParse({}).success).toBe(true);
  });

  test.each([
    ["maxLength", -1],
    ["maxLength", 1.5],
    ["minLength", "10"],
    ["maxItems", -2],
    ["maxSizeMb", 0],
    ["allowed", []],
    ["allowed", [""]],
  ])("rejects %s = %j", (key, value) => {
    expect(FieldLimits.safeParse({ [key]: value }).success).toBe(false);
  });

  test("rejects an unknown limit such as maxLenght", () => {
    // Act
    const result = FieldLimits.safeParse({ maxLenght: 10 });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["maxLenght"],
    });
  });
});

describe("Field", () => {
  test("accepts a fully described Field", () => {
    expect(Field.safeParse(validField).data).toEqual(validField);
  });

  test("accepts the literal none for limits, format and default", () => {
    // Arrange
    const field = { ...validField, limits: NONE, format: NONE, default: NONE };

    // Act
    const result = Field.safeParse(field);

    // Assert
    expect(result.data).toMatchObject({ limits: "none", format: "none", default: "none" });
  });

  test.each([["Việt Nam"], [0], [false], [12.5]])("accepts default %j", (value) => {
    expect(Field.safeParse({ ...validField, default: value }).success).toBe(true);
  });

  test("accepts a draft Field with no mandatory, limits, format or default", () => {
    // Arrange
    const draft = {
      id: "REQ-002.FLD-10",
      name: "Số điện thoại",
      type: "phone",
      provenance: "ai-inferred",
    };

    // Act
    const result = Field.safeParse(draft);

    // Assert
    expect(result.data).toEqual(draft);
  });

  test.each([
    ["limits", "unlimited"],
    ["limits", 255],
    ["format", ""],
    ["default", ""],
    ["default", null],
    ["mandatory", "yes"],
    ["type", "string"],
    ["name", "  "],
    ["id", "REQ-001.FIELD-01"],
  ])("rejects %s = %j", (key, value) => {
    expect(Field.safeParse({ ...validField, [key]: value }).success).toBe(false);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = Field.safeParse({ ...validField, placeholder: "Enter email" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["placeholder"],
    });
  });
});
