import { describe, expect, test } from "vitest";
import {
  buildDevSyncPlan,
  buildTesterPrPlan,
  buildTesterSyncPlan,
  isDerivedArgumentSafe,
  planText,
  unsafeArguments,
} from "../../src/plan/git-plan.ts";
import type { TesterPrPlanInput } from "../../src/plan/git-plan.ts";
import { HandoffPlan } from "../../src/schemas/handoff-plan.ts";

// Phase 6 plans: the Tester sync plan on tester/<feature> and the Tester PR plan. Pure.

const F = "alpha";
const DIR = `.continuum/features/${F}`;
const DEF = "DEF-20261201-a1b2";
const ESC = "ESC-20261201-c3d4";

const input = (over: Partial<TesterPrPlanInput> = {}): TesterPrPlanInput => ({
  feature: F,
  testerDir: "tests/continuum/",
  files: [
    `${DIR}/test-spec.yaml`,
    `${DIR}/state/tester.yaml`,
    `${DIR}/test-runs/RUN-20261201-e5f6.yaml`,
    `${DIR}/defects/${DEF}.yaml`,
    `${DIR}/escalations/${ESC}.yaml`,
    "tests/continuum/booking.spec.ts",
  ],
  records: [
    { kind: "defect", id: DEF, ownerRole: "DEV", file: `${DIR}/defects/${DEF}.yaml` },
    { kind: "escalation", id: ESC, ownerRole: "BA", file: `${DIR}/escalations/${ESC}.yaml` },
  ],
  gitDir: ".git",
  ...over,
});

function plan(over: Partial<TesterPrPlanInput> = {}) {
  const built = buildTesterPrPlan(input(over));
  if ("unsafe" in built) throw new Error(`unsafe: ${built.unsafe.join(", ")}`);
  return built;
}
const unsafeOf = (over: Partial<TesterPrPlanInput>) => {
  const built = buildTesterPrPlan(input(over));
  return "unsafe" in built ? built.unsafe : [];
};

describe("Tester sync plan", () => {
  test("is the DEV sync plan's steps on tester/<feature>, byte for byte golden", () => {
    expect(JSON.stringify(buildTesterSyncPlan(F), null, 2)).toBe(
      JSON.stringify(
        {
          schemaVersion: 1,
          kind: "tester-sync",
          feature: "alpha",
          branch: "tester/alpha",
          steps: [
            {
              id: "fetch",
              argv: [
                "git",
                "-c",
                "credential.helper=",
                "-c",
                "credential.helper=!gh auth git-credential",
                "fetch",
                "origin",
              ],
            },
            {
              id: "branch",
              argv: ["git", "switch", "tester/alpha"],
              ifFails: ["git", "switch", "-c", "tester/alpha", "--no-track", "origin/HEAD"],
            },
            { id: "merge", argv: ["git", "merge", "--no-edit", "origin/HEAD"] },
          ],
        },
        null,
        2,
      ),
    );
  });

  test("shares its steps with the DEV plan except for the branch", () => {
    const dev = JSON.stringify(buildDevSyncPlan(F).steps).replaceAll("dev/alpha", "tester/alpha");

    expect(JSON.stringify(buildTesterSyncPlan(F).steps)).toBe(dev);
  });

  test("is identical across runs, and every argv element passes the character test", () => {
    expect(JSON.stringify(buildTesterSyncPlan(F))).toBe(JSON.stringify(buildTesterSyncPlan(F)));
    expect(unsafeArguments(buildTesterSyncPlan(F))).toEqual([]);
  });

  test("planText lists one line per step", () => {
    expect(planText(buildTesterSyncPlan(F)).split("\n").filter(Boolean)).toHaveLength(3);
  });
});

