import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  CLASSIFICATION_OUTCOMES,
  Classification,
  Decision,
  DecisionDraft,
  RejectedOption,
} from "../../src/schemas/decision.ts";

const VALID_FILE = "DEC-20261129-7f3a.yaml";
const INVALID_FILE = "invalid-DEC-20261129-0bad.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/decisions/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const minimal = {
  schemaVersion: 1,
  id: "DEC-20261129-7f3a",
  feature: "password-reset",
  what: "Links are single-use",
  raisedBy: "Tester",
  decidedBy: "BA",
  why: "[fixture-only] Replay risk",
  createdAt: "2026-11-29T10:15:00Z",
  provenance: "stated",
};

describe("Decision — fixtures", () => {
  test("reports a typo in relatesTo at its line and item path", () => {
    // Arrange
    const text = fixture(VALID_FILE).replace(
      "relatesTo: [REQ-002, REQ-002.AC-01]",
      "relatesTo: [REQ-002, REQ-01]",
    );

    // Act
    const errors = errorsOf(loadYaml(text, Decision, VALID_FILE));

    // Assert
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 14, path: "relatesTo[1]", code: "schema" });
  });

  test("parses the valid synthetic Decision via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), Decision, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.id).toBe("DEC-20261129-7f3a");
    expect(result.value.createdAt).toBe("2026-11-29T10:15:00Z");
    expect(result.value.classification).toEqual({
      from: "v1",
      to: "v2",
      items: ["REQ-002.AC-01"],
      outcome: "clarification",
    });
  });

  test("rejects the invalid synthetic Decision with a located error per problem (missing keys at the root)", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), Decision, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [3, "decidedBy"],
      [3, "why"],
      [8, "decidedby"],
      [9, "createdAt"],
      [12, "classification.from"],
    ]);
  });
});

describe("Decision — required record (CTRT-05)", () => {
  test("accepts the minimal Decision without optional parts", () => {
    expect(Decision.safeParse(minimal).data).toEqual(minimal);
  });

  test("requires what, raisedBy, decidedBy, why, createdAt and provenance", () => {
    // Act
    const result = Decision.safeParse({
      schemaVersion: 1,
      id: minimal.id,
      feature: minimal.feature,
    });

    // Assert
    const paths = result.error?.issues.map((issue) => issue.path[0]);
    expect(paths).toEqual(["what", "raisedBy", "decidedBy", "why", "createdAt", "provenance"]);
  });

  test.each([
    ["schemaVersion", 2],
    ["id", "DEC-1"],
    ["id", "ESC-20261129-7f3a"],
    ["feature", "Password Reset"],
    ["what", ""],
    ["why", "   "],
    ["decidedBy", "​"],
    ["provenance", "guessed"],
    ["resolves", ["REQ-001"]],
    ["relatesTo", [""]],
    ["relatesTo", ["REQ-01"]],
    ["relatesTo", ["a free-text note"]],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = Decision.safeParse({ ...minimal, [key]: value });

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(key);
  });

  test("keeps Vietnamese text unchanged", () => {
    // Arrange
    const what = "Liên kết đặt lại chỉ dùng được một lần";

    // Act
    const result = Decision.safeParse({ ...minimal, what });

    // Assert
    expect(result.data?.what).toBe(what);
  });

  test("rejects an unknown key", () => {
    // Act
    const result = Decision.safeParse({ ...minimal, approvedBy: "BA" });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["approvedBy"],
    });
  });
});

describe("Decision — createdAt", () => {
  test.each(["2026-11-29T10:15:00Z", "2026-11-29T23:59:59.123Z", "2026-02-28T00:00:00.5Z"])(
    "accepts the UTC date-time %s unchanged",
    (createdAt) => {
      expect(Decision.safeParse({ ...minimal, createdAt }).data?.createdAt).toBe(createdAt);
    },
  );

  test.each([
    "2026-11-29",
    "2026-11-29T10:15Z",
    "2026-11-29T10:15:00",
    "2026-11-29T10:15:00+07:00",
    "2026-11-29 10:15:00Z",
    "2026-13-01T00:00:00Z",
    "2026-11-29T24:00:00Z",
    "2026-11-29T10:15:00.1234Z",
  ])("rejects %s", (createdAt) => {
    expect(Decision.safeParse({ ...minimal, createdAt }).success).toBe(false);
  });

  test("rejects a Date object (YAML timestamps are not resolved)", () => {
    expect(Decision.safeParse({ ...minimal, createdAt: new Date() }).success).toBe(false);
  });
});

describe("RejectedOption", () => {
  test("accepts an option with its reason", () => {
    expect(RejectedOption.safeParse({ option: "Keep links valid", why: "Replay" }).success).toBe(
      true,
    );
  });

  test.each([{ option: "Keep" }, { option: "", why: "x" }, { option: "a", why: "b", by: "c" }])(
    "rejects %j",
    (value) => {
      expect(RejectedOption.safeParse(value).success).toBe(false);
    },
  );

  test("accepts an empty rejected list", () => {
    expect(Decision.safeParse({ ...minimal, rejected: [] }).success).toBe(true);
  });
});

