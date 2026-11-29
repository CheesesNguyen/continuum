import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  Contract,
  OpenQuestion,
  REQUIREMENT_KINDS,
  Requirement,
  SupportingMaterial,
} from "../../src/schemas/contract.ts";

const FILE = "contract.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/${name}`, import.meta.url), "utf8");
}

const MINIMAL = fixture("minimal-valid.yaml");

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

/** 1-based line of the first line containing `needle`; fails the test when it is absent. */
function lineOf(text: string, needle: string): number {
  const index = text.split("\n").findIndex((line) => line.includes(needle));
  if (index < 0) throw new Error(`fixture has no line containing ${needle}`);
  return index + 1;
}

function replaceOnce(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`fixture does not contain ${from}`);
  return text.replace(from, to);
}

describe("Contract — synthetic fixtures", () => {
  test("parses the minimal valid Contract via loadYaml", () => {
    // Act
    const result = loadYaml(MINIMAL, Contract, FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.feature.id).toBe("password-reset");
    expect(result.value.requirements.map((r) => r.id)).toEqual(["REQ-001", "REQ-002"]);
    expect(result.value.requirements[0]?.fields?.[0]?.limits).toEqual({ maxLength: 255 });
    expect(result.value.messages.map((m) => m.kind)).toEqual(["error", "email"]);
    expect(result.value.openQuestions[0]?.resolvedBy).toBeNull();
  });

  test("parses an incomplete draft (AC without response, Field without limits)", () => {
    // Act
    const result = loadYaml(fixture("incomplete-draft.yaml"), Contract, FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const [first] = result.value.requirements;
    expect(first?.acceptanceCriteria[0]?.response).toBeUndefined();
    expect(first?.fields?.[0]?.limits).toBeUndefined();
  });

  test("keeps Vietnamese text unchanged", () => {
    // Arrange
    const title = "Đặt lại mật khẩu — người dùng đã đăng ký";
    const text = replaceOnce(MINIMAL, "title: Password reset", `title: ${title}`);

    // Act
    const result = loadYaml(text, Contract, FILE);

    // Assert
    expect(result.ok && result.value.feature.title).toBe(title);
  });
});

describe("Contract — located structural errors", () => {
  test.each([
    {
      name: "unknown key tigger",
      from: "        trigger: the user submits",
      to: "        tigger: the user submits",
      path: "requirements[0].acceptanceCriteria[0].tigger",
    },
    {
      name: "wrong enum pattern: maybe",
      from: "pattern: unwanted",
      to: "pattern: maybe",
      path: "requirements[0].acceptanceCriteria[1].pattern",
    },
    {
      name: "empty string",
      from: "title: Password reset",
      to: 'title: ""',
      path: "feature.title",
    },
    {
      name: "bad ID form REQ-1",
      from: "  - id: REQ-002",
      to: "  - id: REQ-1",
      path: "requirements[1].id",
    },
    {
      name: "malformed item reference REQ-01 in relatesTo",
      from: "relatesTo: [REQ-002]",
      to: "relatesTo: [REQ-01]",
      path: "openQuestions[0].relatesTo[0]",
    },
    {
      name: "wrong schemaVersion",
      from: "schemaVersion: 1",
      to: "schemaVersion: 2",
      path: "schemaVersion",
    },
  ])("rejects $name at its line", ({ from, to, path }) => {
    // Arrange
    const text = replaceOnce(MINIMAL, from, to);

    // Act
    const errors = errorsOf(loadYaml(text, Contract, FILE));

    // Assert
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ file: FILE, line: lineOf(text, to), path, code: "schema" });
  });

  test("explains an unsupported schemaVersion", () => {
    // Arrange
    const text = replaceOnce(MINIMAL, "schemaVersion: 1", "schemaVersion: 2");

    // Act
    const errors = errorsOf(loadYaml(text, Contract, FILE));

    // Assert
    expect(errors[0]?.message).toContain("Unsupported schemaVersion 2");
  });

  test("reports a missing top-level list at the document root", () => {
    // Arrange
    const text = replaceOnce(MINIMAL, "openQuestions:", "unusedQuestions:");

    // Act
    const errors = errorsOf(loadYaml(text, Contract, FILE));

    // Assert
    expect(errors.map((e) => e.path).sort()).toEqual(["openQuestions", "unusedQuestions"]);
  });
});

