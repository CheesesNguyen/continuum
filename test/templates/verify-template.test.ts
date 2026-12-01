// The restriction (CLI-01) keeps subprocesses out of src/; this test runs bash and git only to
// check the shipped template's shell and to run its git step on a throwaway repo.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { run } from "../../src/cli/main.ts";
import { parseChangedPaths } from "../../src/handoff/scope.ts";

// P5-18: the CI verify template is not active (CI is off by the founder's choice), so it is shown
// by static checks, plus a run of its git step on a throwaway repo.

const DIR = join(import.meta.dirname, "../../templates/ci/github");
const WORKFLOW_TEXT = readFileSync(join(DIR, "continuum-verify.yml"), "utf8");
const HANDOFF_TEXT = readFileSync(join(DIR, "continuum-handoff.yml"), "utf8");

interface Step {
  readonly name?: string;
  readonly uses?: string;
  readonly shell?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, string>;
}
interface Job {
  readonly name?: string;
  readonly permissions?: Record<string, string>;
  readonly env?: Record<string, string>;
  readonly steps: readonly Step[];
}
interface Workflow {
  readonly on: Record<string, unknown>;
  readonly permissions: Record<string, string>;
  readonly jobs: Record<string, Job>;
}

const workflow = parse(WORKFLOW_TEXT) as Workflow;
const job = workflow.jobs["verify"] as Job;
const runSteps = job.steps.filter((step) => step.run !== undefined);
const runs = runSteps.map((step) => step.run ?? "");
const shellLines = runs.flatMap((text) =>
  text
    .replace(/\\\n\s*/g, " ")
    .split("\n")
    .map((line) => line.trim()),
);
const continuumLines = shellLines.filter((line) => line.startsWith("continuum "));
const header = WORKFLOW_TEXT.slice(0, WORKFLOW_TEXT.indexOf("\nname: "));
const stepNamed = (name: string): Step => {
  const step = job.steps.find((s) => s.name === name);
  if (step === undefined) throw new Error(`no step ${name}`);
  return step;
};
const VERIFY_STEP = "Verify the pull request against the base branch";
const BASE_STEP = "Check out the base commit and list the changed files";
const TESTER_STEP = "Run the Tester tests";

/** The help text of a real command path, or null when it is not a command. */
async function helpOf(path: readonly string[]): Promise<string | null> {
  let out = "";
  const code = await run([...path, "--help"], {
    cwd: process.cwd(),
    writeOut: (text) => (out += text),
    writeErr: () => undefined,
  });
  return code === 0 && out.startsWith(`Usage: ${["continuum", ...path].join(" ")}`) ? out : null;
}

/** The value of `--<name>` on a shell line, with its double quotes removed. */
function optionValue(line: string, name: string): string | undefined {
  const match = new RegExp(`--${name} "([^"]*)"`).exec(line);
  return match?.[1];
}