describe("Classification", () => {
  const valid = { from: "v3", to: "v12", items: ["REQ-001.AC-02"], outcome: "change" };

  test.each([...CLASSIFICATION_OUTCOMES])("accepts outcome %s", (outcome) => {
    expect(Classification.safeParse({ ...valid, outcome }).success).toBe(true);
  });

  test.each([
    ["from", "v0"],
    ["from", "v01"],
    ["to", "V2"],
    ["to", 2],
    ["items", []],
    ["items", [" "]],
    ["items", ["REQ-01"]],
    ["items", ["REQ-002.AC-1"]],
    ["outcome", "minor"],
  ])("rejects %s = %j", (key, value) => {
    expect(Classification.safeParse({ ...valid, [key]: value }).success).toBe(false);
  });

  test("rejects an unknown key", () => {
    expect(Classification.safeParse({ ...valid, reason: "x" }).success).toBe(false);
  });
});

describe("Decision — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(Decision);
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

describe("Classification.items accepts the feature header (F3)", () => {
  const classification = { from: "v1", to: "v2", outcome: "change" as const };

  test("parses items: [feature] together with item IDs", () => {
    // Act
    const result = Classification.safeParse({ ...classification, items: ["feature", "MSG-001"] });

    // Assert
    expect(result.success).toBe(true);
  });

  test.each([["Feature"], ["features"], ["feature "]])("rejects the item %j", (item) => {
    const result = Classification.safeParse({ ...classification, items: [item] });

    expect(result.success).toBe(false);
  });

  test("still rejects relatesTo: [feature]", () => {
    const result = Decision.safeParse({ ...minimal, relatesTo: ["feature"] });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe("relatesTo");
  });
});

describe("DecisionDraft (F5)", () => {
  const draft = {
    what: "Links are single-use",
    raisedBy: "BA",
    decidedBy: "BA",
    why: "A leaked link could be replayed",
    provenance: "stated",
  };

  test("accepts a Decision without schemaVersion, id, feature and createdAt", () => {
    expect(DecisionDraft.safeParse(draft).success).toBe(true);
  });

  test("accepts the optional parts, including a feature-header classification", () => {
    const result = DecisionDraft.safeParse({
      ...draft,
      rejected: [{ option: "Keep links valid", why: "Replay" }],
      resolves: ["OQ-001"],
      relatesTo: ["REQ-001"],
      classification: { from: "v1", to: "v2", items: ["feature"], outcome: "change" },
    });

    expect(result.success).toBe(true);
  });

  test.each([
    ["schemaVersion", 1],
    ["id", "DEC-20261130-abcd"],
    ["feature", "alpha"],
    ["createdAt", "2026-11-30T09:00:00Z"],
  ])("rejects the generated key %s", (key, value) => {
    const result = DecisionDraft.safeParse({ ...draft, [key]: value });

    expect(result.success).toBe(false);
  });

  test("rejects an unknown key", () => {
    expect(DecisionDraft.safeParse({ ...draft, approvedBy: "BA" }).success).toBe(false);
  });

  test.each(["what", "raisedBy", "decidedBy", "why", "provenance"])("requires %s", (key) => {
    const rest = Object.fromEntries(Object.entries(draft).filter(([name]) => name !== key));

    expect(DecisionDraft.safeParse(rest).success).toBe(false);
  });
});

describe("Decision.answers (Phase 5)", () => {
  test("a Decision without answers stays valid (old files still parse)", () => {
    expect(Decision.safeParse(minimal).success).toBe(true);
  });

  test("accepts Escalation IDs, on a Decision and on a draft", () => {
    const answers = ["ESC-20261129-a1b2", "ESC-20261130-00ff"];

    expect(Decision.safeParse({ ...minimal, answers }).data?.answers).toEqual(answers);
    const { what, raisedBy, decidedBy, why, provenance } = minimal;
    const draft = { what, raisedBy, decidedBy, why, provenance, answers };
    expect(DecisionDraft.safeParse(draft).data?.answers).toEqual(answers);
  });

  test.each([["DEC-20261129-7f3a"], ["ESC-1"], ["REQ-001"], [""]])(
    "rejects answers naming %j",
    (id) => {
      const result = Decision.safeParse({ ...minimal, answers: [id] });

      expect(result.error?.issues[0]?.path).toEqual(["answers", 0]);
    },
  );

  test("the JSON Schema export accepts answers and rejects a bad ID", () => {
    const validate = new Ajv2020({ strict: true }).compile(z.toJSONSchema(Decision));

    expect(validate({ ...minimal, answers: ["ESC-20261129-a1b2"] })).toBe(true);
    expect(validate({ ...minimal, answers: ["DEC-20261129-7f3a"] })).toBe(false);
  });
});
