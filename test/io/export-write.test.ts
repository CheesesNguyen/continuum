import { mkdir, readFile, readlink, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { writeExportFile } from "../../src/io/export-write.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(() => repos.cleanup());

const BYTES = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 255, 128]);

describe("writeExportFile", () => {
  test("writes the bytes under .continuum/.work/export/ and returns the repo-relative path", async () => {
    const root = await repos.create();

    const result = await writeExportFile(root, "alpha-v1.docx", BYTES);

    expect(result).toEqual({ kind: "written", file: ".continuum/.work/export/alpha-v1.docx" });
    const written = await readFile(join(root, ".continuum/.work/export/alpha-v1.docx"));
    expect(Buffer.compare(written, Buffer.from(BYTES))).toBe(0);
  });

  test("creates the work folder with its own .gitignore", async () => {
    const root = await repos.create();

    await writeExportFile(root, "alpha-v1.docx", BYTES);

    expect(await readFile(join(root, ".continuum/.work/.gitignore"), "utf8")).toBe("*\n");
  });

  test("replaces an earlier export of the same name", async () => {
    const root = await repos.create();
    await writeExportFile(root, "alpha-v1.docx", new Uint8Array([1]));

    await writeExportFile(root, "alpha-v1.docx", BYTES);

    const written = await readFile(join(root, ".continuum/.work/export/alpha-v1.docx"));
    expect(Buffer.compare(written, Buffer.from(BYTES))).toBe(0);
  });

  test("refuses a file name with a path in it", async () => {
    const root = await repos.create();

    const result = await writeExportFile(root, "../escape.docx", BYTES);

    expect(result.kind).toBe("unsafe");
  });

  test("refuses an export folder that is a symlink and writes nothing through it", async () => {
    const root = await repos.create();
    const outside = await repos.create();
    await mkdir(join(root, ".continuum/.work"), { recursive: true });
    await symlink(outside, join(root, ".continuum/.work/export"));

    const result = await writeExportFile(root, "alpha-v1.docx", BYTES);

    expect(result.kind).toBe("unsafe");
    await expect(readFile(join(outside, "alpha-v1.docx"))).rejects.toThrow();
  });

  test("refuses a target that is a symlink and leaves the link target untouched", async () => {
    const root = await repos.create();
    const outside = await repos.create({ "secret.txt": "keep" });
    await mkdir(join(root, ".continuum/.work/export"), { recursive: true });
    await symlink(join(outside, "secret.txt"), join(root, ".continuum/.work/export/alpha-v1.docx"));

    const result = await writeExportFile(root, "alpha-v1.docx", BYTES);

    expect(result.kind).toBe("unsafe");
    expect(await readFile(join(outside, "secret.txt"), "utf8")).toBe("keep");
    expect(await readlink(join(root, ".continuum/.work/export/alpha-v1.docx"))).toContain(
      "secret.txt",
    );
  });

  test("refuses a .continuum/.work that is a symlink", async () => {
    const root = await repos.create();
    const outside = await repos.create();
    await mkdir(join(root, ".continuum"), { recursive: true });
    await symlink(outside, join(root, ".continuum/.work"));
    await writeFile(join(outside, "x"), "x");

    const result = await writeExportFile(root, "alpha-v1.docx", BYTES);

    expect(result.kind).toBe("unsafe");
  });
});
