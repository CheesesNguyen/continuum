// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real git to prove the
// plans the CLI emits never write `.git/config`, which the Claude Code sandbox denies (D31).
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  buildMergeAbortPlan,
  buildMergeFinishPlan,
  buildPublishPlan,
  buildSyncPlan,
} from "../../src/plan/git-plan.ts";
import type { GitPlan, GitPlanStep } from "../../src/schemas/git-plan.ts";
import { buildVersion } from "../../src/version/publish.ts";

// Every git step of every plan runs in a clone whose `.git/config` cannot be written: the file
// is read-only and `config.lock` already exists, so any config write fails the way the sandbox
// makes it fail. `gh` steps are not run (no network); the credential helper is dropped from
// fetch and push, since the remote is a local bare repo.

const made: string[] = [];
afterEach(async () => {
  for (const dir of made.splice(0)) {
    await chmod(join(dir, "c", ".git", "config"), 0o644).catch(() => undefined);
    await rm(dir, { recursive: true, force: true });
  }
});

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const FEATURE = "alpha";

function git(dir: string, args: readonly string[]): { code: number; out: string } {
  try {
    const out = execFileSync("git", args, { cwd: dir, env: ENV, encoding: "utf8", stdio: "pipe" });
    return { code: 0, out };
  } catch (error) {
    const e = error as { status?: number; stderr?: string };
    return { code: e.status ?? 1, out: e.stderr ?? "" };
  }
}

function must(dir: string, ...args: string[]): void {
  const result = git(dir, args);
  if (result.code !== 0) throw new Error(`git ${args.join(" ")}: ${result.out}`);
}

/** A bare remote with one commit on main, and a clone of it with origin/HEAD set. */
async function clone(): Promise<string> {
  const base = await mkdtemp(join(tmpdir(), "continuum-cfg-"));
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
  return dir;
}

/** Makes `.git/config` unwritable for git: read-only, and its lock file already taken. */
async function lockConfig(dir: string): Promise<string> {
  const path = join(dir, ".git", "config");
  const before = await readFile(path, "utf8");
  await chmod(path, 0o444);
  await writeFile(join(dir, ".git", "config.lock"), "");
  return before;
}

/** Runs a plan's git steps as the skill would (skipIf, argv, ifFails); gh steps are skipped. */
function runPlan(dir: string, plan: GitPlan): string[] {
  const failures: string[] = [];
  // Drop only git's leading `-c <key=value>` options (the gh credential helper): the remote is
  // a local bare repo. A subcommand's own `-c` (as in `switch -c`) is kept.
  const local = (argv: readonly string[]) => {
    let i = 1;
    while (argv[i] === "-c") i += 2;
    return [argv[0] ?? "git", ...argv.slice(i)];
  };
  for (const step of plan.steps as readonly GitPlanStep[]) {
    if (step.argv[0] !== "git") continue;
    if (step.skipIf !== undefined && git(dir, local(step.skipIf).slice(1)).code === 0) continue;
    let result = git(dir, local(step.argv).slice(1));
    if (result.code !== 0 && step.ifFails !== undefined) {
      result = git(dir, local(step.ifFails).slice(1));
    }
    if (result.code !== 0)
      failures.push(`${step.id}: ${result.out.trim().split("\n").pop() ?? ""}`);
  }
  return failures;
}

const VERSION = (() => {
  const built = buildVersion({
    contract: {
      schemaVersion: 1,
      feature: { id: FEATURE, title: "Alpha" },
      requirements: [],
      messages: [],
      supportingMaterial: [],
      openQuestions: [],
    },
    decisions: [],
    history: [],
    readiness: { passed: false, findings: 1 },
    now: new Date("2026-11-30T15:00:00Z"),
  });
  if ("refused" in built) throw new Error("unreachable");
  return built;
})();

describe("plans never write .git/config (D31)", () => {
  test("the sync plan creates ba/<f> from origin/HEAD and merges, with the config locked", async () => {
    // Arrange
    const dir = await clone();
    const before = await lockConfig(dir);

    // Act
    const failures = runPlan(dir, buildSyncPlan(FEATURE));

    // Assert
    expect(failures).toEqual([]);
    expect(git(dir, ["rev-parse", "--abbrev-ref", "HEAD"]).out.trim()).toBe(`ba/${FEATURE}`);
    expect(await readFile(join(dir, ".git", "config"), "utf8")).toBe(before);
  });

  test("the publish plan switches, stages, commits and pushes, with the config locked", async () => {
    // Arrange
    const dir = await clone();
    await writeFile(join(dir, "change.yaml"), "x: 1\n");
    const plan = buildPublishPlan({
      feature: FEATURE,
      version: VERSION,
      previous: undefined,
      decisions: [],
      open: { escalations: 0, defects: 0 },
      files: [".continuum/config.yaml"],
      gitDir: ".git",
    });
    if ("unsafe" in plan) throw new Error("unexpected unsafe");
    await writeFile(join(dir, ".gitignore"), "");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(dir, ".continuum"), { recursive: true });
    await writeFile(join(dir, ".continuum", "config.yaml"), "schemaVersion: 1\nlanguage: en\n");
    await mkdir(join(dir, ".git", "continuum"), { recursive: true });
    await writeFile(join(dir, plan.messageFiles.commit.path), plan.messageFiles.commit.text);
    const before = await lockConfig(dir);

    // Act
    const failures = runPlan(dir, plan);

    // Assert
    expect(failures).toEqual([]);
    expect(git(dir, ["ls-remote", "--heads", "origin", `ba/${FEATURE}`]).out).toContain(
      `refs/heads/ba/${FEATURE}`,
    );
    expect(await readFile(join(dir, ".git", "config"), "utf8")).toBe(before);
  });

  test("merge-finish and merge-abort run with the config locked", async () => {
    // Arrange: a real conflict between main and other
    const dir = await clone();
    must(dir, "switch", "-qc", "other");
    await writeFile(join(dir, "README.md"), "theirs\n");
    must(dir, "commit", "-qam", "theirs");
    must(dir, "switch", "-q", "main");
    await writeFile(join(dir, "README.md"), "ours\n");
    must(dir, "commit", "-qam", "ours");
    const before = await lockConfig(dir);
    expect(git(dir, ["merge", "other"]).code).not.toBe(0);

    // Act: abort first, then conflict again and finish
    const aborted = runPlan(dir, buildMergeAbortPlan(FEATURE));
    expect(git(dir, ["merge", "other"]).code).not.toBe(0);
    await writeFile(join(dir, "README.md"), "resolved\n");
    must(dir, "add", "README.md");
    const finish = buildMergeFinishPlan(FEATURE, []);
    if ("unsafe" in finish) throw new Error("unexpected unsafe");
    const finished = runPlan(dir, finish);

    // Assert
    expect(aborted).toEqual([]);
    expect(finished).toEqual([]);
    expect(await readFile(join(dir, ".git", "config"), "utf8")).toBe(before);
  });

  test("control: the old tracking form does fail with the config locked", async () => {
    const dir = await clone();
    await lockConfig(dir);

    const result = git(dir, ["switch", "-c", `ba/${FEATURE}`, "origin/HEAD"]);

    expect(result.code).not.toBe(0);
  });
});
