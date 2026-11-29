import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { loadYaml } from "../../../src/io/yaml.ts";
import { Contract } from "../../../src/schemas/contract.ts";
import { Decision } from "../../../src/schemas/decision.ts";

// Fixture A (directory-search): both versions must satisfy the schemas and be internally
// consistent. Whether the Readiness Gate passes or fails them is asserted later against
// expected-gate.yaml (P1-21).

const ROOT = new URL("./directory-search/", import.meta.url);
const VERSIONS = ["as-found", "resolved"] as const;
type Version = (typeof VERSIONS)[number];

const ExpectedGate = z.object({
  as_found: z.object({
    ok: z.literal(false),
    failureCount: z.number().int(),
    countsByRule: z.record(z.string(), z.number().int()),
    failures: z.array(z.object({ rule: z.string(), itemId: z.string(), reason: z.string() })),
  }),
  resolved: z.object({ ok: z.literal(true), failureCount: z.literal(0) }),
});

function read(path: string): string {
  return readFileSync(new URL(path, ROOT), "utf8");
}

function loadContract(version: Version): Contract {
  const result = loadYaml(read(`${version}/contract.yaml`), Contract, `${version}/contract.yaml`);
  if (!result.ok) throw new Error(`${version} does not parse: ${JSON.stringify(result.errors)}`);
  return result.value;
}

function loadDecisions(version: Version): Decision[] {
  const dir = new URL(`${version}/decisions/`, ROOT);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((file) => {
    const result = loadYaml(readFileSync(new URL(file, dir), "utf8"), Decision, file);
    if (!result.ok) throw new Error(`${file}: ${JSON.stringify(result.errors)}`);
    return result.value;
  });
}

function loadExpectedGate(): z.infer<typeof ExpectedGate> {
  const result = loadYaml(read("expected-gate.yaml"), ExpectedGate, "expected-gate.yaml");
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.value;
}

/** Every `id` string anywhere in the Contract (Requirements, ACs, Fields, Messages, …). */
function collectIds(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node) collectIds(item, found);
  } else if (node !== null && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (key === "id" && typeof value === "string") found.add(value);
      else collectIds(value, found);
    }
  }
  return found;
}

describe("Fixture A directory-search: schema validity", () => {
  test.each(VERSIONS)("%s/contract.yaml parses as a Contract", (version) => {
    // Act
    const result = loadYaml(read(`${version}/contract.yaml`), Contract, version);

    // Assert
    expect(result.ok).toBe(true);
  });

  test.each(VERSIONS)("every %s Decision parses and its file name equals its id", (version) => {
    // Arrange
    const dir = new URL(`${version}/decisions/`, ROOT);
    const files = existsSync(dir) ? readdirSync(dir) : [];

    // Act
    const names = loadDecisions(version).map((decision) => `${decision.id}.yaml`);

    // Assert
    expect(names.sort()).toEqual(files.sort());
  });

  test("resolved has Decisions and every one is fixture-only", () => {
    // Act
    const decisions = loadDecisions("resolved");

    // Assert
    expect(decisions.length).toBeGreaterThan(0);
    expect(decisions.every((d) => d.why.startsWith("[fixture-only]"))).toBe(true);
  });
});

describe("Fixture A directory-search: references", () => {
  test.each(VERSIONS)("every relatesTo ID in %s exists in that Contract", (version) => {
    // Arrange
    const contract = loadContract(version);
    const known = collectIds(contract);
    const fromQuestions = contract.openQuestions.flatMap((q) =>
      (q.relatesTo ?? []).map((id) => `${q.id} -> ${id}`),
    );
    const fromDecisions = loadDecisions(version).flatMap((d) =>
      (d.relatesTo ?? []).map((id) => `${d.id} -> ${id}`),
    );

    // Act
    const dangling = [...fromQuestions, ...fromDecisions].filter(
      (edge) => !known.has(edge.split(" -> ")[1] ?? ""),
    );

    // Assert
    expect(dangling).toEqual([]);
  });

  test("every Open Question in resolved is resolved by a Decision that lists it in resolves", () => {
    // Arrange
    const contract = loadContract("resolved");
    const decisions = new Map(loadDecisions("resolved").map((d) => [d.id, d]));

    // Act
    const broken = contract.openQuestions
      .filter((q) => {
        const decision = q.resolvedBy ? decisions.get(q.resolvedBy) : undefined;
        return decision === undefined || !(decision.resolves ?? []).includes(q.id);
      })
      .map((q) => q.id);

    // Assert
    expect(broken).toEqual([]);
  });

  test("every Open Question a resolved Decision resolves exists and points back at it", () => {
    // Arrange
    const contract = loadContract("resolved");
    const questions = new Map(contract.openQuestions.map((q) => [q.id, q]));

    // Act
    const broken = loadDecisions("resolved").flatMap((d) =>
      (d.resolves ?? []).filter((id) => questions.get(id)?.resolvedBy !== d.id),
    );

    // Assert
    expect(broken).toEqual([]);
  });
});

describe("Fixture A directory-search: expected-gate.yaml", () => {
  test("every itemId it lists exists in as-found", () => {
    // Arrange
    const known = collectIds(loadContract("as-found"));

    // Act
    const missing = loadExpectedGate()
      .as_found.failures.map((failure) => failure.itemId)
      .filter((itemId) => !known.has(itemId));

    // Assert
    expect(missing).toEqual([]);
  });

  test("failureCount equals the number of rows", () => {
    // Act
    const { failureCount, failures } = loadExpectedGate().as_found;

    // Assert
    expect(failureCount).toBe(failures.length);
  });

  test("countsByRule equals the per-rule tally of the rows", () => {
    // Arrange
    const { countsByRule, failures } = loadExpectedGate().as_found;
    const tally: Record<string, number> = {};
    for (const failure of failures) tally[failure.rule] = (tally[failure.rule] ?? 0) + 1;

    // Assert
    expect(countsByRule).toEqual(tally);
  });

  test("lists no row twice", () => {
    // Arrange
    const keys = loadExpectedGate().as_found.failures.map((f) => `${f.rule} ${f.itemId}`);

    // Assert
    expect(new Set(keys).size).toBe(keys.length);
  });
});
