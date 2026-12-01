import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  MAX_DEFECT_TEXT_LENGTH,
  ReportedDefect,
  ReportedResult,
  TestResultsInput,
} from "../../src/schemas/test-results-input.ts";
import { MAX_TEST_RESULTS } from "../../src/schemas/test-run.ts";

const VALID_FILE = "results.yaml";
const INVALID_FILE = "invalid-results.yaml";
const COMMIT = "3f2a9c1b7d4e6f8a0b2c4d6e8f0a1b3c5d7e9f02";

function fixture(name: string): string {
  return readFileSync(
    new URL(`../fixtures/synthetic/test-results/${name}`, import.meta.url),
    "utf8",
  );
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const defect = {
  classification: "code-fault",
  summary: "An expired link is accepted.",
  observed: "It opened.",
  expected: "It is rejected.",
};
const passed = { case: "TC-001", outcome: "passed", how: "automated" };
const minimal = { target: { branch: "dev/password-reset", commit: COMMIT }, results: [passed] };

describe("TestResultsInput — fixtures", () => {
  test("parses the valid synthetic input via loadYaml", () => {
    // Act
    const loaded = loadYaml(fixture(VALID_FILE), TestResultsInput, VALID_FILE);

    // Assert
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    expect(loaded.value.results.map((r) => [r.case, r.outcome])).toEqual([
      ["TC-001", "passed"],
      ["TC-002", "blocked"],
      ["TC-003", "failed"],
    ]);
    expect(loaded.value.results[2]?.defect?.classification).toBe("code-fault");
  });

  test("rejects the invalid synthetic input with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), TestResultsInput, INVALID_FILE));

    // Assert
    expect(new Set(errors.map((e) => e.path))).toEqual(
      new Set([
        "runner",
        "target.commit",
        "results[0].outcome",
        "results[1].defect.classification",
        "results[1].defect.expected",
      ]),
    );
  });
});

describe("TestResultsInput — shape and limits", () => {
  test.each(["code-fault", "requirement-gap", "wrong-test"])(
    "accepts a reported Defect classified %s",
    (classification) => {
      expect(ReportedDefect.safeParse({ ...defect, classification }).success).toBe(true);
    },
  );

  test.each([
    ["classification", "bug"],
    ["summary", " "],
    ["observed", "x".repeat(MAX_DEFECT_TEXT_LENGTH + 1)],
    ["acId", "REQ-001.AC-01"],
    ["status", "open"],
  ])("rejects a reported Defect with %s = %j", (key, value) => {
    expect(ReportedDefect.safeParse({ ...defect, [key]: value }).success).toBe(false);
  });

  test("a failed result carries a reported Defect, not a Defect ID", () => {
    const failed = { ...passed, outcome: "failed", defect };

    expect(ReportedResult.safeParse(failed).success).toBe(true);
    expect(ReportedResult.safeParse({ ...failed, defect: "DEF-20261129-c3d4" }).success).toBe(
      false,
    );
  });

  test("pairing outcomes with a Defect or an Escalation is not the schema's job", () => {
    // `failed` without `defect`, or `passed` with one, is a results/* rule of `tester results`.
    expect(ReportedResult.safeParse({ ...passed, outcome: "failed" }).success).toBe(true);
    expect(ReportedResult.safeParse({ ...passed, defect }).success).toBe(true);
  });

  test("accepts a blocked result naming an Escalation, and a note", () => {
    const blocked = {
      ...passed,
      outcome: "blocked",
      escalation: "ESC-20261129-a1b2",
      note: "No entry point.",
    };

    expect(ReportedResult.safeParse(blocked).data).toEqual(blocked);
  });

  test.each([
    ["case", "TC-01"],
    ["outcome", "flaky"],
    ["how", "ai"],
    ["escalation", "ESC-1"],
    ["ranBy", "x"],
  ])("rejects a result with %s = %j", (key, value) => {
    expect(ReportedResult.safeParse({ ...passed, [key]: value }).success).toBe(false);
  });

  test("rejects a target that is not a DEV branch", () => {
    const input = { ...minimal, target: { branch: "tester/password-reset", commit: COMMIT } };

    expect(TestResultsInput.safeParse(input).success).toBe(false);
  });

  test(`accepts ${String(MAX_TEST_RESULTS)} results and rejects one more`, () => {
    const results = (count: number) => Array.from({ length: count }, () => passed);

    expect(
      TestResultsInput.safeParse({ ...minimal, results: results(MAX_TEST_RESULTS) }).success,
    ).toBe(true);
    expect(
      TestResultsInput.safeParse({ ...minimal, results: results(MAX_TEST_RESULTS + 1) }).success,
    ).toBe(false);
  });

  test.each(["target", "results"])("requires %s", (key) => {
    const rest = Object.fromEntries(Object.entries(minimal).filter(([name]) => name !== key));

    expect(TestResultsInput.safeParse(rest).success).toBe(false);
  });

  test("rejects stored-only keys: the CLI sets id, feature and ranAt", () => {
    expect(TestResultsInput.safeParse({ ...minimal, id: "RUN-20261129-e5f6" }).success).toBe(false);
    expect(TestResultsInput.safeParse({ ...minimal, ranAt: "2026-11-29T14:00:00Z" }).success).toBe(
      false,
    );
  });
});

describe("TestResultsInput — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(TestResultsInput);
  const validate = new Ajv2020({ strict: true }).compile(jsonSchema);
  const parse = (name: string): unknown => {
    const loaded = loadYaml(fixture(name), z.unknown(), name);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    return loaded.value;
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
