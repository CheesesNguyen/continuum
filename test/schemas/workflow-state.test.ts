import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ROLES } from "../../src/schemas/common.ts";
import {
  DEV_STEPS,
  GATE_OUTCOMES,
  GateResult,
  MAX_GATE_CHANGED_FILES,
  TESTER_STEPS,
  WorkflowState,
} from "../../src/schemas/workflow-state.ts";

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

describe("Workflow state — DEV keys (Phase 5)", () => {
  const devState = { ...minimal, role: "DEV", workflow: "dev", currentStep: "implement" };

  test("an old state without currentPhase, phase or changedFiles still parses", () => {
    const result = loadYaml(fixture(VALID_FILE), WorkflowState, VALID_FILE);

    expect(result.ok).toBe(true);
  });

  test("the DEV Steps are plan, implement, escalated, finish", () => {
    expect(DEV_STEPS).toEqual(["plan", "implement", "escalated", "finish"]);
  });

  test("currentStep stays free text in the schema (unknown Steps are a check rule)", () => {
    expect(WorkflowState.safeParse({ ...devState, currentStep: "deploy" }).success).toBe(true);
  });

  test("accepts currentPhase", () => {
    expect(WorkflowState.safeParse({ ...devState, currentPhase: "P2" }).data?.currentPhase).toBe(
      "P2",
    );
  });

  test.each(["P0", "2", "phase-2"])("rejects currentPhase %j", (currentPhase) => {
    const result = WorkflowState.safeParse({ ...devState, currentPhase });

    expect(result.error?.issues[0]?.path).toEqual(["currentPhase"]);
  });

  test("a Gate result accepts phase and changedFiles", () => {
    const result = GateResult.safeParse({
      ...gateResult,
      gate: "phase-review",
      step: "implement",
      phase: "P1",
      changedFiles: ["src/reset/token.ts", "src/reset/token.test.ts"],
    });

    expect(result.success).toBe(true);
  });

  test.each([
    ["phase", "1"],
    ["changedFiles", ["/etc/passwd"]],
    ["changedFiles", ["../outside.ts"]],
    ["changedFiles", ["src/../../x.ts"]],
    ["changedFiles", ["src\\a.ts"]],
    ["changedFiles", ["src/a\nb.ts"]],
    ["changedFiles", [""]],
  ])("a Gate result rejects %s = %j", (key, value) => {
    const result = GateResult.safeParse({ ...gateResult, [key]: value });

    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test(`a Gate result accepts ${String(MAX_GATE_CHANGED_FILES)} changed files and rejects one more`, () => {
    const files = (count: number) =>
      Array.from({ length: count }, (_, i) => `src/f${String(i)}.ts`);

    expect(
      GateResult.safeParse({ ...gateResult, changedFiles: files(MAX_GATE_CHANGED_FILES) }).success,
    ).toBe(true);
    expect(
      GateResult.safeParse({ ...gateResult, changedFiles: files(MAX_GATE_CHANGED_FILES + 1) })
        .success,
    ).toBe(false);
  });

  test("the JSON Schema export applies the new keys", () => {
    const validate = new Ajv2020({ strict: true }).compile(z.toJSONSchema(WorkflowState));
    const result = { ...gateResult, phase: "P1", changedFiles: ["src/a.ts"] };

    expect(validate({ ...devState, currentPhase: "P1", gateResults: [result] })).toBe(true);
    expect(validate({ ...devState, currentPhase: "P0" })).toBe(false);
    expect(validate({ ...devState, gateResults: [{ ...result, changedFiles: ["../a.ts"] }] })).toBe(
      false,
    );
  });
});

describe("Workflow state — Tester (Phase 6)", () => {
  test("the Tester Steps are design, automate, verify, done", () => {
    expect(TESTER_STEPS).toEqual(["design", "automate", "verify", "done"]);
  });

  test("a Tester state parses with no new key", () => {
    const tester = {
      ...minimal,
      role: "Tester",
      workflow: "tester",
      currentStep: "design",
      contractVersion: "v2",
    };

    expect(WorkflowState.safeParse(tester).success).toBe(true);
  });
});
