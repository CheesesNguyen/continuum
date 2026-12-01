// The config-lock check runs real git, so this test file may spawn it (CLI-01 keeps src/ clean).
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  buildDevEscalationPlan,
  buildDevSyncPlan,
  buildEscalationAnswerPlan,
  buildSyncPlan,
  isSafeArgument,
  planText,
  unsafeArguments,
} from "../../src/plan/git-plan.ts";
import type { DevEscalationPlanInput, EscalationAnswerPlanInput } from "../../src/plan/git-plan.ts";
import type { GitPlanStep } from "../../src/schemas/git-plan.ts";
import { HandoffPlan } from "../../src/schemas/handoff-plan.ts";

// Phase 5 plans: the DEV sync plan on dev/<feature>, the DEV escalation plan and the BA
// escalation-answer plan. Pure: no repo, no clock. Goldens are byte for byte.

const F = "alpha";
const ESC = "ESC-20261201-a1b2";
const ESC2 = "ESC-20261201-c3d4";
const DIR = `.continuum/features/${F}`;

const devInput = (over: Partial<DevEscalationPlanInput> = {}): DevEscalationPlanInput => ({
  feature: F,
  escalations: [{ id: ESC, ownerRole: "BA", file: `${DIR}/escalations/${ESC}.yaml` }],
  files: [`${DIR}/state/dev.yaml`, `${DIR}/escalations/${ESC}.yaml`],
  gitDir: ".git",
  ...over,
});

const answerInput = (over: Partial<EscalationAnswerPlanInput> = {}): EscalationAnswerPlanInput => ({
  feature: F,
  answers: [ESC],
  files: [`${DIR}/decisions/DEC-20261201-9f9f.yaml`],
  gitDir: ".git",
  ...over,
});

function devPlan(over: Partial<DevEscalationPlanInput> = {}) {
  const plan = buildDevEscalationPlan(devInput(over));
  if ("unsafe" in plan) throw new Error(`unsafe: ${plan.unsafe.join(", ")}`);
  return plan;
}
function answerPlan(over: Partial<EscalationAnswerPlanInput> = {}) {
  const plan = buildEscalationAnswerPlan(answerInput(over));
  if ("unsafe" in plan) throw new Error(`unsafe: ${plan.unsafe.join(", ")}`);
  return plan;
}

const elementsOf = (steps: readonly GitPlanStep[]) =>
  steps.flatMap((s) => [...s.argv, ...(s.skipIf ?? []), ...(s.ifFails ?? [])]);

describe("DEV sync plan", () => {
  test("is the BA sync plan's steps on dev/<feature>, byte for byte golden", () => {
    const plan = buildDevSyncPlan(F);

    expect(JSON.stringify(plan, null, 2)).toBe(
      JSON.stringify(
        {
          schemaVersion: 1,
          kind: "dev-sync",
          feature: "alpha",
          branch: "dev/alpha",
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
              argv: ["git", "switch", "dev/alpha"],
              ifFails: ["git", "switch", "-c", "dev/alpha", "--no-track", "origin/HEAD"],
            },
            { id: "merge", argv: ["git", "merge", "--no-edit", "origin/HEAD"] },
          ],
        },
        null,
        2,
      ),
    );
  });

  test("shares its steps with the BA plan except for the branch", () => {
    const ba = JSON.stringify(buildSyncPlan(F).steps).replaceAll("ba/alpha", "dev/alpha");

    expect(JSON.stringify(buildDevSyncPlan(F).steps)).toBe(ba);
  });

  test("is identical across runs, and every argv element passes the character test", () => {
    expect(JSON.stringify(buildDevSyncPlan(F))).toBe(JSON.stringify(buildDevSyncPlan(F)));
    expect(unsafeArguments(buildDevSyncPlan(F))).toEqual([]);
  });

  test("creates the branch untracked, so no step writes .git/config", () => {
    const argv = elementsOf(buildDevSyncPlan(F).steps);

    expect(argv).toContain("--no-track");
    expect(argv).not.toContain("--set-upstream");
    expect(argv).not.toContain("--track");
    expect(argv).not.toContain("config");
  });

  test("planText lists one line per step", () => {
    expect(planText(buildDevSyncPlan(F)).split("\n").filter(Boolean)).toHaveLength(3);
  });
});

