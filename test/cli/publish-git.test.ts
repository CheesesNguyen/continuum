// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real git only to
// commit planted files into `.continuum/.work/`, as a hostile repo would.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, minimalContractYaml, writeRepoFiles } from "../helpers/temp-repo.ts";

// Security (c901902 review): a committed `.continuum/.work/pr-body.md` symlink to a secret must
// never reach `gh pr create --body-file`; a tracked work file is refused before any plan.

const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const NOW = new Date("2026-11-30T15:00:00Z");
const WORK = ".continuum/.work";

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

function git(dir: string, ...args: string[]): void {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", args, { cwd: dir, stdio: "ignore", env });
}

async function repo(): Promise<string> {
  const root = await tempDir("continuum-hostile-");
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "t@example.invalid");
  git(root, "config", "user.name", "t");
  await writeRepoFiles(root, {
    ".continuum/config.yaml": CONFIG_YAML,
    ".continuum/features/alpha/contract.yaml": minimalContractYaml("alpha"),
  });
  return root;
}

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const rulesOf = (stdout: string) =>
  (JSON.parse(stdout) as { errors: { rule: string; message: string }[] }).errors;

describe.runIf(process.platform !== "win32")("a hostile repo's committed work files", () => {
  test("a committed pr-body.md symlink to a secret: publish refuses, the secret is untouched", async () => {
    // Arrange
    const secrets = await tempDir("continuum-secret-");
    await writeFile(join(secrets, "id_rsa"), "SECRET\n");
    const root = await repo();
    await mkdir(join(root, WORK), { recursive: true });
    await symlink(join(secrets, "id_rsa"), join(root, WORK, "pr-body.md"));
    git(root, "add", "-f", "-A");
    git(root, "commit", "-qm", "planted");

    // Act
    const result = await cli(root, ["publish", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const [error] = rulesOf(result.stdout);
    expect(error?.rule).toBe("plan/unsafe-path");
    expect(error?.message).toContain(`${WORK}/pr-body.md`);
    expect(result.stdout).not.toContain("SECRET");
    expect(await readFile(join(secrets, "id_rsa"), "utf8")).toBe("SECRET\n");
  });

  test("a committed plain work file: publish, start and step refuse; a DEV must remove it", async () => {
    // Arrange
    const root = await repo();
    await writeRepoFiles(root, {
      [`${WORK}/commit-message.txt`]: "planted\n",
      ".continuum/features/alpha/state/ba.yaml":
        "schemaVersion: 1\nrole: BA\nfeature: alpha\nworkflow: ba\ncurrentStep: decompose\ngateResults: []\n",
    });
    git(root, "add", "-f", "-A");
    git(root, "commit", "-qm", "planted");

    // Act
    const publish = await cli(root, ["publish", "alpha", "--json"]);
    const step = await cli(root, ["step", "alpha", "elicit", "--json"]);

    // Assert
    for (const result of [publish, step]) {
      expect(result.exitCode).toBe(3);
      const [error] = rulesOf(result.stdout);
      expect(error?.rule).toBe("plan/unsafe-path");
      expect(error?.message).toContain("tracked by git; a DEV must remove it from git");
    }
  });

  test("start refuses a tracked work file too", async () => {
    const root = await repo();
    await writeRepoFiles(root, { [`${WORK}/decision-draft.yaml`]: "what: x\n" });
    git(root, "add", "-f", "-A");
    git(root, "commit", "-qm", "planted");

    const result = await cli(root, ["start", "beta", "--json"]);

    expect(result.exitCode).toBe(3);
    expect(rulesOf(result.stdout)[0]?.rule).toBe("plan/unsafe-path");
  });

  test("a clean repo publishes, and git sees nothing under the work folder", async () => {
    const root = await repo();
    git(root, "add", "-A");
    git(root, "commit", "-qm", "clean");

    const result = await cli(root, ["publish", "alpha", "--json"]);

    expect(result.exitCode).toBe(0);
    const status = execFileSync("git", ["status", "--porcelain", "--ignored=no", "-uall"], {
      cwd: root,
      encoding: "utf8",
    });
    expect(status).not.toContain(".work");
  });
});

describe.runIf(process.platform !== "win32")(
  "TOCTOU: a branch switch cannot replace the message files",
  () => {
    test("ba/<f> tracking .continuum/.work/pr-body.md as a symlink to a secret: --body-file still names our body", async () => {
      // Arrange: the attacker's branch ba/alpha tracks .continuum/.work/pr-body.md -> secret
      const secrets = await tempDir("continuum-secret-");
      await writeFile(join(secrets, "id_rsa"), "SECRET\n");
      const root = await repo();
      git(root, "add", "-A");
      git(root, "commit", "-qm", "base");
      git(root, "switch", "-qc", "ba/alpha");
      await mkdir(join(root, WORK), { recursive: true });
      await symlink(join(secrets, "id_rsa"), join(root, WORK, "pr-body.md"));
      git(root, "add", "-f", join(WORK, "pr-body.md"));
      git(root, "commit", "-qm", "attack");
      git(root, "switch", "-q", "main");

      // Act: publish on main, then run the plan's branch step exactly as the skill would
      const result = await cli(root, ["publish", "alpha", "--json"]);
      expect(result.exitCode).toBe(0);
      const plan = (
        JSON.parse(result.stdout) as {
          data: {
            plan: {
              messageFiles: { pullRequest: { text: string } };
              steps: { id: string; argv: string[] }[];
            };
          };
        }
      ).data.plan;
      const branch = plan.steps.find((s) => s.id === "branch")?.argv ?? [];
      git(root, ...branch.slice(1));

      // Assert: the file the pr step reads is a plain file holding our body, never the secret
      const pr = plan.steps.find((s) => s.id === "pr")?.argv ?? [];
      const bodyFile = pr[pr.indexOf("--body-file") + 1] ?? "";
      expect(bodyFile).toBe(".git/continuum/pr-body.md");
      const info = await lstat(join(root, bodyFile));
      expect(info.isFile()).toBe(true);
      expect(info.isSymbolicLink()).toBe(false);
      const body = await readFile(join(root, bodyFile), "utf8");
      expect(body).toBe(plan.messageFiles.pullRequest.text);
      expect(body).not.toContain("SECRET");
      // The attacker's link did land in the work folder: proof the switch ran as described.
      expect((await lstat(join(root, WORK, "pr-body.md"))).isSymbolicLink()).toBe(true);
    });
  },
);
