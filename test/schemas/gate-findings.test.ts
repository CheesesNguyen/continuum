import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  FINDING_KINDS,
  FINDING_SEVERITIES,
  GateFinding,
  GateFindings,
  MAX_FINDING_EVIDENCE,
  MAX_FINDING_SUMMARY_LENGTH,
  MAX_FINDINGS,
} from "../../src/schemas/gate-findings.ts";

const VALID_FILE = "findings.yaml";
const INVALID_FILE = "invalid-findings.yaml";

function fixture(name: string): string {
  return readFileSync(
    new URL(`../fixtures/synthetic/gate-findings/${name}`, import.meta.url),
    "utf8",
  );
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const finding = {
  kind: "drift",
  severity: "serious",
  relatesTo: ["REQ-002.AC-01"],
  summary: "A used link still works.",
};
const minimal = { testsPassed: true, findings: [] };

describe("GateFindings — fixtures", () => {
  test("parses the valid synthetic input via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), GateFindings, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.testsPassed).toBe(true);
    expect(result.value.findings.map((f) => [f.kind, f.severity, f.relatesTo])).toEqual([
      ["drift", "serious", ["REQ-002.AC-01"]],
      ["technical", "minor", ["DEC-20261129-7f3a"]],
    ]);
  });

  test("rejects the invalid synthetic input with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), GateFindings, INVALID_FILE));

    // Assert
    expect(errors.map((e) => e.path)).toEqual([
      "testsPassed",
      "findings[0].kind",
      "findings[0].relatesTo",
      "findings[0].evidence[0]",
    ]);
  });
});

describe("GateFindings — shape and limits", () => {
  test.each([true, false, "not-run"])("accepts testsPassed %j", (testsPassed) => {
    expect(GateFindings.safeParse({ ...minimal, testsPassed }).success).toBe(true);
  });

  test.each(["true", "skipped", null, 1])("rejects testsPassed %j", (testsPassed) => {
    expect(GateFindings.safeParse({ ...minimal, testsPassed }).success).toBe(false);
  });

  test("requires testsPassed and findings", () => {
    expect(GateFindings.safeParse({ findings: [] }).success).toBe(false);
    expect(GateFindings.safeParse({ testsPassed: true }).success).toBe(false);
  });

  test.each([...FINDING_KINDS])("accepts kind %s", (kind) => {
    expect(GateFinding.safeParse({ ...finding, kind }).success).toBe(true);
  });

  test.each([...FINDING_SEVERITIES])("accepts severity %s", (severity) => {
    expect(GateFinding.safeParse({ ...finding, severity }).success).toBe(true);
  });

  test.each(["REQ-001", "REQ-001.AC-01", "REQ-001.FLD-01", "MSG-001", "DEC-20261129-7f3a"])(
    "accepts relatesTo %s",
    (id) => {
      expect(GateFinding.safeParse({ ...finding, relatesTo: [id] }).success).toBe(true);
    },
  );

  test.each(["OQ-001", "SUP-001", "ESC-20261129-a1b2", "TC-001", "AC-01", "feature"])(
    "rejects relatesTo %s (not a citable ID)",
    (id) => {
      expect(GateFinding.safeParse({ ...finding, relatesTo: [id] }).success).toBe(false);
    },
  );

  test.each([
    ["kind", "style"],
    ["severity", "major"],
    ["relatesTo", []],
    ["summary", " "],
    ["summary", "x".repeat(MAX_FINDING_SUMMARY_LENGTH + 1)],
    ["evidence", ["src/a.ts"]],
    ["evidence", ["src/a.ts:0"]],
    ["evidence", ["src/a\n.ts:3"]],
    ["evidence", [":3"]],
    ["fix", "x"],
  ])("rejects a finding with %s = %j", (key, value) => {
    expect(GateFinding.safeParse({ ...finding, [key]: value }).success).toBe(false);
  });

  test("accepts file:line evidence", () => {
    const result = GateFinding.safeParse({ ...finding, evidence: ["src/reset/token.ts:42"] });

    expect(result.success).toBe(true);
  });

  test(`accepts ${String(MAX_FINDING_EVIDENCE)} evidence entries and rejects one more`, () => {
    const evidence = (count: number) => Array.from({ length: count }, () => "src/a.ts:1");

    expect(
      GateFinding.safeParse({ ...finding, evidence: evidence(MAX_FINDING_EVIDENCE) }).success,
    ).toBe(true);
    expect(
      GateFinding.safeParse({ ...finding, evidence: evidence(MAX_FINDING_EVIDENCE + 1) }).success,
    ).toBe(false);
  });

  test(`accepts ${String(MAX_FINDINGS)} findings and rejects one more`, () => {
    const findings = (count: number) => Array.from({ length: count }, () => finding);

    expect(GateFindings.safeParse({ ...minimal, findings: findings(MAX_FINDINGS) }).success).toBe(
      true,
    );
    expect(
      GateFindings.safeParse({ ...minimal, findings: findings(MAX_FINDINGS + 1) }).success,
    ).toBe(false);
  });

  test("rejects an unknown top-level key", () => {
    expect(GateFindings.safeParse({ ...minimal, verdict: "pass" }).success).toBe(false);
  });
});

describe("GateFindings — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(GateFindings);
  const validate = new Ajv2020({ strict: true }).compile(jsonSchema);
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

  test("Ajv applies the limits too", () => {
    const tooMany = {
      ...minimal,
      findings: Array.from({ length: MAX_FINDINGS + 1 }, () => finding),
    };

    expect(validate(tooMany)).toBe(false);
    expect(validate({ ...minimal, findings: [{ ...finding, evidence: ["src/a.ts"] }] })).toBe(
      false,
    );
  });
});
