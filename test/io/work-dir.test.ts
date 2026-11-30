import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import {
  ensureWorkDir,
  WORK_GITIGNORE_TEXT,
  workInputProblem,
  writeWorkFile,
} from "../../src/io/work-dir.ts";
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

  test("always owns the .gitignore: different content is overwritten with *", async () => {
    const root = await repos.create({ [`${WORK}/.gitignore`]: "!pr-body.md\n" });

    expect(await ensureWorkDir(root)).toEqual({ kind: "ready", created: [`${WORK}/.gitignore`] });
    expect(await read(root, `${WORK}/.gitignore`)).toBe("*\n");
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
    vi.spyOn(atomicWrite, "ensureDirInside").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ".continuum", ".work")),
    );

    expect(await ensureWorkDir(root)).toEqual({
      kind: "unsafe",
      message: ".continuum/.work is a symlink; working files never go through one",
    });
  });

  test("an unexpected failure is thrown, not hidden", async () => {
    const root = await repos.create();
    vi.spyOn(atomicWrite, "ensureDirInside").mockRejectedValueOnce(new Error("EIO: simulated"));

    await expect(ensureWorkDir(root)).rejects.toThrow("EIO: simulated");
  });
});

// --- Security: every work file must be a plain, untracked file -----------------------------

describe.runIf(process.platform !== "win32")("ensureWorkDir refuses unsafe work files", () => {
  test("a symlinked pr-body.md is refused and listed; its target is never touched", async () => {
    // Arrange
    const root = await repos.create();
    const outside = await outsideDir();
    await writeFile(join(outside, "id_rsa"), "SECRET\n");
    await mkdir(join(root, WORK), { recursive: true });
    await symlink(join(outside, "id_rsa"), join(root, WORK, "pr-body.md"));

    // Act
    const result = await ensureWorkDir(root);

    // Assert
    expect(result).toEqual({
      kind: "unsafe",
      message: `${WORK}/pr-body.md is not a plain file (a symlink, folder or special file); working files must be plain files`,
    });
    expect(await readFile(join(outside, "id_rsa"), "utf8")).toBe("SECRET\n");
  });

  test("every non-plain work file is listed, sorted", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK, "commit-message.txt"), { recursive: true });
    await symlink("/dev/null", join(root, WORK, "decision-draft.yaml"));

    const result = await ensureWorkDir(root);

    expect(result).toMatchObject({ kind: "unsafe" });
    expect(result.kind === "unsafe" && result.message).toContain(
      `${WORK}/commit-message.txt, ${WORK}/decision-draft.yaml are not plain files`,
    );
  });

  test("a .gitignore that is a folder is refused", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK, ".gitignore"), { recursive: true });

    expect(await ensureWorkDir(root)).toMatchObject({
      kind: "unsafe",
      message: expect.stringContaining(`${WORK}/.gitignore is not a plain file`) as unknown,
    });
  });

  test("nothing is written when a check fails", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK), { recursive: true });
    await symlink("/dev/null", join(root, WORK, "pr-body.md"));

    await ensureWorkDir(root);

    expect(await readdir(join(root, WORK))).toEqual(["pr-body.md"]);
  });
});

describe("writeWorkFile (the CLI writes the message files itself)", () => {
  test("creates a plain file with exactly the text", async () => {
    const root = await repos.create();
    await ensureWorkDir(root);

    expect(await writeWorkFile(root, `${WORK}/pr-body.md`, "body\n")).toBeUndefined();
    expect(await read(root, `${WORK}/pr-body.md`)).toBe("body\n");
  });

  test("replaces an old plain file", async () => {
    const root = await repos.create({ [`${WORK}/commit-message.txt`]: "old\n" });

    await writeWorkFile(root, `${WORK}/commit-message.txt`, "new\n");

    expect(await read(root, `${WORK}/commit-message.txt`)).toBe("new\n");
  });

  test.runIf(process.platform !== "win32")(
    "refuses a symlink in place of the file and leaves its target alone",
    async () => {
      const root = await repos.create();
      const outside = await outsideDir();
      await writeFile(join(outside, "target"), "KEEP\n");
      await mkdir(join(root, WORK), { recursive: true });
      await symlink(join(outside, "target"), join(root, WORK, "pr-body.md"));

      const problem = await writeWorkFile(root, `${WORK}/pr-body.md`, "x\n");

      expect(problem).toContain(`${WORK}/pr-body.md is not a plain file`);
      expect(await readFile(join(outside, "target"), "utf8")).toBe("KEEP\n");
    },
  );

  test.runIf(process.platform !== "win32")("refuses a symlinked work folder", async () => {
    const root = await repos.create({ ".continuum/config.yaml": "x\n" });
    const outside = await outsideDir();
    await symlink(outside, join(root, WORK));

    expect(await writeWorkFile(root, `${WORK}/pr-body.md`, "x\n")).toContain(
      `${WORK} is a symlink`,
    );
    expect(await readdir(outside)).toEqual([]);
  });

  test("refuses a folder in place of the file", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK, "pr-body.md"), { recursive: true });

    expect(await writeWorkFile(root, `${WORK}/pr-body.md`, "x\n")).toContain("is not a plain file");
  });
});

describe("workInputProblem (decision add --input)", () => {
  test("a path outside the work folder is never checked", async () => {
    const root = await repos.create();

    expect(await workInputProblem(root, join(root, "drafts", "d.yaml"))).toBeUndefined();
    expect(await workInputProblem(root, join(root, WORK))).toBeUndefined();
  });

  test("a missing or plain draft in the work folder is fine", async () => {
    const root = await repos.create({ [`${WORK}/other.yaml`]: "x\n" });

    expect(await workInputProblem(root, join(root, WORK, "other.yaml"))).toBeUndefined();
    expect(await workInputProblem(root, join(root, WORK, "missing.yaml"))).toBeUndefined();
  });

  test("a folder under any name in the work folder is refused", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK, "drafts.yaml"), { recursive: true });

    expect(await workInputProblem(root, join(root, WORK, "drafts.yaml"))).toBe(
      `${WORK}/drafts.yaml is not a plain file (a symlink, folder or special file); working files must be plain files`,
    );
  });

  test.runIf(process.platform !== "win32")("a symlink under any name is refused", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK), { recursive: true });
    await symlink("/dev/null", join(root, WORK, "other.yaml"));

    expect(await workInputProblem(root, join(root, WORK, "other.yaml"))).toBe(
      `${WORK}/other.yaml is a symlink; working files never go through one`,
    );
  });

  test.runIf(process.platform !== "win32")("an unsafe folder is reported first", async () => {
    const root = await repos.create();
    await mkdir(join(root, WORK), { recursive: true });
    await symlink("/dev/null", join(root, WORK, "pr-body.md"));

    expect(await workInputProblem(root, join(root, WORK, "decision-draft.yaml"))).toContain(
      `${WORK}/pr-body.md is not a plain file`,
    );
  });
});
