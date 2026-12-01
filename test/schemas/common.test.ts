import { describe, expect, test } from "vitest";
import { z } from "zod";
import {
  AcceptanceCriterionId,
  ContentHash,
  ContractItemId,
  ContractVersionRef,
  DecisionId,
  DefectId,
  EscalationId,
  FeatureId,
  FieldId,
  Language,
  MessageId,
  NonEmptyText,
  OpenQuestionId,
  Priority,
  Provenance,
  ROLES,
  RepoPath,
  RequirementId,
  ReviewerId,
  Role,
  SchemaVersion,
  SupportingMaterialId,
  TestCaseId,
  TestRunId,
  UtcDateTime,
} from "../../src/schemas/common.ts";

describe("Provenance", () => {
  test.each(["stated", "ai-inferred", "confirmed"])("accepts %s", (value) => {
    expect(Provenance.safeParse(value).success).toBe(true);
  });

  test.each(["inferred", "Stated", ""])("rejects %j", (value) => {
    expect(Provenance.safeParse(value).success).toBe(false);
  });
});

describe("SchemaVersion", () => {
  test("accepts 1", () => {
    expect(SchemaVersion.safeParse(1).success).toBe(true);
  });

  test("rejects 2 with a message naming the supported version", () => {
    // Act
    const result = SchemaVersion.safeParse(2);

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      "Unsupported schemaVersion 2: this version of continuum reads schemaVersion 1 only",
    );
  });

  test.each([0, "1", null])("rejects %j", (value) => {
    expect(SchemaVersion.safeParse(value).success).toBe(false);
  });
});

describe("NonEmptyText", () => {
  test.each(["a", " a ", "Hệ thống", "line\nline"])("accepts %j", (value) => {
    expect(NonEmptyText.safeParse(value).success).toBe(true);
  });

  test.each(["", " ", "\t\n", " "])("rejects blank text %j", (value) => {
    expect(NonEmptyText.safeParse(value).success).toBe(false);
  });

  test("returns the text unchanged (validates, does not trim)", () => {
    expect(NonEmptyText.parse("  padded  ")).toBe("  padded  ");
  });

  test.each(["\u200b", "\u200c", "\u200d", "\ufeff", "\u2060", " \u200b\u2060\t\ufeff "])(
    "rejects text with nothing visible %j",
    (value) => {
      expect(NonEmptyText.safeParse(value).success).toBe(false);
    },
  );

  test.each(["\u200ba", "a\ufeff", "\u2060x\u200d"])(
    "accepts visible text among zero-width %j",
    (value) => {
      expect(NonEmptyText.safeParse(value).success).toBe(true);
    },
  );

  test("still exports to JSON Schema as a plain pattern", () => {
    // Act
    const jsonSchema = z.toJSONSchema(NonEmptyText);

    // Assert
    expect(jsonSchema).toMatchObject({ type: "string", pattern: expect.any(String) as string });
    const pattern = new RegExp((jsonSchema as { pattern: string }).pattern);
    expect(pattern.test("\u200b \u2060")).toBe(false);
    expect(pattern.test("ok")).toBe(true);
  });
});

describe("FeatureId", () => {
  test.each(["password-reset", "a", "x1", "room-booking-series", "a".repeat(64)])(
    "accepts %j",
    (value) => {
      expect(FeatureId.safeParse(value).success).toBe(true);
    },
  );

  test.each(["Danh-Ba", "-x", "x-", "x--y", "a_b", "a b", "", "a".repeat(65)])(
    "rejects %j",
    (value) => {
      expect(FeatureId.safeParse(value).success).toBe(false);
    },
  );
});

describe("ReviewerId", () => {
  test.each(["business-owner", "sa", "techlead-2"])("accepts %j", (value) => {
    expect(ReviewerId.safeParse(value).success).toBe(true);
  });

  test.each(["Business owner", "business_owner", "-sa", "sa-", "a--b", "", "a".repeat(65)])(
    "rejects %j",
    (value) => {
      expect(ReviewerId.safeParse(value).success).toBe(false);
    },
  );
});

