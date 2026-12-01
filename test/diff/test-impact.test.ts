import { describe, expect, test } from "vitest";
import { testImpact } from "../../src/diff/test-impact.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { AcceptanceCriterion } from "../../src/schemas/ears.ts";
import type { TestCase, TestSpec } from "../../src/schemas/test-spec.ts";

// SC3: a Contract Change flags exactly the test cases linked to changed ACs. Pure.

const ac = (id: string, response = "do it"): AcceptanceCriterion => ({
  id,
  pattern: "ubiquitous",
  response,
  provenance: "stated",
});

const field = (maxLength: number) => ({
  id: "REQ-001.FLD-01",
  name: "Email",
  type: "email" as const,
  mandatory: true,
  limits: { maxLength },
  format: "none",
  default: "none",
  provenance: "stated" as const,
});

const contract = (
  acs1: AcceptanceCriterion[],
  acs2: AcceptanceCriterion[],
  maxLength = 255,
): Contract => ({
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      provenance: "stated",
      fields: [field(maxLength)],
      acceptanceCriteria: acs1,
    },
    { id: "REQ-002", kind: "constraint", provenance: "stated", acceptanceCriteria: acs2 },
  ],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
});

const testCase = (id: string, acs: string[]): TestCase => ({
  id,
  acs,
  kind: "happy",
  title: "A case",
  steps: ["Do it"],
  expected: ["It works"],
  provenance: "stated",
});

const SPEC: TestSpec = {
  schemaVersion: 1,
  feature: "alpha",
  contractVersion: "v1",
  cases: [
    testCase("TC-001", ["REQ-001.AC-01"]),
    testCase("TC-002", ["REQ-001.AC-02"]),
    testCase("TC-003", ["REQ-001.AC-03"]),
    testCase("TC-004", ["REQ-002.AC-01", "REQ-001.AC-01"]),
    testCase("TC-005", ["REQ-002.AC-01"]),
  ],
};

const inferred = (id: string): AcceptanceCriterion => ({ ...ac(id), provenance: "ai-inferred" });
const confirmed = (id: string): AcceptanceCriterion => ({ ...ac(id), provenance: "confirmed" });

// v1 → v2: AC-01 modified, AC-02 removed, AC-03 confirmed only, REQ-002.AC-02 added, the Field
// changed.
const V1 = contract(
  [ac("REQ-001.AC-01"), ac("REQ-001.AC-02"), inferred("REQ-001.AC-03")],
  [ac("REQ-002.AC-01")],
);
const V2 = contract(
  [ac("REQ-001.AC-01", "do it faster"), confirmed("REQ-001.AC-03")],
  [ac("REQ-002.AC-01"), ac("REQ-002.AC-02")],
  320,
);

describe("testImpact (SC3)", () => {
  test("golden: flags exactly the cases of the modified and the removed AC", () => {
    expect(testImpact(SPEC, V1, V2)).toEqual({
      flagged: [
        {
          id: "TC-001",
          acs: [{ ac: "REQ-001.AC-01", change: "modified", aspects: ["response"] }],
        },
        { id: "TC-002", acs: [{ ac: "REQ-001.AC-02", change: "removed", aspects: [] }] },
        {
          id: "TC-004",
          acs: [{ ac: "REQ-001.AC-01", change: "modified", aspects: ["response"] }],
        },
      ],
      uncovered: ["REQ-002.AC-02"],
    });
  });

  test("the same version flags nothing and lists no uncovered AC when all are covered", () => {
    expect(testImpact(SPEC, V1, V1)).toEqual({ flagged: [], uncovered: [] });
  });

  test("a confirmation together with another edit is a change", () => {
    const v2 = contract(
      [ac("REQ-001.AC-01"), ac("REQ-001.AC-02"), { ...confirmed("REQ-001.AC-03"), response: "x" }],
      [ac("REQ-002.AC-01")],
    );

    expect(testImpact(SPEC, V1, v2).flagged).toEqual([
      {
        id: "TC-003",
        acs: [{ ac: "REQ-001.AC-03", change: "modified", aspects: ["response", "provenance"] }],
      },
    ]);
  });

  test("any other provenance move is a change", () => {
    const v2 = contract(
      [ac("REQ-001.AC-01"), ac("REQ-001.AC-02"), ac("REQ-001.AC-03")],
      [inferred("REQ-002.AC-01")],
    );

    expect(testImpact(SPEC, V1, v2).flagged.map((c) => c.id)).toEqual([
      "TC-003",
      "TC-004",
      "TC-005",
    ]);
  });

  test("does not mutate its inputs", () => {
    const before = JSON.stringify([SPEC, V1, V2]);
    testImpact(SPEC, V1, V2);

    expect(JSON.stringify([SPEC, V1, V2])).toBe(before);
  });
});
