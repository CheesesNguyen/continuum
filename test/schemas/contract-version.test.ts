import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import * as contractVersionModule from "../../src/schemas/contract-version.ts";
import {
  ContractVersion,
  PreviousVersion,
  PublishedDecision,
  ReadinessSummary,
} from "../../src/schemas/contract-version.ts";
import { CANONICAL_ALGORITHM } from "../../src/version/canonical.ts";

const VALID_FILE = "v2.yaml";
const INVALID_FILE = "invalid-v2.yaml";
const HASH = `sha256:${"0123456789abcdef".repeat(4)}`;

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/versions/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const contract = {
  schemaVersion: 1,
  feature: { id: "password-reset", title: "Password reset" },
  requirements: [],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
};

const firstVersion = {
  schemaVersion: 1,
  version: "v1",
  contentHash: HASH,
  algorithm: "c14n-v1",
  previous: null,
  publishedAt: "2026-11-29T15:00:00Z",
  readiness: { passed: false, findings: 3 },
  decisions: [],
  contract,
};

describe("Contract Version — fixtures", () => {
  test("parses the valid synthetic Contract Version via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), ContractVersion, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.version).toBe("v2");
    expect(result.value.previous?.version).toBe("v1");
    expect(result.value.decisions).toEqual([
      {
        id: "DEC-20261129-7f3a",
        contentHash: "sha256:3c5e7a9b1d2f4a6c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c",
      },
    ]);
    expect(result.value.contract.requirements.map((r) => r.id)).toEqual(["REQ-001", "REQ-002"]);
  });

  test("rejects the invalid synthetic Contract Version with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), ContractVersion, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [5, "version"],
      [6, "contentHash"],
      [7, "algorithm"],
      [8, "previous.contentHash"],
      [9, "previous.version"],
      [12, "readiness.passed"],
      [14, "changeKind"],
      [16, "decisions[0].id"],
      [18, "decisions[1].contentHash"],
      [22, "contract.feature.id"],
    ]);
  });
});

describe("Contract Version — shape", () => {
  test("accepts v1 with no previous version and no Decisions", () => {
    expect(ContractVersion.safeParse(firstVersion).data).toEqual(firstVersion);
  });

  test("requires the decisions list, even when empty", () => {
    // Arrange
    const withoutDecisions = Object.fromEntries(
      Object.entries(firstVersion).filter(([key]) => key !== "decisions"),
    );

    // Act
    const result = ContractVersion.safeParse(withoutDecisions);

    // Assert
    expect(result.error?.issues[0]?.path).toEqual(["decisions"]);
  });

  test("does not store a change kind: Change vs Clarification is computed, never stored", () => {
    // Act
    const result = ContractVersion.safeParse({ ...firstVersion, changeKind: "clarification" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["changeKind"],
    });
    expect(contractVersionModule).not.toHaveProperty("CHANGE_KINDS");
  });

  test.each(["v1", "v2", "v10"])("accepts version %s", (version) => {
    expect(ContractVersion.safeParse({ ...firstVersion, version }).success).toBe(true);
  });

  test("the algorithm literal matches the canonicaliser's id", () => {
    expect(ContractVersion.shape.algorithm.value).toBe(CANONICAL_ALGORITHM);
  });

  test.each([
    ["schemaVersion", 2],
    ["version", 1],
    ["version", "v0"],
    ["version", "v01"],
    ["version", "2"],
    ["contentHash", "sha256:abc"],
    ["algorithm", "c14n-v2"],
    ["previous", undefined],
    ["previous", { version: "v1" }],
    ["previous", { version: 1, contentHash: HASH }],
    ["publishedAt", "2026-11-29"],
    ["readiness", { passed: true }],
    ["decisions", undefined],
    ["decisions", ["DEC-20261129-7f3a"]],
    ["decisions", [{ id: "DEC-1", contentHash: HASH }]],
    ["decisions", [{ id: "DEC-20261129-7f3a" }]],
    ["contract", { ...contract, requirements: undefined }],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = ContractVersion.safeParse({ ...firstVersion, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = ContractVersion.safeParse({ ...firstVersion, ready: true });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["ready"] });
  });
});

describe("PreviousVersion, PublishedDecision and ReadinessSummary", () => {
  test("accept well-formed values", () => {
    expect(PreviousVersion.safeParse({ version: "v1", contentHash: HASH }).success).toBe(true);
    expect(
      PublishedDecision.safeParse({ id: "DEC-20261129-7f3a", contentHash: HASH }).success,
    ).toBe(true);
    expect(ReadinessSummary.safeParse({ passed: true, findings: 0 }).success).toBe(true);
  });

  test.each([
    [PreviousVersion, { version: "v0", contentHash: HASH }],
    [PreviousVersion, { version: 1, contentHash: HASH }],
    [PreviousVersion, { version: "v1", contentHash: HASH, at: "x" }],
    [PublishedDecision, { id: "ESC-20261129-7f3a", contentHash: HASH }],
    [PublishedDecision, { id: "DEC-20261129-7f3a", contentHash: "sha256:abc" }],
    [PublishedDecision, { id: "DEC-20261129-7f3a", contentHash: HASH, what: "x" }],
    [ReadinessSummary, { passed: "true", findings: 0 }],
    [ReadinessSummary, { passed: true, findings: -1 }],
    [ReadinessSummary, { passed: true, findings: 0, rules: [] }],
  ])("rejects %#", (schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("Contract Version — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(ContractVersion);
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

  test("the exported schema accepts v1 with previous: null", () => {
    expect(validate(firstVersion)).toBe(true);
  });
});
