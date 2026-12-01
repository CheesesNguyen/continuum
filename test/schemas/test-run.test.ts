import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  MAX_RESULT_NOTE_LENGTH,
  MAX_TEST_RESULTS,
  TEST_HOWS,
  TEST_OUTCOMES,
  TestRun,
  TestRunResult,
  TestTarget,
} from "../../src/schemas/test-run.ts";

const VALID_FILE = "RUN-20261129-e5f6.yaml";
const INVALID_FILE = "invalid-RUN-20261129-0bad.yaml";
const COMMIT = "3f2a9c1b7d4e6f8a0b2c4d6e8f0a1b3c5d7e9f02";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/test-runs/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const result = { case: "TC-001", outcome: "passed", how: "automated" };
const minimal = {
  schemaVersion: 1,
  id: "RUN-20261129-e5f6",
  feature: "password-reset",
  contractVersion: "v2",
  testSpecVersion: "v2",
  target: { branch: "dev/password-reset", commit: COMMIT },
  ranAt: "2026-11-29T14:00:00Z",
  results: [result],
};

describe("TestRun — fixtures", () => {
  test("parses the valid synthetic run via loadYaml", () => {
    // Act
    const loaded = loadYaml(fixture(VALID_FILE), TestRun, VALID_FILE);

    // Assert
    if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
    expect(loaded.value.target).toEqual({ branch: "dev/password-reset", commit: COMMIT });
    expect(loaded.value.results.map((r) => [r.case, r.outcome, r.how])).toEqual([
      ["TC-001", "passed", "automated"],
      ["TC-002", "blocked", "automated"],
      ["TC-003", "failed", "manual"],
    ]);
    expect(loaded.value.results[1]?.escalation).toBe("ESC-20261129-a1b2");
    expect(loaded.value.results[2]?.defect).toBe("DEF-20261129-c3d4");
  });

  test("rejects the invalid synthetic run with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), TestRun, INVALID_FILE));

    // Assert
    expect(new Set(errors.map((e) => e.path))).toEqual(
      new Set([
        "passRate",
        "target.branch",
        "target.commit",
        "results[0].outcome",
        "results[0].how",
        "results[0].escalation",
      ]),
    );
  });
});

describe("TestRun — shape and limits", () => {
  test("the outcomes and the ways a case ran", () => {
    expect(TEST_OUTCOMES).toEqual(["passed", "failed", "blocked", "not-run"]);
    expect(TEST_HOWS).toEqual(["automated", "manual"]);
  });

  test.each([...TEST_OUTCOMES])("accepts outcome %s", (outcome) => {
    expect(TestRunResult.safeParse({ ...result, outcome }).success).toBe(true);
  });

  test("accepts a note, a Defect and an Escalation on a result", () => {
    const full = {
      ...result,
      outcome: "failed",
      defect: "DEF-20261129-c3d4",
      escalation: "ESC-20261129-a1b2",
      note: "Seen twice.",
    };

    expect(TestRunResult.safeParse(full).data).toEqual(full);
  });

  test.each([
    ["case", "TC-1"],
    ["case", "REQ-001.AC-01"],
    ["outcome", "skipped"],
    ["how", "by-hand"],
    ["defect", "ESC-20261129-a1b2"],
    ["escalation", "DEF-20261129-c3d4"],
    ["note", " "],
    ["note", "x".repeat(MAX_RESULT_NOTE_LENGTH + 1)],
    ["passed", true],
  ])("rejects a result with %s = %j", (key, value) => {
    expect(TestRunResult.safeParse({ ...result, [key]: value }).success).toBe(false);
  });

  test.each(["dev/password-reset", "dev/a", "dev/a-1-b"])("accepts target branch %j", (branch) => {
    expect(TestTarget.safeParse({ branch, commit: COMMIT }).success).toBe(true);
  });

  test.each([
    "main",
    "tester/password-reset",
    "ba/password-reset",
    "dev/",
    "dev/Password-Reset",
    "dev/a/b",
    "dev/a--b",
    " dev/a",
    `dev/${"a".repeat(65)}`,
  ])("rejects target branch %j", (branch) => {
    expect(TestTarget.safeParse({ branch, commit: COMMIT }).success).toBe(false);
  });

  test.each(["HEAD", "3f2a9c1", COMMIT.toUpperCase(), `${COMMIT}0`, COMMIT.slice(1), ""])(
    "rejects commit %j (not 40 lowercase hex digits)",
    (commit) => {
      expect(TestTarget.safeParse({ branch: "dev/a", commit }).success).toBe(false);
    },
  );

  test("accepts no results (a Test Spec with no cases)", () => {
    expect(TestRun.safeParse({ ...minimal, results: [] }).success).toBe(true);
  });

  test(`accepts ${String(MAX_TEST_RESULTS)} results and rejects one more`, () => {
    const results = (count: number) => Array.from({ length: count }, () => result);

    expect(TestRun.safeParse({ ...minimal, results: results(MAX_TEST_RESULTS) }).success).toBe(
      true,
    );
    expect(TestRun.safeParse({ ...minimal, results: results(MAX_TEST_RESULTS + 1) }).success).toBe(
      false,
    );
  });

  test.each([
    ["id", "RUN-1"],
    ["id", "DEF-20261129-e5f6"],
    ["testSpecVersion", "2"],
    ["contractVersion", "v0"],
    ["ranAt", "2026-11-29"],
    ["feature", "Password Reset"],
    ["schemaVersion", 2],
  ])("rejects %s = %j", (key, value) => {
    expect(TestRun.safeParse({ ...minimal, [key]: value }).success).toBe(false);
  });

  test.each(["id", "feature", "contractVersion", "testSpecVersion", "target", "ranAt", "results"])(
    "requires %s",
    (key) => {
      const rest = Object.fromEntries(Object.entries(minimal).filter(([name]) => name !== key));

      expect(TestRun.safeParse(rest).success).toBe(false);
    },
  );
});

describe("TestRun — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(TestRun);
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

  test("Ajv applies the result limit too", () => {
    const tooMany = {
      ...minimal,
      results: Array.from({ length: MAX_TEST_RESULTS + 1 }, () => result),
    };

    expect(validate(tooMany)).toBe(false);
  });
});
