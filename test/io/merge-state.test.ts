import { mkdir, mkdtemp, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  featureFiles,
  filesWithConflictMarkers,
  hasOriginRemote,
  isMergeInProgress,
} from "../../src/io/merge-state.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// C1 and H6 (W2 review): what start and step update read from the repo before a sync plan.
// All file reads; never a git call (ADR-0007, D3).

const repos = tempRepos();
afterEach(repos.cleanup);

const ORIGIN = '[core]\n\tbare = false\n[remote "origin"]\n\turl = https://example.invalid/x.git\n';

describe("hasOriginRemote (C1)", () => {
  test('true when .git/config has a [remote "origin"] section', async () => {
    const root = await repos.create({ ".git/config": ORIGIN });

    expect(await hasOriginRemote(root)).toBe(true);
  });

  test.each([
    ["no remote", "[core]\n\tbare = false\n"],
    ["another remote only", '[remote "upstream"]\n\turl = x\n'],
    ["origin only in a comment", '# [remote "origin"]\n[core]\n'],
    ["a branch named origin", '[branch "origin"]\n\tremote = upstream\n'],
  ])("false with %s", async (_label, config) => {
    const root = await repos.create({ ".git/config": config });

    expect(await hasOriginRemote(root)).toBe(false);
  });

  test("the section name is case-insensitive, the remote name is not", async () => {
    const upper = await repos.create({ ".git/config": '[REMOTE "origin"]\n' });
    const other = await repos.create({ ".git/config": '[remote "Origin"]\n' });

    expect(await hasOriginRemote(upper)).toBe(true);
    expect(await hasOriginRemote(other)).toBe(false);
  });

  test("false with no .git at all, or no config file", async () => {
    const none = await repos.create();
    const noConfig = await repos.create({ ".git/HEAD": "ref: refs/heads/main\n" });

    expect(await hasOriginRemote(none)).toBe(false);
    expect(await hasOriginRemote(noConfig)).toBe(false);
  });

  test("a linked worktree reads the shared config through commondir", async () => {
    // Arrange
    const base = await repos.create({ "main/.git/config": ORIGIN });
    const gitDir = join(base, "main", ".git", "worktrees", "wt");
    await mkdir(gitDir, { recursive: true });
    await writeFile(join(gitDir, "commondir"), "../..\n");
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${gitDir}\n`);

    // Act / Assert
    expect(await hasOriginRemote(worktree)).toBe(true);
  });
});

describe("isMergeInProgress (H6)", () => {
  test("true when the git dir holds MERGE_HEAD", async () => {
    const root = await repos.create({ ".git/MERGE_HEAD": "0123abcd\n" });

    expect(await isMergeInProgress(root)).toBe(true);
  });

  test("false otherwise, and with no .git", async () => {
    expect(await isMergeInProgress(await repos.create({ ".git/HEAD": "x\n" }))).toBe(false);
    expect(await isMergeInProgress(await repos.create())).toBe(false);
  });

  test("a linked worktree's MERGE_HEAD is in its own git dir", async () => {
    const base = await repos.create({ "main/.git/worktrees/wt/MERGE_HEAD": "x\n" });
    const worktree = join(base, "wt");
    await mkdir(worktree);
    await writeFile(join(worktree, ".git"), `gitdir: ${join(base, "main/.git/worktrees/wt")}\n`);

    expect(await isMergeInProgress(worktree)).toBe(true);
  });
});

describe("featureFiles and filesWithConflictMarkers (H6)", () => {
  const A = ".continuum/features/alpha";

  test("lists config.yaml and every regular file of the feature, sorted, repo-relative", async () => {
    const root = await repos.create({
      ".continuum/config.yaml": "x\n",
      [`${A}/contract.yaml`]: "x\n",
      [`${A}/state/ba.yaml`]: "x\n",
      [`${A}/decisions/DEC-20261130-aaaa.yaml`]: "x\n",
      ".continuum/features/beta/contract.yaml": "x\n",
    });

    expect(await featureFiles(root, "alpha")).toEqual([
      ".continuum/config.yaml",
      `${A}/contract.yaml`,
      `${A}/decisions/DEC-20261130-aaaa.yaml`,
      `${A}/state/ba.yaml`,
    ]);
  });

  test("a missing feature or config gives what exists; symlinks are not followed", async () => {
    const root = await repos.create({ [`${A}/contract.yaml`]: "x\n" });
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    await writeFile(join(outside, "secret.yaml"), "x\n");
    await symlink(outside, join(root, A, "linked"));

    expect(await featureFiles(root, "alpha")).toEqual([`${A}/contract.yaml`]);
    expect(await featureFiles(root, "beta")).toEqual([]);
  });

  test("finds files with conflict markers at line starts, sorted", async () => {
    // Arrange
    const conflicted = "a: 1\n<<<<<<< HEAD\nb: 2\n=======\nb: 3\n>>>>>>> origin/HEAD\n";
    const root = await repos.create({
      [`${A}/contract.yaml`]: conflicted,
      [`${A}/state/ba.yaml`]: "currentStep: update\n",
      ".continuum/config.yaml": "x: '<<<<<<< not at line start'\n",
      [`${A}/decisions/DEC-20261130-aaaa.yaml`]: "=======\n",
    });
    const files = await featureFiles(root, "alpha");

    // Act
    const found = await filesWithConflictMarkers(root, files);

    // Assert
    expect(found).toEqual([`${A}/contract.yaml`, `${A}/decisions/DEC-20261130-aaaa.yaml`]);
  });
});
