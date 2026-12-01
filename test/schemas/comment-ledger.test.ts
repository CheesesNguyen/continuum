import { readFileSync } from "node:fs";
import { Ajv2020 } from "ajv/dist/2020.js";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { CommentLedger } from "../../src/schemas/comment-ledger.ts";

const VALID_FILE = "comments.yaml";
const INVALID_FILE = "invalid-comments.yaml";

function fixture(name: string): string {
  return readFileSync(new URL(`../fixtures/synthetic/review/${name}`, import.meta.url), "utf8");
}

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const comment = {
  ref: "C1",
  confluenceId: "800010",
  kind: "footer",
  author: "Reviewer One",
  onVersion: "v1",
  anchor: "REQ-002",
  text: "Is the reset link valid for 30 or 60 minutes?",
  resolution: null,
};

const ledgerWith = (...comments: unknown[]) => ({
  schemaVersion: 1,
  feature: "password-reset",
  comments,
});

describe("comment ledger — fixtures", () => {
  test("parses the valid synthetic ledger via loadYaml", () => {
    // Act
    const result = loadYaml(fixture(VALID_FILE), CommentLedger, VALID_FILE);

    // Assert
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    expect(result.value.comments.map((c) => [c.ref, c.kind, c.resolution])).toEqual([
      ["C1", "footer", "DEC-20261129-7f3a"],
      ["C2", "inline", "OQ-001"],
      ["C3", "footer", null],
      ["C4", "direct-edit", null],
    ]);
    expect(result.value.comments[2]?.parent).toBe("C1");
  });

  test("rejects the invalid synthetic ledger with a located error per problem", () => {
    // Act
    const errors = errorsOf(loadYaml(fixture(INVALID_FILE), CommentLedger, INVALID_FILE));

    // Assert
    expect(errors.map((e) => [e.line, e.path])).toEqual([
      [7, "comments[0].ref"],
      [8, "comments[0].confluenceId"],
      [9, "comments[0].kind"],
      [10, "comments[0].author"],
      [12, "comments[0].anchor"],
      [14, "comments[0].resolution"],
      [15, "comments[0].resolved"],
    ]);
  });
});

describe("comment ledger — shape", () => {
  test("accepts an empty ledger and a minimal comment", () => {
    expect(CommentLedger.safeParse(ledgerWith()).success).toBe(true);
    expect(CommentLedger.safeParse(ledgerWith(comment)).data?.comments).toEqual([comment]);
  });

  test.each(["footer", "inline", "direct-edit", "signoff"])("accepts kind %s", (kind) => {
    expect(CommentLedger.safeParse(ledgerWith({ ...comment, kind })).success).toBe(true);
  });

  test.each([["DEC-20261129-7f3a"], ["OQ-001"], ["OQ-1000"]])(
    "accepts resolution %s",
    (resolution) => {
      expect(CommentLedger.safeParse(ledgerWith({ ...comment, resolution })).success).toBe(true);
    },
  );

  test("accepts a direct-edit suggestion with no Confluence ID and no anchor", () => {
    const suggestion = { ...comment, kind: "direct-edit", confluenceId: null, anchor: null };

    expect(CommentLedger.safeParse(ledgerWith(suggestion)).success).toBe(true);
  });

  test.each([
    ["ref", "C0"],
    ["ref", "C01"],
    ["ref", "c1"],
    ["confluenceId", 800010],
    ["confluenceId", "abc"],
    ["kind", "reply"],
    ["author", ""],
    ["onVersion", "v0"],
    ["anchor", "REQ-2"],
    ["parent", "comment-1"],
    ["text", " "],
    ["resolution", "ESC-20261129-a1b2"],
    ["resolution", "REQ-001"],
    ["resolution", ""],
  ])("rejects %s = %j", (key, value) => {
    // Act
    const result = CommentLedger.safeParse(ledgerWith({ ...comment, [key]: value }));

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["comments", 0, key]);
  });

  test.each(["ref", "confluenceId", "kind", "author", "onVersion", "anchor", "text", "resolution"])(
    "requires %s, so null spells an empty value explicitly",
    (key) => {
      const without = Object.fromEntries(Object.entries(comment).filter(([k]) => k !== key));

      const result = CommentLedger.safeParse(ledgerWith(without));

      expect(result.error?.issues[0]?.path).toEqual(["comments", 0, key]);
    },
  );

  test("rejects an unknown key", () => {
    const result = CommentLedger.safeParse(ledgerWith({ ...comment, resolved: true }));

    expect(result.error?.issues[0]).toMatchObject({
      code: "unrecognized_keys",
      keys: ["resolved"],
    });
  });
});

describe("comment ledger — JSON Schema export", () => {
  const jsonSchema = z.toJSONSchema(CommentLedger);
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

  test("the exported schema agrees with Zod on both fixtures and on each resolution kind", () => {
    expect(validate(parse(VALID_FILE))).toBe(true);
    expect(validate(parse(INVALID_FILE))).toBe(false);
    expect(validate(ledgerWith({ ...comment, resolution: "ESC-20261129-a1b2" }))).toBe(false);
    expect(validate(ledgerWith({ ...comment, resolution: "OQ-001" }))).toBe(true);
  });
});
