import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import { ensureWorkDir, WORK_GITIGNORE_TEXT } from "../../src/io/work-dir.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// D36: Continuum's working files (decision drafts, commit and PR message files) live in
// `.continuum/.work/`, created on demand with a `.gitignore` of `*`, so git ignores the folder
// and the user's own `.gitignore` is never touched. Writes stay inside the repo, never through
// a symlink.

const repos = tempRepos();
const made: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await repos.cleanup();
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const WORK = ".continuum/.work";
const read = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");

async function outsideDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "continuum-outside-"));
  made.push(dir);
  return dir;
}

describe("ensureWorkDir (D36)", () => {
  test("creates the folder and a .gitignore holding *, and reports both", async () => {
    // Arrange
    const root = await repos.create({ ".continuum/config.yaml": "x\n" });

    // Act
    const result = await ensureWorkDir(root);

    // Assert
    expect(result).toEqual({ kind: "ready", created: [`${WORK}/.gitignore`] });
    expect(WORK_GITIGNORE_TEXT).toBe("*\n");
    expect(await read(root, `${WORK}/.gitignore`)).toBe("*\n");
  });

  test("is a no-op on a second run and keeps other files", async () => {
    const root = await repos.create({ [`${WORK}/decision-draft.yaml`]: "what: x\n" });
    await ensureWorkDir(root);

    const again = await ensureWorkDir(root);

    expect(again).toEqual({ kind: "ready", created: [] });
    expect(await read(root, `${WORK}/decision-draft.yaml`)).toBe("what: x\n");
  });

  test("never replaces an existing .gitignore in the work folder", async () => {
    const root = await repos.create({ [`${WORK}/.gitignore`]: "# mine\n*\n" });

    expect(await ensureWorkDir(root)).toEqual({ kind: "ready", created: [] });
    expect(await read(root, `${WORK}/.gitignore`)).toBe("# mine\n*\n");
  });

  test("never touches the repo's own .gitignore", async () => {
    const root = await repos.create({ ".gitignore": "node_modules/\n" });

    await ensureWorkDir(root);

    expect(await read(root, ".gitignore")).toBe("node_modules/\n");
  });
});

describe.runIf(process.platform !== "win32")("ensureWorkDir refuses symlinks (D36, M2)", () => {
  test("a symlinked .continuum/.work is refused and nothing is written through it", async () => {
    const root = await repos.create({ ".continuum/config.yaml": "x\n" });
    const outside = await outsideDir();
    await symlink(outside, join(root, WORK));

    const result = await ensureWorkDir(root);

    expect(result).toEqual({
      kind: "unsafe",
      message: ".continuum/.work is a symlink; working files never go through one",
    });
    expect(await readdir(outside)).toEqual([]);
  });

  test("a symlinked .continuum is refused", async () => {
    const root = await repos.create();
    const outside = await outsideDir();
    await symlink(outside, join(root, ".continuum"));

    const result = await ensureWorkDir(root);

    expect(result).toMatchObject({
      kind: "unsafe",
      message: expect.stringContaining(".continuum is a symlink") as unknown,
    });
    expect(await readdir(outside)).toEqual([]);
  });

  test("a symlinked .gitignore inside the work folder is refused", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK), { recursive: true });
    const outside = await outsideDir();
    await writeFile(join(outside, "target"), "x\n");
    await symlink(join(outside, "target"), join(root, WORK, ".gitignore"));

    const result = await ensureWorkDir(root);

    expect(result).toMatchObject({ kind: "unsafe" });
    expect(await readFile(join(outside, "target"), "utf8")).toBe("x\n");
  });

  test("a work 'folder' that is a file is refused", async () => {
    const root = await repos.create({ [WORK]: "not a folder\n" });

    expect(await ensureWorkDir(root)).toEqual({
      kind: "unsafe",
      message: ".continuum/.work is not a folder; working files need a folder there",
    });
  });
});

describe("ensureWorkDir — races and failures", () => {
  test("a symlink swapped in after the check is refused, not written through", async () => {
    const root = await repos.create();
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ".continuum", ".work")),
    );

    expect(await ensureWorkDir(root)).toEqual({
      kind: "unsafe",
      message: ".continuum/.work is a symlink; working files never go through one",
    });
  });

  test("an unexpected failure is thrown, not hidden", async () => {
    const root = await repos.create();
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(new Error("EIO: simulated"));

    await expect(ensureWorkDir(root)).rejects.toThrow("EIO: simulated");
  });
});
