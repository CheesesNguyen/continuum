import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { absoluteGitDir, commonGitDir, findGitDir } from "../../src/io/git-dir.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// Locating the git dir for the publish plan's message files (F4). A file read, not a process.

const repos = tempRepos();
afterEach(repos.cleanup);

describe("findGitDir", () => {
  test("a .git folder at the repo root is .git", async () => {
    const root = await repos.create();
    await mkdir(join(root, ".git"));

    expect(await findGitDir(root)).toBe(".git");
  });

  test("a .git file (linked worktree) gives its gitdir, relative to the root", async () => {
    // Arrange
    const root = await repos.create();
    const main = join(root, "main");
    const worktree = join(root, "wt");
    await mkdir(join(main, ".git", "worktrees", "wt"), { recursive: true });
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${join(main, ".git", "worktrees", "wt")}\n`);

    // Act
    const gitDir = await findGitDir(worktree);

    // Assert
    expect(gitDir).toBe("../main/.git/worktrees/wt");
  });

  test("a relative gitdir line is resolved from the root", async () => {
    const root = await repos.create();
    await writeFile(join(root, ".git"), "gitdir: ../elsewhere/.git/worktrees/x\r\n");

    expect(await findGitDir(root)).toBe("../elsewhere/.git/worktrees/x");
  });

  test("a repo root inside a git repo (.git in a parent) points up to it", async () => {
    const root = await repos.create();
    await mkdir(join(root, ".git"));
    const inner = join(root, "packages", "app");
    await mkdir(inner, { recursive: true });

    expect(await findGitDir(inner)).toBe("../../.git");
  });

  test("no .git anywhere gives the default .git", async () => {
    const root = await repos.create();

    expect(await findGitDir(root)).toBe(".git");
  });

  test("a .git file without a gitdir line gives .git", async () => {
    const root = await repos.create();
    await writeFile(join(root, ".git"), "nonsense\n");

    expect(await findGitDir(root)).toBe(".git");
  });
});

describe("absoluteGitDir and commonGitDir", () => {
  test("a plain repo: both are <root>/.git", async () => {
    const root = await repos.create({ ".git/HEAD": "x\n" });

    const gitDir = await absoluteGitDir(root);

    expect(gitDir).toBe(join(root, ".git"));
    expect(await commonGitDir(gitDir)).toBe(gitDir);
  });

  test("a linked worktree's commondir names the shared git dir; an empty one is ignored", async () => {
    const root = await repos.create({
      "main/.git/worktrees/wt/commondir": "../..\n",
      "other/.git/commondir": "\n",
    });

    expect(await commonGitDir(join(root, "main/.git/worktrees/wt"))).toBe(join(root, "main/.git"));
    expect(await commonGitDir(join(root, "other/.git"))).toBe(join(root, "other/.git"));
  });
});
