import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { SignoffRecord } from "../../src/schemas/signoff.ts";

const VALID_FILE = "business-owner--v2.yaml";
const INVALID_FILE = "invalid-business-owner--v2.yaml";
const HASH = `sha256:${"0123456789abcdef".repeat(4)}`;

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/signoffs/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimal = {
  schemaVersion: 1,
  feature: "password-reset",
  reviewerId: "business-owner",
  reviewer: "Business owner",
  contractVersion: "v2",
  contentHash: HASH,
  recordedAt: "2026-11-29T16:00:00Z",
  verification: "unverified",
};

describe("Sign-off record — fixtures", () => {
  test("parses the valid synthetic Sign-off record via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), SignoffRecord, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.feature).toBe("password-reset");
    expect(result.value.reviewerId).toBe("business-owner");
    expect(result.value.reviewer).toBe("Business owner");
    expect(result.value.contractVersion).toBe("v2");
    expect(result.value.verification).toBe("unverified");
  });

  test("rejects the invalid synthetic Sign-off record with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), SignoffRecord, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [4, "feature"],
      [5, "reviewerId"],
      [7, "contractVersion"],
      [8, "contentHash"],
      [10, "verification"],
      [11, "approved"],
    ]);
  });
});

describe("Sign-off record — shape", () => {
  test("accepts the minimal record", () => {
    expect(SignoffRecord.safeParse(minimal).data).toEqual(minimal);
  });

  test.each([
    ["schemaVersion", 2],
    ["feature", "Password Reset"],
    ["reviewerId", "Business owner"],
    ["reviewerId", "business_owner"],
    ["reviewer", " "],
    ["contractVersion", 2],
    ["contractVersion", "v0"],
    ["contentHash", HASH.slice("sha256:".length)],
    ["contentHash", HASH.toUpperCase()],
    ["contentHash", `${HASH}0`],
    ["contentHash", `sha1:${"0".repeat(40)}`],
    ["recordedAt", "2026-11-29T16:00:00"],
    ["verification", "verified"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = SignoffRecord.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("requires verification: a record never omits that it is unverified", () => {
    // Arrange
    const withoutVerification = Object.fromEntries(
      Object.entries(minimal).filter(([key]) => key !== "verification"),
    );

    // Act
    const result = SignoffRecord.safeParse(withoutVerification);

    // Assert
    expect(result.error?.issues[0]?.path).toEqual(["verification"]);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = SignoffRecord.safeParse({ ...minimal, approved: true });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["approved"],
    });
  });
});

describe("Sign-off record — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(SignoffRecord);
  const validate = new Ajv2020({ strict: false }).compile(jsonSchema);
  const parse = (name: string): unknown => {
    const result = loadYaml(fixture(name), z.unknown(), name);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.value;
  };

  test("exports a closed Draft 2020-12 schema", () => {
    expect(jsonSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(jsonSchema.additionalProperties).toBe(false);
  });

  test("the exported schema agrees with Zod on both fixtures", () => {
    expect(validate(parse(VALID_FILE))).toBe(true);
    expect(validate(parse(INVALID_FILE))).toBe(false);
  });
});