describe("continuum-verify.yml", () => {
  test("parses as YAML with one job and a read-only GITHUB_TOKEN", () => {
    expect(Object.keys(workflow.jobs)).toEqual(["verify"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(job.permissions).toEqual({ contents: "read" });
    expect(WORKFLOW_TEXT).not.toMatch(/: write\b|secrets\./);
  });

  test("runs on pull_request only, never pull_request_target", () => {
    expect(Object.keys(workflow.on)).toEqual(["pull_request"]);
    const code = WORKFLOW_TEXT.split("\n").filter((line) => !line.trimStart().startsWith("#"));
    expect(code.join("\n")).not.toMatch(/pull_request_target/);
  });

  test("the job is the required check continuum/verify", () => {
    expect(job.name).toBe("continuum/verify");
    expect(header).toContain("requires the check `continuum/verify`");
  });

  test("the header says the template is inactive and gives the .github/** ruleset advice", () => {
    expect(header).toMatch(/NOT ACTIVE/);
    expect(header).toMatch(/GitHub Actions is off by the founder's\n# choice/);
    expect(header).toContain("Running without CI");
    expect(header).toContain("`pull_request`, never `pull_request_target`");
    expect(header).toContain("CODEOWNERS does not stop that run");
    expect(header).toMatch(/push ruleset that refuses `\.github\/\*\*` changes/);
  });

  test("every run block is bash, starts with set -euo pipefail and passes bash -n", () => {
    expect(runSteps.length).toBeGreaterThanOrEqual(5);
    for (const step of runSteps) {
      expect(step.shell, step.name).toBe("bash");
      expect(step.run?.startsWith("set -euo pipefail\n"), step.name).toBe(true);
    }
    if (process.platform !== "win32") {
      for (const block of runs) execFileSync("bash", ["-n"], { input: block });
    }
  });

  test("no run block holds a ${{ }} expression, so none holds github.event.* or github.head_ref", () => {
    for (const block of runs) {
      expect(block).not.toContain("${{");
      expect(block).not.toMatch(/github\.event|github\.head_ref/);
    }
  });

  test("the branch, the PR author and the Tester test command come in only through env:", () => {
    expect(stepNamed(VERIFY_STEP).env).toEqual({
      PR_BRANCH: "${{ github.head_ref }}",
      PR_AUTHOR: "${{ github.event.pull_request.user.login }}",
    });
    expect(stepNamed(TESTER_STEP).env).toEqual({
      TESTER_TEST_COMMAND: "${{ vars.CONTINUUM_TESTER_TEST_COMMAND }}",
    });
    // Every use of them in the shell is double-quoted.
    for (const name of ["PR_BRANCH", "PR_AUTHOR", "TESTER_TEST_COMMAND"]) {
      const uses = runs.join("\n").match(new RegExp(`.?\\$${name}\\b.?`, "g")) ?? [];
      expect(uses.length, name).toBeGreaterThan(0);
      for (const use of uses) expect(use, name).toBe(`"$${name}"`);
    }
  });

  test("every expression in the file is a whole env: or ref: value, never inline text", () => {
    const code = WORKFLOW_TEXT.split("\n").filter((line) => !line.trimStart().startsWith("#"));
    const exprLines = code.filter((line) => line.includes("${{"));
    expect(exprLines.length).toBeGreaterThan(0);
    for (const line of exprLines) {
      expect(line).toMatch(/^\s+(?:[A-Z_0-9]+|ref): \$\{\{ [a-z_.A-Z0-9]+ \}\}$/);
    }
  });

  test("every continuum command and option in it exists in --help", async () => {
    expect(continuumLines).toHaveLength(1);
    for (const line of continuumLines) {
      const tokens = line.split(/\s+/).slice(1);
      const path: string[] = [];
      for (const token of tokens) {
        if (!/^[a-z][a-z-]*$/.test(token) || (await helpOf([...path, token])) === null) break;
        path.push(token);
      }
      expect(path, line).toEqual(["verify"]);
      const help = (await helpOf(path)) ?? "";
      const options = tokens.filter((token) => token.startsWith("--"));
      expect([...options].sort()).toEqual([
        "--base-dir",
        "--branch",
        "--changed-files",
        "--pr-author",
        "--trusted-config",
      ]);
      for (const option of options) {
        const listed = new RegExp(`(^|[\\s,])${option}(?![\\w-])`, "m");
        expect(help, `${line}: ${option}`).toMatch(listed);
      }
    }
  });

  describe("the base commit is the trust source", () => {
    test("the base SHA is checked out with git worktree add --detach and passed as --base-dir", () => {
      const baseRun = stepNamed(BASE_STEP).run ?? "";
      expect(baseRun).toContain('git worktree add --detach "$RUNNER_TEMP/base" "$BASE_SHA"');
      expect(optionValue(continuumLines[0] ?? "", "base-dir")).toBe("$RUNNER_TEMP/base");
    });

    test("--trusted-config points under the base worktree, never at the PR head", () => {
      const verify = continuumLines[0] ?? "";
      const baseDir = optionValue(verify, "base-dir") ?? "";
      expect(baseDir).not.toBe("");
      expect(optionValue(verify, "trusted-config")).toBe(`${baseDir}/.continuum/config.yaml`);
      expect(WORKFLOW_TEXT).not.toMatch(/--trusted-config "?\.continuum/);
    });

    test("--changed-files is the --no-renames --name-status diff of base...head", () => {
      const gitDiffs = shellLines.filter((line) => /\bgit diff\b/.test(line));
      expect(gitDiffs).toEqual([
        'git diff --no-renames --name-status "$BASE_SHA...$HEAD_SHA" > "$RUNNER_TEMP/changed-files.txt"',
      ]);
      expect(optionValue(continuumLines[0] ?? "", "changed-files")).toBe(
        "$RUNNER_TEMP/changed-files.txt",
      );
    });

    test("the SHAs come from the event through env:, and the checkout is checked against them", () => {
      expect(job.env).toMatchObject({
        BASE_SHA: "${{ github.event.pull_request.base.sha }}",
        HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
      });
      const check = stepNamed("Check that the checkout is the PR head").run ?? "";
      expect(check).toContain("^[0-9a-f]{40}$");
      expect(check).toContain('test "$(git rev-parse HEAD)" = "$HEAD_SHA"');
    });

    test("the PR head is checked out as data, without credentials", () => {
      const checkout = job.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkout?.with).toEqual({
        ref: "${{ github.event.pull_request.head.sha }}",
        "fetch-depth": 0,
        "persist-credentials": false,
      });
    });
  });

  test("installs the binary as the handoff template does: https only, SHA-256 checked", () => {
    const install = stepNamed("Install continuum").run ?? "";
    expect(install).toContain("--proto '=https'");
    expect(install).toContain(
      'echo "$CONTINUUM_BINARY_SHA256  $RUNNER_TEMP/continuum" | sha256sum --check --strict',
    );
    const indented = install
      .trimEnd()
      .split("\n")
      .map((line) => `          ${line}`)
      .join("\n");
    expect(HANDOFF_TEXT).toContain(indented);
    expect(job.env).toMatchObject({
      CONTINUUM_BINARY_URL: "${{ vars.CONTINUUM_BINARY_URL }}",
      CONTINUUM_BINARY_SHA256: "${{ vars.CONTINUUM_BINARY_SHA256 }}",
    });
  });

  test("the Tester tests run the PR's code only after verify, as the last step", () => {
    const names = job.steps.map((step) => step.name);
    expect(names.at(-1)).toBe(TESTER_STEP);
    expect(names.indexOf(VERIFY_STEP)).toBe(names.length - 2);
    const tester = stepNamed(TESTER_STEP).run ?? "";
    expect(tester).toContain('bash -c "$TESTER_TEST_COMMAND"');
    expect(tester).not.toContain("|| true");
  });

  test("every action is pinned to a full commit SHA with a version comment", () => {
    const uses = [...WORKFLOW_TEXT.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses)
      expect(line).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  test("never traces the shell", () => {
    expect(WORKFLOW_TEXT).not.toMatch(/set -x|set -o xtrace|bash -x/);
  });
});

describe.skipIf(process.platform === "win32")("the template's git step, run", () => {
  let work = "";
  afterEach(() => {
    if (work !== "") rmSync(work, { recursive: true, force: true });
    work = "";
  });
  const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
      env: gitEnv,
    });

  test("checks out the base as a detached worktree and lists a rename into the Tester folder as two paths", () => {
    work = mkdtempSync(join(tmpdir(), "continuum-verify-tpl-"));
    const repo = join(work, "repo");
    const runnerTemp = join(work, "runner");
    mkdirSync(join(repo, "src"), { recursive: true });
    mkdirSync(join(repo, ".continuum"), { recursive: true });
    mkdirSync(runnerTemp);
    git(repo, "init", "-q", "-b", "main");
    git(repo, "config", "user.email", "probe@example.invalid");
    git(repo, "config", "user.name", "probe");
    writeFileSync(join(repo, "src/a.test.ts"), "export const a = 1;\nexport const b = 2;\n");
    writeFileSync(join(repo, ".continuum/config.yaml"), "base: true\n");
    git(repo, "add", "-A");
    git(repo, "commit", "-q", "-m", "base");
    const base = git(repo, "rev-parse", "HEAD").trim();
    mkdirSync(join(repo, "tests/continuum"), { recursive: true });
    git(repo, "mv", "src/a.test.ts", "tests/continuum/a.test.ts");
    writeFileSync(join(repo, ".continuum/config.yaml"), "head: true\n");
    git(repo, "commit", "-q", "-am", "pr");
    const head = git(repo, "rev-parse", "HEAD").trim();

    execFileSync("bash", ["-c", stepNamed(BASE_STEP).run ?? ""], {
      cwd: repo,
      env: { ...gitEnv, RUNNER_TEMP: runnerTemp, BASE_SHA: base, HEAD_SHA: head },
      stdio: "pipe",
    });

    // The base worktree holds the base's config, not the head's, at the base SHA.
    const baseDir = join(runnerTemp, "base");
    expect(readFileSync(join(baseDir, ".continuum/config.yaml"), "utf8")).toBe("base: true\n");
    expect(existsSync(join(baseDir, "tests"))).toBe(false);
    expect(git(baseDir, "rev-parse", "HEAD").trim()).toBe(base);
    // The PR checkout is untouched.
    expect(git(repo, "rev-parse", "HEAD").trim()).toBe(head);
    const listed = readFileSync(join(runnerTemp, "changed-files.txt"), "utf8");
    expect(listed).not.toMatch(/^R/m);
    expect(parseChangedPaths(listed).sort()).toEqual([
      ".continuum/config.yaml",
      "src/a.test.ts",
      "tests/continuum/a.test.ts",
    ]);
  });
});
