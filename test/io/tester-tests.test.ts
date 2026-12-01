import { mkdir, open, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  MAX_TESTER_TEST_BYTES,
  MAX_TESTER_TEST_FILES,
  readTesterTests,
} from "../../src/io/tester-tests.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// Reading the Tester folder (SC2, SC5): every file once, never through a symlink at any level,
// at most 500 files of at most 1 MiB, text only. Anything refused is reported, never read.

vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return { ...actual, open: vi.fn(actual.open) };
});

const actualFs = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");

/** Runs `swap` once, just before the first `open` of a path ending in `a.ts`. */
function swapBeforeOpen(swap: () => Promise<void>): void {
  vi.mocked(open).mockImplementation(async (...args: Parameters<typeof open>) => {
    if (String(args[0]).endsWith("a.ts")) {
      vi.mocked(open).mockImplementation(actualFs.open);
      await swap();
    }
    return actualFs.open(...args);
  });
}

const repos = tempRepos();
afterEach(async () => {
  vi.mocked(open).mockReset().mockImplementation(actualFs.open);
  await repos.cleanup();
});

const DIR = "tests/continuum/";

describe("readTesterTests", () => {
  test("reads every file under the folder, sorted, with repo-relative paths", async () => {
    const root = await repos.create({
      "tests/continuum/b.spec.ts": "TC-002",
      "tests/continuum/a/deep/x.spec.ts": "TC-001",
      "tests/other.ts": "TC-009",
    });

    expect(await readTesterTests(root, DIR)).toEqual({
      files: [
        { path: "tests/continuum/a/deep/x.spec.ts", text: "TC-001" },
        { path: "tests/continuum/b.spec.ts", text: "TC-002" },
      ],
      refused: [],
    });
  });

  test("a missing folder has no files", async () => {
    const root = await repos.create({});

    expect(await readTesterTests(root, DIR)).toEqual({ files: [], refused: [] });
  });

  test("the folder name may be given without a trailing slash", async () => {
    const root = await repos.create({ "qa/a.ts": "TC-001" });

    expect((await readTesterTests(root, "qa")).files).toEqual([
      { path: "qa/a.ts", text: "TC-001" },
    ]);
  });

  test("a symlinked file is refused and its target is not read", async () => {
    const root = await repos.create({ "tests/continuum/a.ts": "TC-001", "secret.txt": "TC-777" });
    await symlink(join(root, "secret.txt"), join(root, "tests/continuum/link.ts"));

    expect(await readTesterTests(root, DIR)).toEqual({
      files: [{ path: "tests/continuum/a.ts", text: "TC-001" }],
      refused: [
        { path: "tests/continuum/link.ts", message: "is a symlink; symlinks are not followed" },
      ],
    });
  });

  test("a symlinked subfolder is refused and not listed", async () => {
    const root = await repos.create({ "tests/continuum/a.ts": "TC-001", "src/x.ts": "TC-777" });
    await symlink(join(root, "src"), join(root, "tests/continuum/src"));

    const result = await readTesterTests(root, DIR);

    expect(result.files.map((f) => f.path)).toEqual(["tests/continuum/a.ts"]);
    expect(result.refused).toEqual([
      { path: "tests/continuum/src", message: "is a symlink; symlinks are not followed" },
    ]);
  });

  test.each([["tests/continuum"], ["tests"]])(
    "a symlink at %s (the folder or a parent) refuses the whole read",
    async (linked) => {
      const root = await repos.create({ "real/continuum/a.ts": "TC-001", "real/a.ts": "x" });
      const target = linked === "tests" ? "real" : "real/continuum";
      if (linked === "tests/continuum") await mkdir(join(root, "tests"));
      await symlink(join(root, target), join(root, linked));

      expect(await readTesterTests(root, DIR)).toEqual({
        files: [],
        refused: [{ path: linked, message: "is a symlink; symlinks are not followed" }],
      });
    },
  );

  test("a file over 1 MiB is refused; exactly 1 MiB is read", async () => {
    const root = await repos.create({
      "tests/continuum/big.ts": "a".repeat(MAX_TESTER_TEST_BYTES + 1),
      "tests/continuum/max.ts": "a".repeat(MAX_TESTER_TEST_BYTES),
    });

    const result = await readTesterTests(root, DIR);

    expect(result.files.map((f) => f.path)).toEqual(["tests/continuum/max.ts"]);
    expect(result.refused).toEqual([
      { path: "tests/continuum/big.ts", message: "is larger than 1048576 bytes" },
    ]);
  });

  test.each([
    ["a NUL byte", Buffer.from([0x61, 0x00, 0x62])],
    ["invalid UTF-8", Buffer.from([0xc3, 0x28])],
  ])("a file with %s is not text and is refused", async (_label, bytes) => {
    const root = await repos.create({});
    await mkdir(join(root, DIR), { recursive: true });
    await writeFile(join(root, DIR, "x.png"), bytes);

    expect(await readTesterTests(root, DIR)).toEqual({
      files: [],
      refused: [{ path: "tests/continuum/x.png", message: "is not UTF-8 text" }],
    });
  });

  test("more than 500 files refuses the whole read; exactly 500 is read", async () => {
    const files = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`${DIR}t${String(i)}.ts`, "x"]));
    const atLimit = await repos.create(files(MAX_TESTER_TEST_FILES));
    const over = await repos.create(files(MAX_TESTER_TEST_FILES + 1));

    expect((await readTesterTests(atLimit, DIR)).files).toHaveLength(MAX_TESTER_TEST_FILES);
    expect(await readTesterTests(over, DIR)).toEqual({
      files: [],
      refused: [{ path: "tests/continuum", message: "holds more than 500 files" }],
    });
  });

  test("a file swapped for a symlink after listing is refused (O_NOFOLLOW)", async () => {
    const root = await repos.create({ "tests/continuum/a.ts": "TC-001", "secret.txt": "TC-777" });
    swapBeforeOpen(async () => {
      await rename(join(root, "tests/continuum/a.ts"), join(root, "moved.ts"));
      await symlink(join(root, "secret.txt"), join(root, "tests/continuum/a.ts"));
    });

    expect(await readTesterTests(root, DIR)).toEqual({
      files: [],
      refused: [
        { path: "tests/continuum/a.ts", message: "is a symlink; symlinks are not followed" },
      ],
    });
  });

  test("a parent folder swapped for a symlink after listing is refused", async () => {
    const root = await repos.create({ "tests/continuum/sub/a.ts": "TC-001", "out/a.ts": "TC-777" });
    swapBeforeOpen(async () => {
      await rename(join(root, "tests/continuum/sub"), join(root, "moved"));
      await symlink(join(root, "out"), join(root, "tests/continuum/sub"));
    });

    expect(await readTesterTests(root, DIR)).toEqual({
      files: [],
      refused: [{ path: "tests/continuum/sub/a.ts", message: "moved while being read; not read" }],
    });
  });
});