describe("Role", () => {
  test("V1 has exactly the three Roles BA, DEV and Tester", () => {
    expect(ROLES).toEqual(["BA", "DEV", "Tester"]);
  });

  test.each(["ba", "QA", "Developer", "Required Reviewer", ""])("rejects %j", (value) => {
    expect(Role.safeParse(value).success).toBe(false);
  });
});

describe("TestCaseId", () => {
  test.each(["TC-001", "TC-099", "TC-1000"])("accepts %s", (id) => {
    expect(TestCaseId.safeParse(id).success).toBe(true);
  });

  test.each(["TC-000", "TC-01", "TC-0100", "tc-001", "TC-001 ", "T-001"])("rejects %s", (id) => {
    expect(TestCaseId.safeParse(id).success).toBe(false);
  });
});

describe("ContentHash", () => {
  const hash = `sha256:${"0123456789abcdef".repeat(4)}`;

  test("accepts sha256 with 64 lowercase hex digits", () => {
    expect(ContentHash.safeParse(hash).success).toBe(true);
  });

  test.each([hash.toUpperCase(), hash.slice(0, -1), `${hash}a`, ` ${hash}`, "sha256:"])(
    "rejects %j",
    (value) => {
      expect(ContentHash.safeParse(value).success).toBe(false);
    },
  );
});

describe("Priority and Language", () => {
  test.each(["P1", "P2", "P3"])("Priority accepts %s", (value) => {
    expect(Priority.safeParse(value).success).toBe(true);
  });

  test.each(["P0", "P4", "p1"])("Priority rejects %s", (value) => {
    expect(Priority.safeParse(value).success).toBe(false);
  });

  test.each(["vi", "en"])("Language accepts %s", (value) => {
    expect(Language.safeParse(value).success).toBe(true);
  });

  test.each(["fr", "VI", "en-US"])("Language rejects %s", (value) => {
    expect(Language.safeParse(value).success).toBe(false);
  });
});

const TOP_LEVEL_CASES = [
  { name: "RequirementId", schema: RequirementId, prefix: "REQ" },
  { name: "MessageId", schema: MessageId, prefix: "MSG" },
  { name: "OpenQuestionId", schema: OpenQuestionId, prefix: "OQ" },
  { name: "SupportingMaterialId", schema: SupportingMaterialId, prefix: "SUP" },
] as const;

