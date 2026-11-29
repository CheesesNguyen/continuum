import type { FileHandle } from "node:fs/promises";
import { mkdtemp, open, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { writeFileAtomic } from "../../src/io/atomic-write.ts";

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, rename: vi.fn(actual.rename), open: vi.fn(actual.open) };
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
