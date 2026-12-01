import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ReviewState } from "../../src/schemas/review-state.ts";

const VALID_FILE = "review-state.yaml";
const INVALID_FILE = "invalid-review-state.yaml";
const HASH = `sha256:${"0123456789abcdef".repeat(4)}`;

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/review/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const publication = {
  contractVersion: "v1",
  contentHash: HASH,
  pageVersion: 1,
  recordedAt: "2026-11-29T15:05:00Z",
};

const minimal = {
  schemaVersion: 1,
  feature: "password-reset",
  pageId: "700001",
  publishedBy: "ba.example",
  publications: [publication],
};

describe("review state — fixtures", () => {
  test("parses the valid synthetic review state via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), ReviewState, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.pageId).toBe("700001");
    expect(result.value.publications.map((p) => [p.contractVersion, p.pageVersion])).toEqual([
      ["v1", 1],
      ["v2", 3],
    ]);
    expect(result.value.jiraIssue).toBe("PAY-101");
  });

  test("rejects the invalid synthetic review state with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), ReviewState, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [4, "publishedBy"],
      [6, "pageId"],
      [8, "publications[0].contractVersion"],
      [10, "publications[0].pageVersion"],
      [12, "jiraIssue"],
      [13, "hostSessionId"],
    ]);
  });
});

describe("review state — shape", () => {
  test("accepts the minimal state, with no Jira issue yet", () => {
    expect(ReviewState.safeParse(minimal).data).toEqual(minimal);
  });

  test.each([
    ["schemaVersion", 2],
    ["feature", "Password Reset"],
    ["pageId", 700001],
    ["pageId", "0700001"],
    ["pageId", "page-1"],
    ["publishedBy", " "],
    ["publications", []],
    ["jiraIssue", "pay-101"],
    ["jiraIssue", "PAY-0"],
    ["jiraIssue", "PAY101"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = ReviewState.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test.each([
    ["contractVersion", "v0"],
    ["contentHash", HASH.toUpperCase()],
    ["pageVersion", 0],
    ["pageVersion", 1.5],
    ["recordedAt", "2026-11-29T15:05:00"],
  ])("rejects a publication with %s = %j", (key, value) => {
    // Act
    const result = ReviewState.safeParse({
      ...minimal,
      publications: [{ ...publication, [key]: value }],
    });

    // Assert
    expect(result.error?.issues[0]?.path).toEqual(["publications", 0, key]);
  });

  test("rejects an unknown key in the state and in a publication", () => {
    const top = ReviewState.safeParse({ ...minimal, approved: true });
    const inner = ReviewState.safeParse({
      ...minimal,
      publications: [{ ...publication, signedOff: true }],
    });

    expect(top.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["approved"] });
    expect(inner.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["signedOff"],
    });
  });
});

describe("review state — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(ReviewState);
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
