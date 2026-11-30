// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real git only to
// commit files into `.continuum/.work/` the way a hostile or careless repo would.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { trackedPathsUnder } from "../../src/io/git-index.ts";
import { ensureWorkDir } from "../../src/io/work-dir.ts";

// Security: a repo may commit files under `.continuum/.work/` (`git add -f`) before our
// `.gitignore` exists. A tracked work file is refused; a DEV must remove it from git.

const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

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

/** A git repo whose last commit holds `files` (forced past any .gitignore). */
async function repoWithCommitted(root: string, files: Record<string, string>): Promise<void> {
  git(root, "init", "-q", "-b", "main");
  git(root, "config", "user.email", "t@example.invalid");
  git(root, "config", "user.name", "t");
  await mkdir(join(root, WORK), { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    await writeFile(join(root, ...path.split("/")), text);
  }
  git(root, "add", "-f", "-A");
  git(root, "commit", "-qm", "seed");
}

describe("trackedPathsUnder", () => {
  test("lists the tracked paths under a prefix, sorted", async () => {
    const root = await tempDir("continuum-tracked-");
    await repoWithCommitted(root, {
      [`${WORK}/pr-body.md`]: "x\n",
      [`${WORK}/a.txt`]: "x\n",
      "README.md": "x\n",
    });

    expect(await trackedPathsUnder(root, `${WORK}/`)).toEqual([
      `${WORK}/a.txt`,
      `${WORK}/pr-body.md`,
    ]);
  });

  test("a Continuum root inside a larger repo is matched by its own prefix", async () => {
    const top = await tempDir("continuum-tracked-");
    await mkdir(join(top, "app"), { recursive: true });
    git(top, "init", "-q", "-b", "main");
    git(top, "config", "user.email", "t@example.invalid");
    git(top, "config", "user.name", "t");
    await mkdir(join(top, "app", WORK), { recursive: true });
    await writeFile(join(top, "app", WORK, "pr-body.md"), "x\n");
    git(top, "add", "-f", "-A");
    git(top, "commit", "-qm", "seed");

    expect(await trackedPathsUnder(join(top, "app"), `${WORK}/`)).toEqual([`${WORK}/pr-body.md`]);
  });

  test("no git repo, or an unreadable index: nothing tracked", async () => {
    const none = await tempDir("continuum-tracked-");
    const broken = await tempDir("continuum-tracked-");
    await mkdir(join(broken, ".git"), { recursive: true });
    await writeFile(join(broken, ".git", "index"), "not an index");

    expect(await trackedPathsUnder(none, `${WORK}/`)).toEqual([]);
    expect(await trackedPathsUnder(broken, `${WORK}/`)).toEqual([]);
  });
});

describe("ensureWorkDir refuses tracked work files", () => {
  test("a committed plain pr-body.md is refused: a DEV must remove it from git", async () => {
    const root = await tempDir("continuum-tracked-");
    await repoWithCommitted(root, { [`${WORK}/pr-body.md`]: "planted\n" });

    const result = await ensureWorkDir(root);

    expect(result).toEqual({
      kind: "unsafe",
      message: `${WORK}/pr-body.md is tracked by git; a DEV must remove it from git (the folder must stay untracked)`,
    });
  });

  test.runIf(process.platform !== "win32")(
    "a committed symlink to a secret is refused, and the secret is never read or changed",
    async () => {
      // Arrange
      const root = await tempDir("continuum-tracked-");
      const secrets = await tempDir("continuum-secret-");
      await writeFile(join(secrets, "id_rsa"), "SECRET\n");
      await mkdir(join(root, WORK), { recursive: true });
      await symlink(join(secrets, "id_rsa"), join(root, WORK, "pr-body.md"));
      await repoWithCommitted(root, {});

      // Act
      const result = await ensureWorkDir(root);

      // Assert
      expect(result).toMatchObject({ kind: "unsafe" });
      expect(result.kind === "unsafe" && result.message).toContain(`${WORK}/pr-body.md`);
      expect(await readFile(join(secrets, "id_rsa"), "utf8")).toBe("SECRET\n");
    },
  );

  test("our own .gitignore being tracked is refused too", async () => {
    const root = await tempDir("continuum-tracked-");
    await repoWithCommitted(root, { [`${WORK}/.gitignore`]: "*\n" });

    expect(await ensureWorkDir(root)).toMatchObject({
      kind: "unsafe",
      message: expect.stringContaining("is tracked by git") as unknown,
    });
  });
});

describe("ensureWorkDir lists several tracked files", () => {
  test("names each one, sorted, with a plural message", async () => {
    const root = await tempDir("continuum-tracked-");
    await repoWithCommitted(root, { [`${WORK}/b.txt`]: "x\n", [`${WORK}/a.txt`]: "x\n" });

    expect(await ensureWorkDir(root)).toEqual({
      kind: "unsafe",
      message: `${WORK}/a.txt, ${WORK}/b.txt are tracked by git; a DEV must remove them from git (the folder must stay untracked)`,
    });
  });
});
