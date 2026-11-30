import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { checkMessageDir, findGitDir } from "../../src/io/git-dir.ts";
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

describe.runIf(process.platform !== "win32")("checkMessageDir (M2)", () => {
  test("a plain .git folder, with or without continuum/, is safe", async () => {
    const root = await repos.create();
    await mkdir(join(root, ".git"));

    expect(await checkMessageDir(root, ".git")).toBeUndefined();
    await mkdir(join(root, ".git", "continuum"));
    expect(await checkMessageDir(root, ".git")).toBeUndefined();
  });

  test("a symlinked .git/continuum is refused", async () => {
    // Arrange
    const root = await repos.create();
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    await mkdir(join(root, ".git"));
    await symlink(outside, join(root, ".git", "continuum"));

    // Act
    const problem = await checkMessageDir(root, ".git");

    // Assert
    expect(problem).toContain(".git/continuum is a symlink");
  });

  test("a symlinked .git is refused", async () => {
    const root = await repos.create();
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    await symlink(outside, join(root, ".git"));

    expect(await checkMessageDir(root, ".git")).toContain(".git is a symlink");
  });

  test("a linked worktree's git dir outside the repo is allowed", async () => {
    // Arrange
    const base = await repos.create();
    await mkdir(join(base, "main", ".git", "worktrees", "wt"), { recursive: true });
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(
      join(worktree, ".git"),
      `gitdir: ${join(base, "main", ".git", "worktrees", "wt")}\n`,
    );

    // Act
    const gitDir = await findGitDir(worktree);

    // Assert
    expect(gitDir).toBe("../main/.git/worktrees/wt");
    expect(await checkMessageDir(worktree, gitDir)).toBeUndefined();
  });

  test("a worktree git dir whose continuum/ is a symlink is refused", async () => {
    const base = await repos.create();
    const gitDirPath = join(base, "main", ".git", "worktrees", "wt");
    await mkdir(gitDirPath, { recursive: true });
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    await symlink(outside, join(gitDirPath, "continuum"));
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${gitDirPath}\n`);

    const problem = await checkMessageDir(worktree, await findGitDir(worktree));

    expect(problem).toContain("continuum is a symlink");
  });

  test("a git dir that is itself a symlink (gitdir: names a link) is refused", async () => {
    const base = await repos.create();
    const real = join(base, "real-git");
    await mkdir(real);
    await symlink(real, join(base, "linked-git"));
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${join(base, "linked-git")}\n`);

    const problem = await checkMessageDir(worktree, await findGitDir(worktree));

    expect(problem).toContain("linked-git is a symlink");
  });

  test("a gitdir: naming a missing folder is refused", async () => {
    const root = await repos.create();
    await writeFile(join(root, ".git"), "gitdir: ../nowhere/.git\n");

    expect(await checkMessageDir(root, await findGitDir(root))).toContain("is not a folder");
  });

  test("a .git/continuum that is a file is refused", async () => {
    const root = await repos.create({ ".git/continuum": "not a folder\n" });

    expect(await checkMessageDir(root, ".git")).toBe(".git/continuum is not a folder");
  });

  test("a gitdir: naming a missing folder is refused even with no continuum/", async () => {
    // Arrange: the worktree's git dir is missing, so neither it nor continuum/ can be a link
    const base = await repos.create();
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${join(base, "gone")}\n`);

    // Act
    const problem = await checkMessageDir(worktree, await findGitDir(worktree));

    // Assert
    expect(problem).toBe("git dir ../gone is not a folder");
  });

  test("no .git at all is safe: the plan names .git and its git steps fail", async () => {
    const root = await repos.create();

    expect(await checkMessageDir(root, ".git")).toBeUndefined();
  });
});
