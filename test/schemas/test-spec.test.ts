import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { TEST_CASE_KINDS, TestCase, TestSpec } from "../../src/schemas/test-spec.ts";

const VALID_FILE = "test-spec.yaml";
const INVALID_FILE = "invalid-test-spec.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/test-specs/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimalCase = {
  id: "TC-001",
  acs: ["REQ-001.AC-01"],
  kind: "happy",
  title: "A known email receives the reset email",
  steps: ["Submit a known email"],
  expected: ["The email arrives"],
  provenance: "stated",
};

describe("Test Spec — fixtures", () => {
  test("parses the valid synthetic Test Spec via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), TestSpec, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.contractVersion).toBe("v2");
    expect(result.value.cases.map((c) => [c.id, c.kind])).toEqual([
      ["TC-001", "happy"],
      ["TC-002", "error"],
      ["TC-003", "boundary"],
    ]);
    expect(result.value.cases[1]?.preconditions).toBeUndefined();
    expect(result.value.cases[2]?.automated).toBe(false);
  });

  test("rejects the invalid synthetic Test Spec with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), TestSpec, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [7, "cases[0].expected"],
      [7, "cases[0].id"],
      [8, "cases[0].acs"],
      [9, "cases[0].kind"],
      [11, "cases[0].steps"],
      [13, "cases[0].tags"],
    ]);
  });
});

describe("Test Spec — shape", () => {
  const spec = { schemaVersion: 1, feature: "password-reset", contractVersion: "v1" };

  test("accepts a Test Spec with no cases yet", () => {
    expect(TestSpec.safeParse({ ...spec, cases: [] }).success).toBe(true);
  });

  test.each([
    ["schemaVersion", 0],
    ["feature", ""],
    ["contractVersion", "V1"],
    ["cases", [{ ...minimalCase, id: "TC-1" }]],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = TestSpec.safeParse({ ...spec, cases: [minimalCase], [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = TestSpec.safeParse({ ...spec, cases: [], suite: "smoke" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["suite"] });
  });
});

describe("TestCase", () => {
  test("accepts the minimal case without optional parts", () => {
    expect(TestCase.safeParse(minimalCase).data).toEqual(minimalCase);
  });

  test.each([...TEST_CASE_KINDS])("accepts kind %s", (kind) => {
    expect(TestCase.safeParse({ ...minimalCase, kind }).success).toBe(true);
  });

  test.each([
    ["id", "TC-01"],
    ["acs", []],
    ["acs", ["REQ-001"]],
    ["acs", ["MSG-001"]],
    ["kind", "negative"],
    ["title", " "],
    ["preconditions", [""]],
    ["steps", []],
    ["steps", [" "]],
    ["expected", []],
    ["automated", "yes"],
    ["provenance", "guessed"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = TestCase.safeParse({ ...minimalCase, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    expect(TestCase.safeParse({ ...minimalCase, priority: "P1" }).success).toBe(false);
  });
});

describe("Test Spec — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(TestSpec);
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
