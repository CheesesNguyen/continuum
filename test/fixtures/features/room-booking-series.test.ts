import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { loadYaml } from "../../../src/io/yaml.ts";
import { Contract } from "../../../src/schemas/contract.ts";

// Guards Fixture B (SC6, CTRT-08): both Contract Versions parse, the draft oracle only names items
// that exist, and the oracle cannot claim BA confirmation it does not have.

const Verdict = z.enum(["change", "clarification"]);

/** Part names `diff` reports (P1-18), plus whole-item `added` / `removed`. */
const ASPECTS = [
  "trigger",
  "state",
  "condition",
  "feature",
  "response",
  "pattern",
  "messages",
  "text",
  "subject",
  "body",
  "to",
  "cc",
  "ref",
  "title",
  "limits",
  "format",
  "default",
  "mandatory",
  "type",
  "story",
  "priority",
  "independentTest",
  "provenance",
  "added",
  "removed",
] as const;

const OracleItem = z.strictObject({
  id: z.string().min(1),
  aspects: z.array(z.enum(ASPECTS)).min(1),
  expected: Verdict,
  rationale: z.string().min(1).optional(),
  /** null: no BA edit produced the item (an Open Question the drafter added). */
  inChangeLog: z.boolean().nullable(),
  baQuestion: z.int().positive().optional(),
});

const Oracle = z.strictObject({
  status: z.enum(["draft", "confirmed"]),
  confirmedBy: z.string().min(1).nullable(),
  confirmedOn: z.string().min(1).nullable(),
  from: z.literal("v1"),
  to: z.literal("v2"),
  items: z.array(OracleItem).min(1),
  downgradeCandidates: z.array(
    z.strictObject({ items: z.array(z.string().min(1)).min(1), what: z.string().min(1) }),
  ),
});
type Oracle = z.infer<typeof Oracle>;

function read(name: string): string {
  return readFileSync(new URL(`./room-booking-series/${name}`, import.meta.url), "utf8");
}

function load<T>(name: string, schema: z.ZodType<T>): T {
  const result = loadYaml(read(name), schema, name);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

function idsOf(contract: Contract): string[] {
  return [
    ...contract.requirements.flatMap((r) => [
      r.id,
      ...r.acceptanceCriteria.map((ac) => ac.id),
      ...(r.fields ?? []).map((f) => f.id),
    ]),
    ...contract.messages.map((m) => m.id),
    ...contract.openQuestions.map((q) => q.id),
    ...contract.supportingMaterial.map((s) => s.id),
  ];
}

type Row = Record<string, unknown>;

/** Every item of a Contract by ID; a Requirement row holds its own parts, not its ACs or Fields. */
function rowsOf(contract: Contract): Map<string, Row> {
  const rows = new Map<string, Row>();
  for (const requirement of contract.requirements) {
    const { acceptanceCriteria, fields, ...own } = requirement;
    rows.set(requirement.id, own);
    for (const ac of acceptanceCriteria) rows.set(ac.id, ac);
    for (const field of fields ?? []) rows.set(field.id, field);
  }
  for (const item of [
    ...contract.messages,
    ...contract.openQuestions,
    ...contract.supportingMaterial,
  ]) {
    rows.set(item.id, item);
  }
  return rows;
}

/** The real differences between two Contracts, as "id: part,part" lines in a stable order. */
function realDifferences(from: Contract, to: Contract): string[] {
  const before = rowsOf(from);
  const after = rowsOf(to);
  const lines: string[] = [];
  for (const [id, row] of after) {
    const old = before.get(id);
    if (old === undefined) {
      lines.push(`${id}: added`);
      continue;
    }
    const parts = [...new Set([...Object.keys(old), ...Object.keys(row)])]
      .filter((part) => part !== "id" && JSON.stringify(old[part]) !== JSON.stringify(row[part]))
      .sort();
    if (parts.length > 0) lines.push(`${id}: ${parts.join(",")}`);
  }
  for (const id of before.keys()) if (!after.has(id)) lines.push(`${id}: removed`);
  return lines.sort();
}

/** What is wrong with the oracle's confirmation fields; empty when they are consistent. */
function confirmationProblems(
  oracle: Pick<Oracle, "status" | "confirmedBy" | "confirmedOn">,
): string[] {
  const isConfirmed = oracle.confirmedBy !== null && oracle.confirmedOn !== null;
  const isUnconfirmed = oracle.confirmedBy === null && oracle.confirmedOn === null;
  if (oracle.status === "draft" && !isUnconfirmed) return ["draft must have no confirmedBy/On"];
  if (oracle.status === "confirmed" && !isConfirmed) return ["confirmed needs confirmedBy/On"];
  return [];
}

describe("Fixture B: room-booking-series", () => {
  test.each(["v1.contract.yaml", "v2.contract.yaml"])("%s parses as a Contract", (name) => {
    // Act
    const result = loadYaml(read(name), Contract, name);

    // Assert
    expect(result.ok).toBe(true);
    expect(result.ok ? [] : result.errors).toHaveLength(0);
  });

  test("every oracle and downgrade item exists in v1 or v2", () => {
    // Arrange
    const oracle = load("expected-classification.yaml", Oracle);
    const known = new Set([
      ...idsOf(load("v1.contract.yaml", Contract)),
      ...idsOf(load("v2.contract.yaml", Contract)),
    ]);
    const named = [
      ...oracle.items.map((item) => item.id),
      ...oracle.downgradeCandidates.flatMap((candidate) => candidate.items),
    ];

    // Act
    const unknown = named.filter((id) => !known.has(id));

    // Assert
    expect(unknown).toEqual([]);
  });

  test("the oracle lists exactly the real differences, by item and changed part", () => {
    // Arrange
    const oracle = load("expected-classification.yaml", Oracle);
    const listed = oracle.items.map((item) => `${item.id}: ${[...item.aspects].sort().join(",")}`);

    // Act
    const real = realDifferences(
      load("v1.contract.yaml", Contract),
      load("v2.contract.yaml", Contract),
    );

    // Assert
    expect(listed.sort()).toEqual(real);
  });

  test("the oracle names each item once", () => {
    // Arrange
    const ids = load("expected-classification.yaml", Oracle).items.map((item) => item.id);

    // Act
    const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);

    // Assert
    expect(duplicates).toEqual([]);
  });

  test("the oracle's confirmation fields match its status", () => {
    // Arrange
    const oracle = load("expected-classification.yaml", Oracle);

    // Act
    const problems = confirmationProblems(oracle);

    // Assert
    expect(problems).toEqual([]);
  });
});

describe("oracle confirmation guard", () => {
  test.each([
    { status: "draft", confirmedBy: "BA", confirmedOn: null },
    { status: "draft", confirmedBy: null, confirmedOn: "2026-12-01" },
    { status: "confirmed", confirmedBy: null, confirmedOn: null },
    { status: "confirmed", confirmedBy: "BA", confirmedOn: null },
  ] as const)("flags %j", (oracle) => {
    expect(confirmationProblems(oracle)).toHaveLength(1);
  });

  test.each([
    { status: "draft", confirmedBy: null, confirmedOn: null },
    { status: "confirmed", confirmedBy: "BA", confirmedOn: "2026-12-01" },
  ] as const)("accepts %j", (oracle) => {
    expect(confirmationProblems(oracle)).toEqual([]);
  });
});