describe.each(TOP_LEVEL_CASES)("$name", ({ schema, prefix }) => {
  test.each(["001", "012", "100", "999", "1000", "123456789"])(`accepts ${prefix}-%s`, (n) => {
    expect(schema.safeParse(`${prefix}-${n}`).success).toBe(true);
  });

  test.each([
    `${prefix}-1`,
    `${prefix}-01`,
    `${prefix}-000`,
    `${prefix}-0001`,
    `${prefix}-+01`,
    `${prefix}-1234567890`,
    `${prefix.toLowerCase()}-001`,
    `${prefix}001`,
    ` ${prefix}-001`,
    `${prefix}-001 `,
    `${prefix}-001.AC-01`,
    "XYZ-001",
  ])("rejects %j", (value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

const CHILD_CASES = [
  { name: "AcceptanceCriterionId", schema: AcceptanceCriterionId, prefix: "AC" },
  { name: "FieldId", schema: FieldId, prefix: "FLD" },
] as const;

describe.each(CHILD_CASES)("$name", ({ schema, prefix }) => {
  test.each([`REQ-001.${prefix}-01`, `REQ-012.${prefix}-99`, `REQ-1000.${prefix}-100`])(
    "accepts %j",
    (value) => {
      expect(schema.safeParse(value).success).toBe(true);
    },
  );

  test.each([
    `${prefix}-01`,
    `MSG-001.${prefix}-01`,
    `REQ-1.${prefix}-01`,
    `REQ-001.${prefix}-1`,
    `REQ-001.${prefix}-001`,
    `REQ-001.${prefix}-00`,
    `REQ-001.${prefix}-+1`,
    `req-001.${prefix.toLowerCase()}-01`,
    `REQ-001-${prefix}-01`,
    "REQ-001",
  ])("rejects %j (parent Requirement prefix rule)", (value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

const ITEM_CASES = [
  { name: "DecisionId", schema: DecisionId, prefix: "DEC" },
  { name: "EscalationId", schema: EscalationId, prefix: "ESC" },
  { name: "DefectId", schema: DefectId, prefix: "DEF" },
  { name: "TestRunId", schema: TestRunId, prefix: "RUN" },
] as const;

describe.each(ITEM_CASES)("$name", ({ schema, prefix }) => {
  test.each([`${prefix}-20261129-7f3a`, `${prefix}-20240229-0000`, `${prefix}-19991231-ffff`])(
    "accepts %j",
    (value) => {
      expect(schema.safeParse(value).success).toBe(true);
    },
  );

  test.each([
    `${prefix}-20261129-7F3A`,
    `${prefix}-20261129-7f3`,
    `${prefix}-20261129-7f3a0`,
    `${prefix}-20261129-zzzz`,
    `${prefix}-2026112-7f3a`,
    `${prefix}-20261332-0000`,
    `${prefix}-20260001-0000`,
    `${prefix}-20260100-0000`,
    `${prefix}-20260132-0000`,
    `${prefix.toLowerCase()}-20261129-7f3a`,
    `${prefix}_20261129_7f3a`,
    `${prefix === "DEC" ? "ESC" : "DEC"}-20261129-7f3a`,
  ])("rejects %j", (value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });
});

describe("ContractItemId", () => {
  test.each([
    "REQ-001",
    "REQ-001.AC-02",
    "REQ-012.FLD-10",
    "MSG-004",
    "OQ-015",
    "SUP-001",
    "REQ-1000",
  ])("accepts %j", (value) => {
    expect(ContractItemId.safeParse(value).success).toBe(true);
  });

  test.each([
    "REQ-01",
    "REQ-001.AC-1",
    "REQ-001.FLD-001x",
    "MSG-1",
    "OQ-000",
    "SUP-01",
    "DEC-20261129-7f3a",
    "req-001",
    "",
  ])("rejects %j with one readable message", (value) => {
    // Act
    const result = ContractItemId.safeParse(value);

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues).toHaveLength(1);
    expect(result.error?.issues[0]?.message).toBe(
      "Must be a Contract item ID such as REQ-001, REQ-001.AC-01, REQ-001.FLD-01, MSG-001, OQ-001 or SUP-001",
    );
  });

  test("exports to JSON Schema as one anchored pattern", () => {
    // Act
    const jsonSchema = z.toJSONSchema(ContractItemId);

    // Assert
    expect(jsonSchema.type).toBe("string");
    expect(new RegExp(String(jsonSchema.pattern)).test("REQ-001.AC-01")).toBe(true);
    expect(new RegExp(String(jsonSchema.pattern)).test("REQ-01")).toBe(false);
  });
});

describe("ContractVersionRef", () => {
  test.each(["v1", "v2", "v10", "v123"])("accepts %j", (value) => {
    expect(ContractVersionRef.safeParse(value).success).toBe(true);
  });

  test.each(["v0", "v01", "V2", "2", "v", "v1.yaml", 1])("rejects %j", (value) => {
    expect(ContractVersionRef.safeParse(value).success).toBe(false);
  });
});

describe("UtcDateTime", () => {
  test.each(["2026-11-29T10:15:00Z", "2026-11-29T23:59:59.123Z", "2026-02-28T00:00:00.5Z"])(
    "accepts %j unchanged",
    (value) => {
      expect(UtcDateTime.safeParse(value).data).toBe(value);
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
  ])("rejects %j", (value) => {
    expect(UtcDateTime.safeParse(value).success).toBe(false);
  });
});

describe("RepoPath", () => {
  test.each(["src/a.ts", "docs/", "README.md", "a/b/c..d.ts", ".github/x.yml", "tests/continuum/"])(
    "accepts %j",
    (path) => {
      expect(RepoPath.safeParse(path).success).toBe(true);
    },
  );

  test.each([
    "",
    "/abs",
    "..",
    "../a",
    "a/..",
    "a/../b",
    "a\\b",
    "a\u0000b",
    "a\tb",
    "x".repeat(1025),
  ])("rejects %j", (path) => {
    expect(RepoPath.safeParse(path).success).toBe(false);
  });
});
