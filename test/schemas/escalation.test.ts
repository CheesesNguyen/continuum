import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ESCALATION_STATUSES, Escalation, Origin } from "../../src/schemas/escalation.ts";
import { ROLES } from "../../src/schemas/common.ts";

const VALID_FILE = "ESC-20261129-a1b2.yaml";
const INVALID_FILE = "invalid-ESC-20261129-0bad.yaml";

function fixture(name: string): string {
  return readFileSync(
    new URL(`../fixtures/synthetic/escalations/${name}`, import.meta.url),
    "utf8",
  );
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimal = {
  schemaVersion: 1,
  id: "ESC-20261129-a1b2",
  feature: "password-reset",
  raisedBy: "DEV",
  ownerRole: "BA",
  question: "Should a used link stay valid?",
  origin: { step: "implement" },
  contractVersion: "v1",
  status: "open",
  createdAt: "2026-11-29T09:40:00Z",
};

describe("Escalation — fixtures", () => {
  test("parses the valid synthetic Escalation via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), Escalation, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.ownerRole).toBe("BA");
    expect(result.value.origin).toEqual({ step: "implement", gate: "implementation-check" });
    expect(result.value.relatesTo).toEqual(["REQ-002", "REQ-002.AC-01"]);
    expect(result.value.resolvedBy).toBe("DEC-20261129-7f3a");
  });

  test("rejects the invalid synthetic Escalation with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), Escalation, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [3, "question"],
      [7, "ownerRole"],
      [8, "origin.step"],
      [11, "status"],
      [13, "resolvedby"],
    ]);
    expect(errors.every((e) => e.code === "schema")).toBe(true);
  });
});

describe("Escalation — shape", () => {
  test("accepts the minimal open Escalation without optional parts", () => {
    expect(Escalation.safeParse(minimal).data).toEqual(minimal);
  });

  test.each([...ROLES])("accepts ownerRole %s", (ownerRole) => {
    expect(Escalation.safeParse({ ...minimal, ownerRole }).success).toBe(true);
  });

  test.each([...ESCALATION_STATUSES])("accepts status %s", (status) => {
    expect(Escalation.safeParse({ ...minimal, status }).success).toBe(true);
  });

  test.each([
    ["schemaVersion", 2],
    ["id", "ESC-1"],
    ["id", "DEC-20261129-a1b2"],
    ["feature", "Password Reset"],
    ["raisedBy", " "],
    ["ownerRole", "SA"],
    ["ownerRole", "ba"],
    ["question", ""],
    ["origin", { step: "" }],
    ["relatesTo", ["REQ-01"]],
    ["contractVersion", "v0"],
    ["status", "resolved"],
    ["answer", ""],
    ["resolvedBy", "ESC-20261129-a1b2"],
    ["createdAt", "2026-11-29"],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = Escalation.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = Escalation.safeParse({ ...minimal, assignee: "BA" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["assignee"],
    });
  });
});

describe("Origin", () => {
  test("accepts a Step with or without its Gate", () => {
    expect(Origin.safeParse({ step: "implement" }).success).toBe(true);
    expect(Origin.safeParse({ step: "implement", gate: "plan-check" }).success).toBe(true);
  });

  test.each([{}, { step: "implement", gate: " " }, { step: "implement", host: "x" }])(
    "rejects %j",
    (value) => {
      expect(Origin.safeParse(value).success).toBe(false);
    },
  );
});

describe("Escalation — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(Escalation);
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
