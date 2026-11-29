import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { DEFECT_CLASSIFICATIONS, DEFECT_STATUSES, Defect } from "../../src/schemas/defect.ts";

const VALID_FILE = "DEF-20261129-c3d4.yaml";
const INVALID_FILE = "invalid-DEF-20261129-0bad.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/defects/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimal = {
  schemaVersion: 1,
  id: "DEF-20261129-c3d4",
  feature: "password-reset",
  contractVersion: "v2",
  acId: "REQ-002.AC-01",
  testCaseId: "TC-003",
  classification: "code-fault",
  summary: "An expired link is accepted",
  observed: "The link opened the form",
  expected: "The link is rejected",
  status: "open",
  createdAt: "2026-11-29T14:05:00Z",
};

describe("Defect — fixtures", () => {
  test("parses the valid synthetic Defect via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), Defect, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.acId).toBe("REQ-002.AC-01");
    expect(result.value.testCaseId).toBe("TC-003");
    expect(result.value.classification).toBe("code-fault");
  });

  test("rejects the invalid synthetic Defect with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), Defect, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [3, "expected"],
      [7, "acId"],
      [8, "testCaseId"],
      [9, "classification"],
      [13, "severity"],
    ]);
  });
});

describe("Defect — shape", () => {
  test("accepts the minimal Defect", () => {
    expect(Defect.safeParse(minimal).data).toEqual(minimal);
  });

  test.each([...DEFECT_CLASSIFICATIONS])("accepts classification %s", (classification) => {
    expect(Defect.safeParse({ ...minimal, classification }).success).toBe(true);
  });

  test.each([...DEFECT_STATUSES])("accepts status %s", (status) => {
    expect(Defect.safeParse({ ...minimal, status }).success).toBe(true);
  });

  test.each([
    ["schemaVersion", 2],
    ["id", "DEF-20261129-C3D4"],
    ["id", "ESC-20261129-c3d4"],
    ["feature", "password_reset"],
    ["contractVersion", "2"],
    ["acId", "REQ-002"],
    ["acId", "REQ-002.FLD-01"],
    ["testCaseId", "TC-3"],
    ["testCaseId", "TC-000"],
    ["testCaseId", "tc-003"],
    ["classification", "bug"],
    ["summary", ""],
    ["observed", " "],
    ["expected", ""],
    ["status", "reopened"],
    ["createdAt", "2026-11-29T14:05:00+07:00"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = Defect.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = Defect.safeParse({ ...minimal, severity: "high" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["severity"],
    });
  });
});

describe("Defect — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(Defect);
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
