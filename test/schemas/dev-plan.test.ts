import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { DevPhase, DevPlan, MAX_PLAN_PHASES, PhaseId } from "../../src/schemas/dev-plan.ts";

const VALID_FILE = "plan.yaml";
const INVALID_FILE = "invalid-plan.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/dev/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const phase = { id: "P1", title: "Request a reset link", acs: ["REQ-001.AC-01"] };
const minimal = {
  schemaVersion: 1,
  feature: "password-reset",
  contractVersion: "v2",
  phases: [phase],
};

describe("DevPlan — fixtures", () => {
  test("parses the valid synthetic plan via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), DevPlan, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.phases.map((p) => [p.id, p.acs])).toEqual([
      ["P1", ["REQ-001.AC-01", "REQ-001.AC-02"]],
      ["P2", ["REQ-002.AC-01"]],
    ]);
    expect(result.value.phases[1]?.notes).toBe("Builds on the token store from P1.");
  });

  test("rejects the invalid synthetic plan with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), DevPlan, INVALID_FILE));

    // Assert
    expect(errors.map((e) => e.path)).toEqual([
      "phases[0].id",
      "phases[0].acs[0]",
      "phases[1].title",
      "phases[1].owner",
    ]);
  });
});

describe("DevPlan — shape and limits", () => {
  test("accepts the minimal plan", () => {
    expect(DevPlan.safeParse(minimal).data).toEqual(minimal);
  });

  test("accepts a plan with no phases (coverage is a CLI rule, not the schema)", () => {
    expect(DevPlan.safeParse({ ...minimal, phases: [] }).success).toBe(true);
  });

  test("accepts a phase with no ACs (dev/phase-empty is a CLI rule)", () => {
    expect(DevPhase.safeParse({ ...phase, acs: [] }).success).toBe(true);
  });

  test(`accepts ${String(MAX_PLAN_PHASES)} phases and rejects one more`, () => {
    // Arrange
    const phases = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ ...phase, id: `P${String(i + 1)}` }));

    // Act
    const atLimit = DevPlan.safeParse({ ...minimal, phases: phases(MAX_PLAN_PHASES) });
    const overLimit = DevPlan.safeParse({ ...minimal, phases: phases(MAX_PLAN_PHASES + 1) });

    // Assert
    expect(atLimit.success).toBe(true);
    expect(overLimit.error?.issues[0]?.path).toEqual(["phases"]);
  });

  test.each([
    ["schemaVersion", 2],
    ["feature", "Password Reset"],
    ["contractVersion", "2"],
    ["phases", "P1"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = DevPlan.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test.each([
    ["title", ""],
    ["acs", ["REQ-001"]],
    ["acs", ["MSG-001"]],
    ["notes", " "],
    ["owner", "x"],
  ])("rejects a phase with %s = %j", (key, value) => {
    expect(DevPhase.safeParse({ ...phase, [key]: value }).success).toBe(false);
  });

  test("rejects an unknown top-level key", () => {
    expect(DevPlan.safeParse({ ...minimal, hostPlan: "x" }).success).toBe(false);
  });
});

describe("PhaseId", () => {
  test.each(["P1", "P9", "P10", "P999"])("accepts %s", (id) => {
    expect(PhaseId.safeParse(id).success).toBe(true);
  });

  test.each(["P0", "P01", "p1", "1", "P1000", "P-1", "phase-1", ""])("rejects %j", (id) => {
    expect(PhaseId.safeParse(id).success).toBe(false);
  });
});

describe("DevPlan — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(DevPlan);
  const validate = new Ajv2020({ strict: true }).compile(jsonSchema);
  const parse = (name: string): unknown => {
    const result = loadYaml(fixture(name), z.unknown(), name);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.value;
  };

  test("exports a closed Draft 2020-12 schema with the phase limit", () => {
    expect(jsonSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(jsonSchema.additionalProperties).toBe(false);
    expect(JSON.stringify(jsonSchema)).toContain(`"maxItems":${String(MAX_PLAN_PHASES)}`);
  });

  test("the exported schema agrees with Zod on both fixtures", () => {
    expect(validate(parse(VALID_FILE))).toBe(true);
    expect(validate(parse(INVALID_FILE))).toBe(false);
  });
});
