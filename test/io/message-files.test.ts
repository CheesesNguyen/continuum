import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { writeMessageFile } from "../../src/io/message-files.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// D36 amended: the publish plan's message files live under `<gitdir>/continuum/`, which no
// checkout ever writes, so a branch switch cannot swap them for a link. The CLI writes them
// itself, never through a link.

const repos = tempRepos();
const made: string[] = [];
afterEach(async () => {
  await repos.cleanup();
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function outsideDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "continuum-outside-"));
  made.push(dir);
  return dir;
}

const BODY = ".git/continuum/pr-body.md";
const read = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");

describe("writeMessageFile", () => {
  test("creates <gitdir>/continuum/ and a plain file with exactly the text", async () => {
    const root = await repos.create({ ".git/HEAD": "x\n" });

    expect(await writeMessageFile(root, BODY, "body\n")).toBeUndefined();
    expect(await read(root, BODY)).toBe("body\n");
  });

  test("replaces an old plain file", async () => {
    const root = await repos.create({ [BODY]: "old\n" });

    await writeMessageFile(root, BODY, "new\n");

    expect(await read(root, BODY)).toBe("new\n");
  });

  test("a worktree's git dir outside the repo is used as given", async () => {
    const base = await repos.create({ "main/.git/worktrees/wt/HEAD": "x\n", "wt/.keep": "" });
    const root = join(base, "wt");
    const path = "../main/.git/worktrees/wt/continuum/pr-body.md";

    expect(await writeMessageFile(root, path, "body\n")).toBeUndefined();
    expect(await readFile(join(base, "main/.git/worktrees/wt/continuum/pr-body.md"), "utf8")).toBe(
      "body\n",
    );
  });

  test("a folder in place of the file is refused", async () => {
    const root = await repos.create({ [`${BODY}/x`]: "x\n" });

    expect(await writeMessageFile(root, BODY, "x\n")).toBe(
      `${BODY} is not a plain file (a symlink, folder or special file); message files must be plain files`,
    );
  });

  test("a continuum that is a file is refused", async () => {
    const root = await repos.create({ ".git/continuum": "x\n" });

    expect(await writeMessageFile(root, BODY, "x\n")).toBe(
      ".git/continuum is not a folder; message files need a folder there",
    );
  });

  test("a missing git dir (not a repo yet) is created, so the file is still written", async () => {
    const root = await repos.create();

    expect(await writeMessageFile(root, BODY, "x\n")).toBeUndefined();
    expect(await read(root, BODY)).toBe("x\n");
  });

  test("a .git that is a plain file (a broken worktree link) is refused", async () => {
    const root = await repos.create({ ".git": "gitdir: nowhere\n" });

    expect(await writeMessageFile(root, BODY, "x\n")).toBe(
      ".git is not a folder; message files need a folder there",
    );
  });
});

describe.runIf(process.platform !== "win32")("writeMessageFile refuses links", () => {
  test("a symlinked message file is refused and its target never touched", async () => {
    const root = await repos.create({ ".git/continuum/.keep": "" });
    const outside = await outsideDir();
    await writeFile(join(outside, "id_rsa"), "SECRET\n");
    await symlink(join(outside, "id_rsa"), join(root, BODY));

    expect(await writeMessageFile(root, BODY, "x\n")).toContain(`${BODY} is not a plain file`);
    expect(await readFile(join(outside, "id_rsa"), "utf8")).toBe("SECRET\n");
  });

  test("a symlinked <gitdir>/continuum is refused; nothing is written through it", async () => {
    const root = await repos.create({ ".git/HEAD": "x\n" });
    const outside = await outsideDir();
    await symlink(outside, join(root, ".git", "continuum"));

    expect(await writeMessageFile(root, BODY, "x\n")).toBe(
      ".git/continuum is a symlink; message files never go through one",
    );
    expect(await readdir(outside)).toEqual([]);
  });

  test("a symlinked git dir is refused", async () => {
    const base = await repos.create();
    const real = await outsideDir();
    await mkdir(join(base, "wt"));
    await symlink(real, join(base, "linked-git"));

    expect(
      await writeMessageFile(join(base, "wt"), "../linked-git/continuum/pr-body.md", "x\n"),
    ).toBe("../linked-git is a symlink; message files never go through one");
    expect(await readdir(real)).toEqual([]);
  });
});