describe("Requirement", () => {
  const base = {
    id: "REQ-004",
    kind: "constraint",
    provenance: "stated",
    acceptanceCriteria: [],
  };

  test.each([...REQUIREMENT_KINDS])("accepts kind %s", (kind) => {
    expect(Requirement.safeParse({ ...base, kind }).success).toBe(true);
  });

  test("accepts a partial story in a draft", () => {
    expect(
      Requirement.safeParse({ ...base, kind: "story", story: { who: "a user" } }).success,
    ).toBe(true);
  });

  test("accepts a story with who and what but no why (a Gate failure, not a schema one)", () => {
    // Arrange
    const requirement = {
      ...base,
      kind: "story",
      story: { who: "a registered user", what: "reset my password" },
    };

    // Act
    const result = Requirement.safeParse(requirement);

    // Assert
    expect(result.data?.story).toEqual({ who: "a registered user", what: "reset my password" });
  });

  test("accepts a Requirement with zero ACs (a Gate failure, not a schema one)", () => {
    // Act
    const result = Requirement.safeParse({ ...base, acceptanceCriteria: [] });

    // Assert
    expect(result.data?.acceptanceCriteria).toEqual([]);
  });

  test.each([
    ["kind", "epic"],
    ["priority", "P0"],
    ["independentTest", ""],
    ["story", { who: "a user", whom: "x" }],
    ["fields", [{ id: "REQ-004.FLD-01" }]],
  ])("rejects %s = %j", (key, value) => {
    expect(Requirement.safeParse({ ...base, [key]: value }).success).toBe(false);
  });

  test("requires acceptanceCriteria and provenance", () => {
    // Act
    const result = Requirement.safeParse({ id: "REQ-004", kind: "story" });

    // Assert
    const paths = result.error?.issues.map((issue) => issue.path[0]);
    expect(paths).toEqual(["provenance", "acceptanceCriteria"]);
  });
});

describe("SupportingMaterial", () => {
  test("accepts a document with version and note and no provenance", () => {
    // Arrange
    const item = {
      id: "SUP-002",
      kind: "document",
      title: "Booking process diagram",
      ref: "docs/process.png",
      version: "2.8",
      note: "Layout only; the ACs decide behaviour.",
    };

    // Act
    const result = SupportingMaterial.safeParse(item);

    // Assert
    expect(result.data).toEqual(item);
  });

  test.each([
    ["kind", "video"],
    ["title", ""],
    ["provenance", "stated"],
  ])("rejects %s = %j", (key, value) => {
    const item = { id: "SUP-001", kind: "note", title: "Background", [key]: value };
    expect(SupportingMaterial.safeParse(item).success).toBe(false);
  });
});

describe("OpenQuestion", () => {
  const base = { id: "OQ-002", kind: "reviewer-conflict", question: "Which rule wins?" };

  test.each([
    ["resolvedBy", "DEC-20261129-7f3a"],
    ["resolvedBy", null],
    ["relatesTo", ["REQ-001", "REQ-001.AC-02"]],
    ["relatesTo", ["REQ-001.FLD-01", "MSG-001", "OQ-001", "SUP-001"]],
    ["raisedBy", "Required Reviewer"],
  ])("accepts %s = %j", (key, value) => {
    expect(OpenQuestion.safeParse({ ...base, [key]: value }).success).toBe(true);
  });

  test.each([
    ["kind", "todo"],
    ["question", " "],
    ["resolvedBy", "DEC-1"],
    ["relatesTo", [""]],
    ["relatesTo", ["REQ-01"]],
    ["relatesTo", ["DEC-20261129-7f3a"]],
  ])("rejects %s = %j", (key, value) => {
    expect(OpenQuestion.safeParse({ ...base, [key]: value }).success).toBe(false);
  });

  test.each(["question", "missing-document", "reviewer-conflict"])("accepts kind %s", (kind) => {
    expect(OpenQuestion.safeParse({ ...base, kind }).success).toBe(true);
  });
});

describe("Contract — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(Contract);
  const validate = new Ajv2020({ strict: false }).compile(jsonSchema);
  const parse = (text: string): unknown => {
    const result = loadYaml(text, z.unknown(), FILE);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.value;
  };

  test("exports a closed Draft 2020-12 schema", () => {
    expect(jsonSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
    expect(jsonSchema.additionalProperties).toBe(false);
  });

  test("the exported schema accepts both synthetic fixtures", () => {
    expect(validate(parse(MINIMAL))).toBe(true);
    expect(validate(parse(fixture("incomplete-draft.yaml")))).toBe(true);
  });

  test("the exported schema rejects a misspelt EARS part", () => {
    // Arrange
    const text = replaceOnce(MINIMAL, "        trigger: the user", "        tigger: the user");

    // Act
    const isValid = validate(parse(text));

    // Assert
    expect(isValid).toBe(false);
  });
});