describe("DEV escalation plan", () => {
  test("commits only the feature's files on dev/<feature> and pushes it", () => {
    const plan = devPlan();

    expect(plan).toMatchObject({ kind: "dev-escalation", feature: F, branch: "dev/alpha" });
    expect(plan.steps.map((s) => s.id)).toEqual(["branch", "stage", "commit", "push"]);
    expect(plan.steps[0]?.argv).toEqual(["git", "switch", "dev/alpha"]);
    expect(plan.steps[1]?.argv).toEqual([
      "git",
      "add",
      "--",
      `${DIR}/escalations/${ESC}.yaml`,
      `${DIR}/state/dev.yaml`,
    ]);
    expect(plan.steps[3]?.argv.slice(-3)).toEqual(["push", "origin", "dev/alpha"]);
  });

  test("the Jira op has the Phase 4 shape and parses as a handoff step", () => {
    const plan = devPlan();

    expect(plan.ops).toEqual([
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
      steps: plan.ops,
    });
    expect(parsed.success).toBe(true);
  });

  test("one op per Escalation, sorted by ID, with each owner Role", () => {
    const plan = devPlan({
      escalations: [
        { id: ESC2, ownerRole: "Tester", file: `${DIR}/escalations/${ESC2}.yaml` },
        { id: ESC, ownerRole: "BA", file: `${DIR}/escalations/${ESC}.yaml` },
      ],
    });

    expect(plan.ops.map((o) => [o.args.recordId, o.args.ownerRole])).toEqual([
      [ESC, "BA"],
      [ESC2, "Tester"],
    ]);
  });

  test("the commit message file holds only the feature and IDs and is written by the CLI", () => {
    const plan = devPlan();

    expect(plan.messageFiles.commit).toEqual({
      path: ".git/continuum/commit-message.txt",
      text: `docs: escalate alpha (${ESC})\n`,
      written: true,
    });
    expect(plan.steps[2]).toEqual({
      id: "commit",
      skipIf: ["git", "diff", "--cached", "--quiet"],
      argv: ["git", "commit", "-F", ".git/continuum/commit-message.txt"],
    });
  });

  test("is identical across runs, even when the inputs come in another order", () => {
    const a = JSON.stringify(devPlan());
    const b = JSON.stringify(
      devPlan({ files: [`${DIR}/escalations/${ESC}.yaml`, `${DIR}/state/dev.yaml`] }),
    );

    expect(b).toBe(a);
    expect(planText(devPlan())).toBe(planText(devPlan()));
  });

  test("every argv element passes the character test", () => {
    const plan = devPlan();

    expect(unsafeArguments(plan)).toEqual([]);
    expect(elementsOf(plan.steps).every(isSafeArgument)).toBe(true);
  });

  test("planText ends with the Jira ops", () => {
    expect(planText(devPlan())).toContain(`jira: jira.issue.upsert ${ESC} (owner BA`);
  });

  test.each([
    ["another feature's path", ".continuum/features/beta/state/dev.yaml"],
    ["a source file", "src/app.ts"],
    ["the work folder", ".continuum/.work/decision-draft.yaml"],
    ["a parent segment", `${DIR}/../beta/state/dev.yaml`],
    ["a leading dash", "--force"],
    ["a space", `${DIR}/state/dev file.yaml`],
    ["the config", ".continuum/config.yaml"],
  ])("refuses %s and emits no plan", (_name, file) => {
    expect(buildDevEscalationPlan(devInput({ files: [file] }))).toEqual({ unsafe: [file] });
  });

  test("refuses an Escalation file outside the feature folder", () => {
    const result = buildDevEscalationPlan(
      devInput({ escalations: [{ id: ESC, ownerRole: "BA", file: "src/x.ts" }] }),
    );

    expect(result).toEqual({ unsafe: ["src/x.ts"] });
  });

  test("refuses a hostile git dir", () => {
    expect("unsafe" in buildDevEscalationPlan(devInput({ gitDir: ".git; rm -rf ~" }))).toBe(true);
  });
});

