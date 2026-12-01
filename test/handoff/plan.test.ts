import { describe, expect, test } from "vitest";
import { buildHandoffPlan, defectOwner, handoffPlanText } from "../../src/handoff/plan.ts";
import type { HandoffInput } from "../../src/handoff/plan.ts";
import { outOfScope, parseChangedPaths } from "../../src/handoff/scope.ts";
import { HandoffPlan } from "../../src/schemas/handoff-plan.ts";

// The pure handoff plan builder and the PR scope check (P4-14, HND-01, HND-02).

const BASE: HandoffInput = {
  feature: "checkout",
  version: "v2",
  readyTransition: "Ready for Dev",
  jiraIssue: "PAY-101",
  escalations: [
    {
      id: "ESC-20261129-a1b2",
      file: ".continuum/features/checkout/escalations/ESC-20261129-a1b2.yaml",
      ownerRole: "BA",
    },
  ],
  defects: [
    {
      id: "DEF-20261129-c3d4",
      file: ".continuum/features/checkout/defects/DEF-20261129-c3d4.yaml",
      ownerRole: "DEV",
    },
  ],
};

function planOf(input: HandoffInput): HandoffPlan {
  const plan = buildHandoffPlan(input);
  if ("unsafe" in plan) throw new Error("unexpected unsafe");
  return plan;
}

describe("buildHandoffPlan", () => {
  test("has git.merge-auto and a jira.transition op by name from config", () => {
    // Act
    const plan = planOf({ ...BASE, pullRequest: "42" });

    // Assert
    expect(HandoffPlan.safeParse(plan).success).toBe(true);
    expect(plan.steps[0]).toEqual({
      id: "merge",
      op: "git.merge-auto",
      argv: ["gh", "pr", "merge", "42", "--auto", "--merge"],
    });
    expect(plan.steps[1]).toEqual({
      id: "transition",
      op: "jira.transition",
      args: { issueKey: "PAY-101", transition: "Ready for Dev" },
      ifFails: "continue",
    });
  });

  test("open Escalations and Defects become jira.issue.upsert ops assigned by ownerRole", () => {
    // Act
    const plan = planOf(BASE);

    // Assert
    const upserts = plan.steps.filter((step) => step.op === "jira.issue.upsert");
    expect(upserts.map((s) => [s.id, "args" in s ? s.args : null])).toEqual([
      [
        "escalation-esc-20261129-a1b2",
        expect.objectContaining({
          recordKind: "escalation",
          ownerRole: "BA",
          parentKey: "PAY-101",
        }),
      ],
      [
        "defect-def-20261129-c3d4",
        expect.objectContaining({ recordKind: "defect", ownerRole: "DEV", projectKey: "PAY" }),
      ],
    ]);
  });

  test("leaves out the transition when the story or the config name is missing", () => {
    // Act
    const noStory = planOf({ ...BASE, jiraIssue: undefined });
    const noName = planOf({ ...BASE, readyTransition: undefined });

    // Assert
    expect(noStory.steps.some((s) => s.op === "jira.transition")).toBe(false);
    expect(noName.steps.some((s) => s.op === "jira.transition")).toBe(false);
    expect(noStory.steps[0]?.op).toBe("git.merge-auto");
  });

  test("is deterministic and reads as one line per step", () => {
    // Act
    const text = handoffPlanText(planOf(BASE));

    // Assert
    expect(text).toBe(handoffPlanText(planOf(BASE)));
    expect(text.split("\n").filter(Boolean)).toHaveLength(4);
    expect(text).toContain("merge: git.merge-auto gh pr merge --auto --merge");
  });

  test.each([
    ["a pull request that is not a number", { pullRequest: "4; rm" }],
    ["a transition with a quote", { readyTransition: 'Ready "now"' }],
    ["a transition that starts with a dash", { readyTransition: "-x" }],
  ])("refuses %s and emits no plan", (_name, change) => {
    // Act
    const result = buildHandoffPlan({ ...BASE, ...change });

    // Assert
    expect("unsafe" in result).toBe(true);
  });
});

describe("defectOwner", () => {
  test("routes by classification", () => {
    expect(defectOwner("code-fault")).toBe("DEV");
    expect(defectOwner("requirement-gap")).toBe("BA");
    expect(defectOwner("wrong-test")).toBe("Tester");
  });
});

describe("outOfScope", () => {
  test("accepts only paths under .continuum/", () => {
    expect(outOfScope([".continuum/features/a/contract.yaml", ".continuum/config.yaml"])).toEqual(
      [],
    );
  });

  test.each([
    ["src/x.ts"],
    [".continuumx/a.yaml"],
    [".continuum/"],
    [".continuum/../src/x.ts"],
    [".continuum\\a.yaml"],
    ["./.continuum/a.yaml"],
  ])("flags %s", (path) => {
    expect(outOfScope([path])).toEqual([path]);
  });

  test("lists each outside path once, sorted", () => {
    expect(outOfScope(["b.md", "a.md", "b.md", ".continuum/x.yaml"])).toEqual(["a.md", "b.md"]);
  });
});

describe("parseChangedPaths", () => {
  test("reads one path per plain line", () => {
    expect(parseChangedPaths("a.md\r\n\n.continuum/b.yaml\n")).toEqual([
      "a.md",
      ".continuum/b.yaml",
    ]);
  });

  test("reads both paths of a rename or copy in name-status output", () => {
    // Arrange: a file moved in from outside .continuum/ shows only its new path without this
    const text = "M\t.continuum/a.yaml\nR100\tsrc/secret.ts\t.continuum/moved.yaml\n";

    // Act
    const paths = parseChangedPaths(text);

    // Assert
    expect(paths).toEqual([".continuum/a.yaml", "src/secret.ts", ".continuum/moved.yaml"]);
    expect(outOfScope(paths)).toEqual(["src/secret.ts"]);
  });

  test("keeps a plain name with a tab whole, so it is out of scope", () => {
    // Arrange: not a status line, so the first field must not be dropped
    const paths = parseChangedPaths(
      "src/x.ts\t.continuum/a.yaml\nM\t.continuum/a.yaml\t.continuum/b.yaml\n",
    );

    // Assert
    expect(paths).toEqual([
      "src/x.ts\t.continuum/a.yaml",
      "M\t.continuum/a.yaml\t.continuum/b.yaml",
    ]);
    expect(outOfScope(paths)).toHaveLength(2);
  });
});
