import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ROLES } from "../../src/schemas/common.ts";
import { GATE_OUTCOMES, GateResult, WorkflowState } from "../../src/schemas/workflow-state.ts";

const VALID_FILE = "dev.yaml";
const INVALID_FILE = "invalid-dev.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/state/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimal = {
  schemaVersion: 1,
  role: "Tester",
  feature: "password-reset",
  workflow: "tester-design",
  currentStep: "design",
  gateResults: [],
};

const gateResult = {
  gate: "plan-check",
  step: "plan",
  outcome: "passed",
  at: "2026-11-29T11:00:00Z",
  findings: 0,
};

describe("Workflow state — fixtures", () => {
  test("parses the valid synthetic Workflow state via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), WorkflowState, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.role).toBe("DEV");
    expect(result.value.contractVersion).toBe("v2");
    expect(result.value.gateResults.map((g) => [g.gate, g.outcome, g.findings])).toEqual([
      ["plan-check", "passed", 0],
      ["implementation-check", "failed", 2],
    ]);
  });

  test("rejects the invalid synthetic Workflow state with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), WorkflowState, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [4, "role"],
      [8, "hostSessionId"],
      [12, "gateResults[0].outcome"],
      [14, "gateResults[0].findings"],
    ]);
  });
});

describe("Workflow state — shape", () => {
  test("accepts the minimal state before any Gate has run", () => {
    expect(WorkflowState.safeParse(minimal).data).toEqual(minimal);
  });

  test.each([...ROLES])("accepts role %s", (role) => {
    expect(WorkflowState.safeParse({ ...minimal, role }).success).toBe(true);
  });

  test.each([
    ["schemaVersion", 2],
    ["role", "QA"],
    ["role", "dev"],
    ["feature", "Password Reset"],
    ["workflow", ""],
    ["currentStep", " "],
    ["contractVersion", "v01"],
    ["gateResults", [{ ...gateResult, outcome: "skipped" }]],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = WorkflowState.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test.each(["hostSessionId", "claudeSession", "kiroSpec"])(
    "rejects the host-specific key %s (Host Switch must lose nothing)",
    (key) => {
      // Act
      const result = WorkflowState.safeParse({ ...minimal, [key]: "x" });

      // Assert
      expect(result.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: [key] });
    },
  );
});

describe("GateResult", () => {
  test.each([...GATE_OUTCOMES])("accepts outcome %s", (outcome) => {
    expect(GateResult.safeParse({ ...gateResult, outcome }).success).toBe(true);
  });

  test("accepts an optional Contract Version", () => {
    expect(GateResult.safeParse({ ...gateResult, contractVersion: "v3" }).success).toBe(true);
  });

  test.each([
    ["gate", ""],
    ["step", " "],
    ["contractVersion", "3"],
    ["outcome", "skipped"],
    ["at", "2026-11-29"],
    ["findings", -1],
    ["findings", 1.5],
    ["findings", "2"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = GateResult.safeParse({ ...gateResult, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    expect(GateResult.safeParse({ ...gateResult, log: "x" }).success).toBe(false);
  });
});

describe("Workflow state — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(WorkflowState);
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