describe("BA escalation-answer plan", () => {
  test("is a publish-style plan on ba/<feature> that stages only the Decision", () => {
    const plan = answerPlan();

    expect(plan).toMatchObject({
      kind: "escalation-answer",
      feature: F,
      branch: "ba/alpha",
      answers: [ESC],
    });
    expect(plan.steps.map((s) => s.id)).toEqual([
      "branch",
      "stage",
      "commit",
      "push",
      "auth",
      "pr",
    ]);
    expect(plan.steps[1]?.argv).toEqual([
      "git",
      "add",
      "--",
      `${DIR}/decisions/DEC-20261201-9f9f.yaml`,
    ]);
    expect(plan.steps[0]).toEqual({
      id: "branch",
      argv: ["git", "switch", "ba/alpha"],
      ifFails: ["git", "switch", "-c", "ba/alpha"],
    });
  });

  test("the commit message and pull request body hold only IDs, as a golden", () => {
    const plan = answerPlan({ answers: [ESC2, ESC] });

    expect(plan.messageFiles.commit.text).toBe(`docs: answer ${ESC}, ${ESC2} on alpha\n`);
    expect(plan.messageFiles.pullRequest.text).toBe(
      [
        "Answers Escalations raised on `dev/alpha`.",
        "",
        `- ${ESC}`,
        `- ${ESC2}`,
        "",
        "This pull request holds a Decision only. The DEV resumes with `continuum dev resume` once it is merged.",
        "",
      ].join("\n"),
    );
    expect(plan.steps[5]?.argv).toContain("alpha/escalation-answer");
  });

  test("the body for one Escalation uses the singular", () => {
    expect(answerPlan().messageFiles.pullRequest.text).toContain("Answers an Escalation raised");
  });

  test("is identical across runs and every argv element passes the character test", () => {
    expect(JSON.stringify(answerPlan())).toBe(JSON.stringify(answerPlan()));
    expect(unsafeArguments(answerPlan())).toEqual([]);
  });

  test("planText writes both message files first", () => {
    expect(planText(answerPlan())).toMatch(/^ {2}written by continuum: \.git\/continuum\//);
  });

  test.each([
    ["another feature", ".continuum/features/beta/decisions/DEC-20261201-9f9f.yaml"],
    ["a source file", "src/app.ts"],
    ["the work folder", ".continuum/.work/decision-draft.yaml"],
    ["a parent segment", `${DIR}/../x.yaml`],
  ])("refuses %s", (_name, file) => {
    expect(buildEscalationAnswerPlan(answerInput({ files: [file] }))).toEqual({ unsafe: [file] });
  });

  test("refuses a malformed Escalation ID", () => {
    const result = buildEscalationAnswerPlan(answerInput({ answers: ["ESC 1; id"] }));

    expect("unsafe" in result).toBe(true);
  });
});

describe("plans never write .git/config (D31)", () => {
  const made: string[] = [];
  afterEach(async () => {
    for (const dir of made.splice(0)) {
      await chmod(join(dir, "c", ".git", "config"), 0o644).catch(() => undefined);
      await rm(dir, { recursive: true, force: true });
    }
  });
  const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  const git = (dir: string, args: readonly string[]) => {
    try {
      const out = execFileSync("git", args, {
        cwd: dir,
        env: ENV,
        encoding: "utf8",
        stdio: "pipe",
      });
      return { code: 0, out };
    } catch (error) {
      const e = error as { status?: number; stderr?: string };
      return { code: e.status ?? 1, out: e.stderr ?? "" };
    }
  };
  const must = (dir: string, ...args: string[]) => {
    const r = git(dir, args);
    if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.out}`);
  };
  /** Drops git's leading `-c k=v` options (the gh credential helper): the remote is local. */
  const local = (argv: readonly string[]) => {
    let i = 1;
    while (argv[i] === "-c") i += 2;
    return argv.slice(i);
  };

  test("the DEV sync and escalation plans run with the config locked", async () => {
    // Arrange: a bare remote, a clone, and a `.git/config` that cannot be written
    const base = await mkdtemp(join(tmpdir(), "continuum-dev-"));
    made.push(base);
    must(base, "init", "-q", "--bare", "-b", "main", "remote.git");
    must(base, "clone", "-q", "remote.git", "c");
    const dir = join(base, "c");
    must(dir, "config", "user.email", "t@example.invalid");
    must(dir, "config", "user.name", "t");
    await writeFile(join(dir, "README.md"), "x\n");
    must(dir, "add", "README.md");
    must(dir, "commit", "-qm", "1");
    must(dir, "push", "-q", "origin", "main");
    must(dir, "remote", "set-head", "origin", "-a");
    const configPath = join(dir, ".git", "config");
    const before = await readFile(configPath, "utf8");
    await chmod(configPath, 0o444);
    await writeFile(join(dir, ".git", "config.lock"), "");
    const failures: string[] = [];
    const run = (steps: readonly GitPlanStep[]) => {
      for (const step of steps) {
        if (step.skipIf !== undefined && git(dir, local(step.skipIf)).code === 0) continue;
        let result = git(dir, local(step.argv));
        if (result.code !== 0 && step.ifFails !== undefined) {
          result = git(dir, local(step.ifFails));
        }
        if (result.code !== 0) failures.push(`${step.id}: ${result.out.trim()}`);
      }
    };

    // Act: sync, write the files an Escalation commit holds, run the escalation steps
    run(buildDevSyncPlan(F).steps);
    await mkdir(join(dir, DIR, "escalations"), { recursive: true });
    await mkdir(join(dir, DIR, "state"), { recursive: true });
    await mkdir(join(dir, ".git", "continuum"), { recursive: true });
    await writeFile(join(dir, DIR, "escalations", `${ESC}.yaml`), "id: x\n");
    await writeFile(join(dir, DIR, "state", "dev.yaml"), "step: escalated\n");
    const plan = devPlan();
    await writeFile(join(dir, plan.messageFiles.commit.path), plan.messageFiles.commit.text);
    run(plan.steps);

    // Assert
    expect(failures).toEqual([]);
    expect(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]).out.trim()).toBe("dev/alpha");
    expect(git(dir, ["ls-remote", "--heads", "origin", "dev/alpha"]).out).toContain(
      "refs/heads/dev/alpha",
    );
    const committed = git(dir, ["show", "--name-only", "--format=", "HEAD"]).out.trim().split("\n");
    expect(committed.sort()).toEqual([`${DIR}/escalations/${ESC}.yaml`, `${DIR}/state/dev.yaml`]);
    expect(await readFile(configPath, "utf8")).toBe(before);
  });
});
