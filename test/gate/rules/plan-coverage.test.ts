import { describe, expect, test } from "vitest";
import { checkPlanCoverage } from "../../../src/gate/rules/plan-coverage.ts";
import type { Contract } from "../../../src/schemas/contract.ts";
import type { DevPlan } from "../../../src/schemas/dev-plan.ts";

// SC7: a plan whose phases leave an AC uncovered is rejected. Pure: a plan and a Contract.

const ac = (id: string) => ({
  id,
  pattern: "ubiquitous" as const,
  response: "do it",
  provenance: "stated" as const,
});

const CONTRACT: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      priority: "P1",
      independentTest: "try it",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-001.AC-01"), ac("REQ-001.AC-02")],
    },
    {
      id: "REQ-002",
      kind: "constraint",
      priority: "P1",
      independentTest: "try it",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-002.AC-01")],
    },
  ],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
};

const ALL = ["REQ-001.AC-01", "REQ-001.AC-02", "REQ-002.AC-01"];

const plan = (phases: ReadonlyArray<{ id: string; acs: readonly string[] }>): DevPlan => ({
  schemaVersion: 1,
  feature: "alpha",
  contractVersion: "v1",
  phases: phases.map((p) => ({ id: p.id, title: `Phase ${p.id}`, acs: [...p.acs] })),
});

const rules = (p: DevPlan) => checkPlanCoverage(p, CONTRACT).map((x) => x.rule);

describe("plan coverage", () => {
  test("a plan that covers every AC once has no problem", () => {
    const problems = checkPlanCoverage(
      plan([
        { id: "P1", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
        { id: "P2", acs: ["REQ-002.AC-01"] },
      ]),
      CONTRACT,
    );

    expect(problems).toEqual([]);
  });

  test("dev/ac-uncovered names each AC that is in no phase, in Contract order", () => {
    const problems = checkPlanCoverage(plan([{ id: "P1", acs: ["REQ-001.AC-02"] }]), CONTRACT);

    expect(problems).toEqual([
      {
        rule: "dev/ac-uncovered",
        itemId: "REQ-001.AC-01",
        message: "REQ-001.AC-01: no phase completes it",
      },
      {
        rule: "dev/ac-uncovered",
        itemId: "REQ-002.AC-01",
        message: "REQ-002.AC-01: no phase completes it",
      },
    ]);
  });

  test("a plan with no phase leaves every AC uncovered", () => {
    expect(rules(plan([]))).toEqual(Array(3).fill("dev/ac-uncovered"));
  });

  test("dev/ac-unknown names an AC the Contract Version does not have", () => {
    const problems = checkPlanCoverage(
      plan([{ id: "P1", acs: [...ALL, "REQ-009.AC-01"] }]),
      CONTRACT,
    );

    expect(problems).toEqual([
      {
        rule: "dev/ac-unknown",
        itemId: "REQ-009.AC-01",
        message: "P1: REQ-009.AC-01 is not in the Contract Version",
      },
    ]);
  });

  test("dev/phase-empty names a phase with no AC", () => {
    const problems = checkPlanCoverage(
      plan([
        { id: "P1", acs: ALL },
        { id: "P2", acs: [] },
      ]),
      CONTRACT,
    );

    expect(problems).toEqual([
      { rule: "dev/phase-empty", itemId: "P2", message: "P2: lists no AC" },
    ]);
  });

  test("dev/phase-duplicate names a phase ID listed twice", () => {
    const problems = checkPlanCoverage(
      plan([
        { id: "P1", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
        { id: "P1", acs: ["REQ-002.AC-01"] },
      ]),
      CONTRACT,
    );

    expect(problems).toEqual([
      { rule: "dev/phase-duplicate", itemId: "P1", message: "P1: phase ID listed twice" },
    ]);
  });

  test("dev/phase-duplicate names an AC listed twice, across phases or inside one", () => {
    const problems = checkPlanCoverage(
      plan([
        { id: "P1", acs: ["REQ-001.AC-01", "REQ-001.AC-02", "REQ-001.AC-02"] },
        { id: "P2", acs: ["REQ-001.AC-01", "REQ-002.AC-01"] },
      ]),
      CONTRACT,
    );

    expect(problems).toEqual([
      {
        rule: "dev/phase-duplicate",
        itemId: "REQ-001.AC-01",
        message: "REQ-001.AC-01: listed twice (P1, P2)",
      },
      {
        rule: "dev/phase-duplicate",
        itemId: "REQ-001.AC-02",
        message: "REQ-001.AC-02: listed twice (P1, P1)",
      },
    ]);
  });

  test("an unknown AC listed in two phases is unknown in each and a duplicate once", () => {
    const found = rules(
      plan([
        { id: "P1", acs: [...ALL, "REQ-009.AC-01"] },
        { id: "P2", acs: ["REQ-009.AC-01"] },
      ]),
    );

    expect(found).toEqual(["dev/phase-duplicate", "dev/ac-unknown", "dev/ac-unknown"]);
  });

  test("one plan can break every rule, and the order is stable", () => {
    const broken = plan([
      { id: "P1", acs: ["REQ-001.AC-01", "REQ-009.AC-01"] },
      { id: "P1", acs: [] },
    ]);

    const first = checkPlanCoverage(broken, CONTRACT);
    const second = checkPlanCoverage(broken, CONTRACT);

    expect(first.map((p) => p.rule)).toEqual([
      "dev/phase-duplicate",
      "dev/phase-empty",
      "dev/ac-unknown",
      "dev/ac-uncovered",
      "dev/ac-uncovered",
    ]);
    expect(second).toEqual(first);
  });

  test("messages hold only IDs: no phase title leaks into a problem", () => {
    const hostile = plan([{ id: "P1", acs: [] }]);
    const [phase] = hostile.phases;
    if (phase === undefined) throw new Error("fixture has a phase");
    const withTitle: DevPlan = { ...hostile, phases: [{ ...phase, title: "$(rm -rf ~) `id`" }] };

    const text = JSON.stringify(checkPlanCoverage(withTitle, CONTRACT));

    expect(text).not.toContain("rm -rf");
  });
});