describe("Tester PR plan", () => {
  test("switches to tester/<feature>, stages the sorted files, commits, pushes, opens the PR", () => {
    const p = plan();

    expect(p).toMatchObject({ kind: "tester-pr", feature: F, branch: "tester/alpha" });
    expect(p.steps.map((s) => s.id)).toEqual(["branch", "stage", "commit", "push", "auth", "pr"]);
    expect(p.steps[0]).toEqual({
      id: "branch",
      argv: ["git", "switch", "tester/alpha"],
      ifFails: ["git", "switch", "-c", "tester/alpha"],
    });
    expect(p.steps[1]?.argv).toEqual(["git", "add", "--", ...[...p.files]]);
    expect([...p.files]).toEqual([...p.files].sort());
    expect(p.steps[3]?.argv.slice(-3)).toEqual(["push", "origin", "tester/alpha"]);
    expect(p.steps[5]?.argv.slice(0, 5)).toEqual(["gh", "pr", "create", "--head", "tester/alpha"]);
  });

  test("message files are written by the CLI and hold only the feature and IDs", () => {
    const p = plan();

    expect(p.messageFiles.commit).toEqual({
      path: ".git/continuum/commit-message.txt",
      text: "test: record Tester work on alpha\n",
      written: true,
    });
    expect(p.messageFiles.pullRequest.path).toBe(".git/continuum/pr-body.md");
    expect(p.messageFiles.pullRequest.written).toBe(true);
    expect(p.messageFiles.pullRequest.text).toContain(DEF);
    expect(p.messageFiles.pullRequest.text).toContain(ESC);
  });

  test("one Jira op per record, sorted by ID, in the Phase 4 shape", () => {
    const p = plan();

    expect(p.ops).toEqual([
      {
        id: `defect-${DEF.toLowerCase()}`,
        op: "jira.issue.upsert",
        args: {
          recordKind: "defect",
          recordId: DEF,
          file: `${DIR}/defects/${DEF}.yaml`,
          ownerRole: "DEV",
        },
        ifFails: "continue",
      },
      {
        id: `escalation-${ESC.toLowerCase()}`,
        op: "jira.issue.upsert",
        args: {
          recordKind: "escalation",
          recordId: ESC,
          file: `${DIR}/escalations/${ESC}.yaml`,
          ownerRole: "BA",
        },
        ifFails: "continue",
      },
    ]);
    const parsed = HandoffPlan.safeParse({
      schemaVersion: 1,
      kind: "handoff",
      feature: F,
      version: "v1",
      steps: p.ops,
    });
    expect(parsed.success).toBe(true);
  });

  test("no records means no ops, and a plan with no files is still a plan", () => {
    expect(plan({ records: [] }).ops).toEqual([]);
    expect(plan({ files: [], records: [] }).files).toEqual([]);
  });

  test("is identical across runs, even when the inputs come in another order", () => {
    const a = JSON.stringify(plan());
    const b = JSON.stringify(
      plan({ files: [...input().files].reverse(), records: [...input().records].reverse() }),
    );

    expect(b).toBe(a);
    expect(unsafeArguments(plan())).toEqual([]);
  });

  test("every argv element passes the character test", () => {
    const p = plan();
    const all = p.steps.flatMap((s) => [...s.argv, ...(s.skipIf ?? []), ...(s.ifFails ?? [])]);

    expect(all.filter((e) => e.startsWith("credential.helper=!gh")).length).toBeGreaterThan(0);
    expect(unsafeArguments(p)).toEqual([]);
  });

  test("never stages a path outside the feature's Tester-owned paths and the Tester folder", () => {
    const bad = [
      "src/app.ts",
      `${DIR}/contract/v1.yaml`,
      `${DIR}/requirements.yaml`,
      `${DIR}/state/dev.yaml`,
      `${DIR}/dev/plan.yaml`,
      `${DIR}/decisions/DEC-20261201-9f9f.yaml`,
      ".continuum/features/beta/test-spec.yaml",
      ".continuum/config.yaml",
      ".continuum/.work/test-spec.yaml",
      "tests/other/x.ts",
      "tests/continuum-evil/x.ts",
      "README.md",
    ];
    for (const file of bad) {
      expect(unsafeOf({ files: [file], records: [] }), file).toEqual([file]);
    }
  });

  test("refuses a path with a dot-dot segment, a leading dash or an unsafe character", () => {
    for (const file of [
      "tests/continuum/../../src/a.ts",
      `${DIR}/test-runs/../../../x`,
      "-tests/continuum/a.ts",
      "tests/continuum/a b.ts",
      "tests/continuum/a;b.ts",
    ]) {
      expect(unsafeOf({ files: [file], records: [] }), file).toContain(file);
    }
  });

  test("refuses a record whose file is outside the feature folder", () => {
    const record = {
      kind: "defect" as const,
      id: DEF,
      ownerRole: "DEV" as const,
      file: ".continuum/features/beta/defects/x.yaml",
    };

    expect(unsafeOf({ records: [record] })).toContain(record.file);
  });

  test("a Tester folder with a dot-dot segment or an unsafe name refuses every folder path", () => {
    expect(
      unsafeOf({ testerDir: "../outside", files: ["../outside/a.ts"], records: [] }),
    ).not.toEqual([]);
    expect(
      unsafeOf({ testerDir: "tests/a b", files: ["tests/a b/x.ts"], records: [] }),
    ).not.toEqual([]);
    expect(unsafeOf({ testerDir: "/abs", files: ["/abs/x.ts"], records: [] })).not.toEqual([]);
  });

  test("a custom Tester folder is honoured, without or with a trailing slash", () => {
    for (const testerDir of ["e2e/continuum", "e2e/continuum/"]) {
      const p = plan({ testerDir, files: ["e2e/continuum/a.spec.ts"], records: [] });

      expect([...p.files]).toEqual(["e2e/continuum/a.spec.ts"]);
    }
  });

  test("a feature name that is not safe is refused", () => {
    expect(isDerivedArgumentSafe("tester/alpha")).toBe(true);
    expect(unsafeOf({ feature: "al pha", files: [], records: [] }).length).toBeGreaterThan(0);
  });

  test("planText lists the written files, one line per step and one per Jira op", () => {
    const lines = planText(plan()).split("\n").filter(Boolean);

    expect(lines.filter((l) => l.startsWith("  written by continuum:"))).toHaveLength(2);
    expect(lines.filter((l) => l.startsWith("  jira:"))).toHaveLength(2);
    expect(lines).toHaveLength(2 + 6 + 2);
  });
});
