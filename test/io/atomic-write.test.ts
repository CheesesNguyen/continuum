import type { FileHandle } from "node:fs/promises";
import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  createFileExclusive,
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
  writeFileAtomic,
} from "../../src/io/atomic-write.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    rename: vi.fn(actual.rename),
    open: vi.fn(actual.open),
    lstat: vi.fn(actual.lstat),
  };
});

const actualFs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
const NO_DELAYS = [0, 0, 0, 0, 0] as const;

function fsError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: simulated`), { code });
}

/** Makes the next `open` of a file return a handle whose `method` rejects once. */
function failNextHandle(method: "writeFile" | "sync", error: Error): void {
  vi.mocked(open).mockImplementationOnce(async (...args: Parameters<typeof open>) => {
    const handle: FileHandle = await actualFs.open(...args);
    vi.spyOn(handle, method).mockRejectedValueOnce(error);
    return handle;
  });
}

describe("writeFileAtomic", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "continuum-atomic-"));
  });

  afterEach(async () => {
    vi.mocked(rename).mockReset().mockImplementation(actualFs.rename);
    vi.mocked(open).mockReset().mockImplementation(actualFs.open);
    await rm(dir, { recursive: true, force: true });
  });

  test("writes the text and leaves no temp file behind", async () => {
    // Arrange
    const path = join(dir, "contract.yaml");

    // Act
    await writeFileAtomic(path, "tiêu đề: danh bạ\n");

    // Assert
    expect(await readFile(path, "utf8")).toBe("tiêu đề: danh bạ\n");
    expect(await readdir(dir)).toEqual(["contract.yaml"]);
  });

  test("creates missing parent directories", async () => {
    const path = join(dir, "features", "danh-ba", "contract.yaml");

    await writeFileAtomic(path, "a: 1\n");

    expect(await readFile(path, "utf8")).toBe("a: 1\n");
  });

  test("replaces an existing file", async () => {
    const path = join(dir, "contract.yaml");
    await writeFile(path, "old\n");

    await writeFileAtomic(path, "new\n");

    expect(await readFile(path, "utf8")).toBe("new\n");
  });

  test("leaves no target and no temp file when the rename fails", async () => {
    // Arrange
    const path = join(dir, "contract.yaml");
    vi.mocked(rename).mockRejectedValueOnce(new Error("disk full"));

    // Act
    const write = writeFileAtomic(path, "a: 1\n");

    // Assert
    await expect(write).rejects.toThrow("disk full");
    expect(await readdir(dir)).toEqual([]);
  });

  test("keeps the previous content when the rename fails", async () => {
    const path = join(dir, "contract.yaml");
    await writeFile(path, "old\n");
    vi.mocked(rename).mockRejectedValueOnce(new Error("disk full"));

    await expect(writeFileAtomic(path, "new\n")).rejects.toThrow("disk full");

    expect(await readFile(path, "utf8")).toBe("old\n");
    expect(await readdir(dir)).toEqual(["contract.yaml"]);
  });

  test("leaves no target and no temp file when writing the temp file fails", async () => {
    // Arrange
    const path = join(dir, "contract.yaml");
    failNextHandle("writeFile", fsError("ENOSPC"));

    // Act
    const write = writeFileAtomic(path, "a: 1\n");

    // Assert
    await expect(write).rejects.toThrow("ENOSPC");
    expect(await readdir(dir)).toEqual([]);
  });

  test("leaves no target and no temp file when fsync of the temp file fails", async () => {
    const path = join(dir, "contract.yaml");
    failNextHandle("sync", fsError("EIO"));

    await expect(writeFileAtomic(path, "a: 1\n")).rejects.toThrow("EIO");

    expect(await readdir(dir)).toEqual([]);
  });

  test.each(["EPERM", "EACCES", "EBUSY"])(
    "retries the rename after %s, waiting with bounded backoff",
    async (code) => {
      // Arrange
      const path = join(dir, "contract.yaml");
      const sleep = vi.fn(() => Promise.resolve());
      vi.mocked(rename).mockRejectedValueOnce(fsError(code)).mockRejectedValueOnce(fsError(code));

      // Act
      await writeFileAtomic(path, "a: 1\n", { sleep });

      // Assert
      expect(await readFile(path, "utf8")).toBe("a: 1\n");
      expect(await readdir(dir)).toEqual(["contract.yaml"]);
      expect(sleep.mock.calls).toEqual([[10], [20]]);
    },
  );

  test("gives up after the last retry, cleans up and rethrows", async () => {
    const path = join(dir, "contract.yaml");
    vi.mocked(rename).mockRejectedValue(fsError("EBUSY"));

    const write = writeFileAtomic(path, "a: 1\n", { retryDelaysMs: NO_DELAYS });

    await expect(write).rejects.toThrow("EBUSY");
    expect(rename).toHaveBeenCalledTimes(NO_DELAYS.length + 1);
    expect(await readdir(dir)).toEqual([]);
  });

  test("does not retry a rename error that is not transient", async () => {
    const path = join(dir, "contract.yaml");
    vi.mocked(rename).mockRejectedValueOnce(fsError("EXDEV"));

    await expect(writeFileAtomic(path, "a: 1\n", { retryDelaysMs: NO_DELAYS })).rejects.toThrow(
      "EXDEV",
    );

    expect(rename).toHaveBeenCalledTimes(1);
  });

  test("fsyncs the parent directory after the rename", async () => {
    const path = join(dir, "contract.yaml");

    await writeFileAtomic(path, "a: 1\n");

    expect(vi.mocked(open).mock.calls.map((call) => call[0])).toContain(dir);
  });

  test.each(["EISDIR", "EPERM", "EINVAL"])(
    "ignores %s when the platform refuses to open or fsync a directory",
    async (code) => {
      const path = join(dir, "contract.yaml");
      vi.mocked(open).mockImplementation((file, ...rest) =>
        file === dir ? Promise.reject(fsError(code)) : actualFs.open(file, ...rest),
      );

      await writeFileAtomic(path, "a: 1\n");

      expect(await readFile(path, "utf8")).toBe("a: 1\n");
    },
  );

  test("ignores a refused fsync on an opened directory", async () => {
    const path = join(dir, "contract.yaml");
    vi.mocked(open).mockImplementation(async (file, ...rest) => {
      const handle = await actualFs.open(file, ...rest);
      if (file === dir) vi.spyOn(handle, "sync").mockRejectedValueOnce(fsError("EINVAL"));
      return handle;
    });

    await writeFileAtomic(path, "a: 1\n");

    expect(await readFile(path, "utf8")).toBe("a: 1\n");
  });

  test("rethrows an unexpected error from the directory fsync", async () => {
    const path = join(dir, "contract.yaml");
    vi.mocked(open).mockImplementation((file, ...rest) =>
      file === dir ? Promise.reject(fsError("EIO")) : actualFs.open(file, ...rest),
    );

    await expect(writeFileAtomic(path, "a: 1\n")).rejects.toThrow("EIO");
  });
});

describe.runIf(process.platform !== "win32")("ensureDirInside and findSymlinkBelow", () => {
  let root: string;
  let outside: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "continuum-root-"));
    outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
  });

  afterEach(async () => {
    vi.mocked(lstat).mockReset().mockImplementation(actualFs.lstat);
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  });

  test("creates a nested folder under the root", async () => {
    // Arrange
    const dir = join(root, ".continuum", "features", "demo");

    // Act
    await ensureDirInside(root, dir);

    // Assert
    expect(await readdir(join(root, ".continuum", "features"))).toEqual(["demo"]);
  });

  test("accepts the root itself and a root reached through a symlinked parent", async () => {
    const linkedRoot = join(outside, "link-to-root");
    await symlink(root, linkedRoot);

    await ensureDirInside(linkedRoot, linkedRoot);
    await ensureDirInside(linkedRoot, join(linkedRoot, "a"));

    expect(await readdir(root)).toEqual(["a"]);
  });

  test("refuses a symlinked folder below the root, naming it, and creates nothing", async () => {
    // Arrange
    await mkdir(join(root, ".continuum"));
    await symlink(outside, join(root, ".continuum", "features"));

    // Act
    const creating = ensureDirInside(root, join(root, ".continuum", "features", "demo"));

    // Assert
    await expect(creating).rejects.toMatchObject({
      name: "UnsafePathError",
      reason: "symlink",
      path: join(root, ".continuum", "features"),
    });
    expect(await readdir(outside)).toEqual([]);
  });

  test("refuses a folder that is not under the root", async () => {
    const creating = ensureDirInside(root, join(outside, "x"));

    await expect(creating).rejects.toBeInstanceOf(UnsafePathError);
    await expect(creating).rejects.toMatchObject({ reason: "outside-root" });
    expect(await readdir(outside)).toEqual([]);
  });

  test("refuses when the created folder resolves outside the root (symlink swapped in after the check)", async () => {
    // Arrange: the check sees a plain folder, but the path is really a symlink.
    await symlink(outside, join(root, "swapped"));
    vi.mocked(lstat).mockImplementation(async (path, ...rest) => {
      const info = await actualFs.lstat(path, ...rest);
      if (path === join(root, "swapped")) vi.spyOn(info, "isSymbolicLink").mockReturnValue(false);
      return info;
    });

    // Act
    const creating = ensureDirInside(root, join(root, "swapped", "demo"));

    // Assert
    await expect(creating).rejects.toMatchObject({
      reason: "outside-root",
      path: join(root, "swapped", "demo"),
    });
  });

  test("findSymlinkBelow returns the first symlinked component, or undefined", async () => {
    await mkdir(join(root, "a"));
    await symlink(outside, join(root, "a", "b"));

    expect(await findSymlinkBelow(root, join(root, "a", "b", "c", "d"))).toBe(join(root, "a", "b"));
    expect(await findSymlinkBelow(root, join(root, "a", "missing", "x"))).toBeUndefined();
    expect(await findSymlinkBelow(root, root)).toBeUndefined();
  });

  test("findSymlinkBelow rethrows an unexpected lstat error", async () => {
    vi.mocked(lstat).mockRejectedValueOnce(fsError("EIO"));

    await expect(findSymlinkBelow(root, join(root, "a"))).rejects.toThrow("EIO");
  });
});

describe("createFileExclusive", () => {
  const roots: string[] = [];

  afterEach(async () => {
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  test("creates the file with the text and leaves no temp file", async () => {
    // Arrange
    const root = await mkdtemp(join(tmpdir(), "continuum-exclusive-"));
    roots.push(root);
    const target = join(root, "a", "b.yaml");

    // Act
    const created = await createFileExclusive(root, target, "x: 1\n");

    // Assert
    expect(created).toBe(true);
    expect(await readFile(target, "utf8")).toBe("x: 1\n");
    expect(await readdir(join(root, "a"))).toEqual(["b.yaml"]);
  });

  test("never replaces a file that appeared before the final step, and cleans up", async () => {
    const root = await mkdtemp(join(tmpdir(), "continuum-exclusive-"));
    roots.push(root);
    await writeFile(join(root, "b.yaml"), "theirs\n", "utf8");
    const target = join(root, "b.yaml");

    const created = await createFileExclusive(root, target, "ours\n");

    expect(created).toBe(false);
    expect(await readFile(target, "utf8")).toBe("theirs\n");
    expect(await readdir(root)).toEqual(["b.yaml"]);
  });
  test("rethrows an unexpected error and leaves no temp file", async () => {
    const root = await mkdtemp(join(tmpdir(), "continuum-exclusive-"));
    roots.push(root);
    failNextHandle("sync", fsError("EIO"));

    await expect(createFileExclusive(root, join(root, "b.yaml"), "x\n")).rejects.toThrow("EIO");

    expect(await readdir(root)).toEqual([]);
  });
});
