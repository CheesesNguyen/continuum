import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { classifyVersions } from "../../src/diff/classify.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import { Decision } from "../../src/schemas/decision.ts";

// SC6 (P1-20, CTRT-08): `diff` classifies Fixture B v1 → v2 as the BA answered in
// expected-classification.yaml. Which items differ and in which parts is mechanical and must match
// now; the Change/Clarification outcomes wait for the BA, so they are skipped while the oracle is a
// draft. The fixture's `decisions/` folder (absent until the BA accepts a downgrade) is passed
// through, so recording an accepted downgrade needs no change to this test.

const FIXTURE = "../fixtures/features/room-booking-series/";

const OracleItem = z.object({
  id: z.string(),
  aspects: z.array(z.string()).min(1),
  expected: z.enum(["change", "clarification"]),
});

const Oracle = z.object({
  status: z.enum(["draft", "confirmed"]),
  confirmedBy: z.string().min(1).nullable(),
  from: z.string(),
  to: z.string(),
  items: z.array(OracleItem),
});
type Oracle = z.infer<typeof Oracle>;

function load<T>(name: string, schema: z.ZodType<T>): T {
  const text = readFileSync(new URL(`${FIXTURE}${name}`, import.meta.url), "utf8");
  const result = loadYaml(text, schema, name);
  if (!result.ok) throw new Error(`${name} does not load: ${JSON.stringify(result.errors)}`);
  return result.value;
}

const DECISIONS_DIR = new URL(`${FIXTURE}decisions/`, import.meta.url);

/** Every Decision in the fixture's `decisions/` folder; none while the folder is absent. */
function loadDecisions(): Decision[] {
  if (!existsSync(DECISIONS_DIR)) return [];
  return readdirSync(DECISIONS_DIR)
    .filter((name) => name.endsWith(".yaml"))
    .sort()
    .map((name) => load(`decisions/${name}`, Decision));
}

const oracle = load("expected-classification.yaml", Oracle);
const decisions = loadDecisions();
const classification = classifyVersions(
  load("v1.contract.yaml", Contract),
  load("v2.contract.yaml", Contract),
  decisions,
  { from: oracle.from, to: oracle.to },
);

/** The items the fixture's confirmed classification Decisions for this pair name. */
function namedByDecisions(list: readonly Decision[]): string[] {
  const named = list.flatMap(({ classification: c, provenance }) =>
    c !== undefined && c.from === oracle.from && c.to === oracle.to && provenance !== "ai-inferred"
      ? c.items
      : [],
  );
  return [...new Set(named)].sort();
}

/** `aspects` as the oracle writes them: an added or removed item is `[added]` / `[removed]`. */
const oracleAspects = (item: { change: string; aspects: readonly string[] }): string[] =>
  item.change === "modified" ? [...item.aspects].sort() : [item.change];

/** "confirmed" with no `confirmedBy` is a claim of BA confirmation nobody made. */
function confirmationProblem(value: Pick<Oracle, "status" | "confirmedBy">): string | undefined {
  if (value.status === "confirmed" && value.confirmedBy === null) {
    return "status is confirmed but confirmedBy is empty";
  }
  return undefined;
}

const IS_DRAFT = oracle.status === "draft";
const DRAFT_REASON =
  "expected-classification.yaml is a draft: outcomes wait for the BA (status: confirmed)";

describe("SC6: Fixture B v1 → v2 classification", () => {
  test("diff reports exactly the oracle's items with the oracle's aspects", () => {
    // Arrange
    const expected = oracle.items.map(
      (item) => `${item.id}: ${[...item.aspects].sort().join(",")}`,
    );

    // Act
    const actual = classification.items.map(
      (item) => `${item.itemId}: ${oracleAspects(item).join(",")}`,
    );

    // Assert
    expect(actual.sort()).toEqual(expected.sort());
  });

  test("decidedBy appears exactly on the items the fixture's Decisions name", () => {
    // Arrange
    const expected = namedByDecisions(decisions);

    // Act
    const decided = classification.items
      .filter((item) => item.decidedBy !== undefined)
      .map((item) => item.itemId)
      .sort();

    // Assert
    expect(decided).toEqual(expected);
  });

  test("namedByDecisions counts only confirmed Decisions for this version pair", () => {
    // Arrange
    const make = (id: string, items: string[], extra: Partial<Decision> = {}): Decision => ({
      schemaVersion: 1,
      id,
      feature: "room-booking-series",
      what: "w",
      raisedBy: "BA",
      decidedBy: "BA",
      why: "y",
      createdAt: "2026-11-29T10:00:00Z",
      provenance: "stated",
      classification: { from: "v1", to: "v2", items, outcome: "clarification" },
      ...extra,
    });
    const list = [
      make("DEC-20261129-0001", ["MSG-010", "REQ-001.AC-01"]),
      make("DEC-20261129-0002", ["MSG-010"]),
      make("DEC-20261129-0003", ["MSG-011"], { provenance: "ai-inferred" }),
      make("DEC-20261129-0004", ["MSG-017"], {
        classification: { from: "v2", to: "v3", items: ["MSG-017"], outcome: "change" },
      }),
    ];

    // Act
    const named = namedByDecisions(list);

    // Assert
    expect(named).toEqual(["MSG-010", "REQ-001.AC-01"]);
  });

  test.skipIf(IS_DRAFT)(`each item's outcome matches the BA's answer (${DRAFT_REASON})`, () => {
    // Arrange
    const expected = oracle.items.map((item) => `${item.id}: ${item.expected}`);

    // Act
    const actual = classification.items.map((item) => `${item.itemId}: ${item.outcome}`);

    // Assert
    expect(actual.sort()).toEqual(expected.sort());
  });

  test("the oracle claims no confirmation it does not have", () => {
    // Act
    const problem = confirmationProblem(oracle);

    // Assert
    expect(problem).toBeUndefined();
  });

  test("status confirmed without confirmedBy is rejected", () => {
    // Act
    const problem = confirmationProblem({ status: "confirmed", confirmedBy: null });

    // Assert
    expect(problem).toBe("status is confirmed but confirmedBy is empty");
  });
});
