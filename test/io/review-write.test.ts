// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real git only to
// commit a planted file into `.continuum/.work/`, as a hostile repo would.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { writePageBody, writeReviewState } from "../../src/io/review-write.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import type { ReviewState } from "../../src/schemas/review-state.ts";
import { ReviewState as ReviewStateSchema } from "../../src/schemas/review-state.ts";

const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  made.push(dir);
  return dir;
}

async function repo(): Promise<string> {
  const root = await tempDir("continuum-review-write-");
  await mkdir(join(root, ".continuum", "features", "alpha"), { recursive: true });
  return root;
}

const BODY_DIR = [".continuum", ".work", "review"] as const;
const BODY = "<h1>Alpha</h1>\n";

describe("writePageBody", () => {
  test("writes the body under .continuum/.work/review/ and returns its absolute / path", async () => {
    // Arrange
    const root = await repo();

    // Act
    const result = await writePageBody(root, BODY);

    // Assert
    if (result.kind !== "written") throw new Error(result.message);
    expect(isAbsolute(result.path)).toBe(true);
    expect(result.path).not.toContain("\\");
    expect(result.path.endsWith("/.continuum/.work/review/page-body.xhtml")).toBe(true);
    expect(await readFile(join(root, ...BODY_DIR, "page-body.xhtml"), "utf8")).toBe(BODY);
    expect(await readFile(join(root, ".continuum", ".work", ".gitignore"), "utf8")).toBe("*\n");
  });

  test("replaces an earlier plain body file", async () => {
    // Arrange
    const root = await repo();
    await writePageBody(root, "old\n");

    // Act
    const result = await writePageBody(root, BODY);

    // Assert
    expect(result.kind).toBe("written");
    expect(await readFile(join(root, ...BODY_DIR, "page-body.xhtml"), "utf8")).toBe(BODY);
  });

  describe.runIf(process.platform !== "win32")("never through a link", () => {
    test("a body file that is a symlink: refused, the target untouched", async () => {
      // Arrange
      const root = await repo();
      const outside = await tempDir("continuum-outside-");
      await writeFile(join(outside, "secret"), "SECRET\n");
      await mkdir(join(root, ...BODY_DIR), { recursive: true });
      await symlink(join(outside, "secret"), join(root, ...BODY_DIR, "page-body.xhtml"));

      // Act
      const result = await writePageBody(root, BODY);

      // Assert
      expect(result.kind).toBe("unsafe");
      expect(result.kind === "unsafe" ? result.message : "").toContain(
        ".continuum/.work/review/page-body.xhtml",
      );
      expect(await readFile(join(outside, "secret"), "utf8")).toBe("SECRET\n");
    });

    test("a review folder that is a symlink: refused, nothing written outside", async () => {
      // Arrange
      const root = await repo();
      const outside = await tempDir("continuum-outside-");
      await mkdir(join(root, ".continuum", ".work"), { recursive: true });
      await symlink(outside, join(root, ...BODY_DIR));

      // Act
      const result = await writePageBody(root, BODY);

      // Assert
      expect(result.kind).toBe("unsafe");
      expect(result.kind === "unsafe" ? result.message : "").toContain(".continuum/.work/review");
      await expect(readFile(join(outside, "page-body.xhtml"), "utf8")).rejects.toThrow();
    });

    test("a .work folder that is a symlink: refused", async () => {
      // Arrange
      const root = await repo();
      const outside = await tempDir("continuum-outside-");
      await symlink(outside, join(root, ".continuum", ".work"));

      // Act
      const result = await writePageBody(root, BODY);

      // Assert
      expect(result.kind).toBe("unsafe");
    });
  });

  test("a body path that is a folder: refused", async () => {
    // Arrange
    const root = await repo();
    await mkdir(join(root, ...BODY_DIR, "page-body.xhtml"), { recursive: true });

    // Act
    const result = await writePageBody(root, BODY);

    // Assert
    expect(result.kind).toBe("unsafe");
    expect(result.kind === "unsafe" ? result.message : "").toContain("not a plain file");
  });

  test("a review path that is a file, not a folder: refused", async () => {
    // Arrange
    const root = await repo();
    await mkdir(join(root, ".continuum", ".work"), { recursive: true });
    await writeFile(join(root, ...BODY_DIR), "x");

    // Act
    const result = await writePageBody(root, BODY);

    // Assert
    expect(result.kind).toBe("unsafe");
    expect(result.kind === "unsafe" ? result.message : "").toContain("not a folder");
  });

  test("a tracked body file: refused, a DEV must remove it from git", async () => {
    // Arrange
    const root = await repo();
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: root, stdio: "ignore", env });
    git("init", "-q", "-b", "main");
    await mkdir(join(root, ...BODY_DIR), { recursive: true });
    await writeFile(join(root, ...BODY_DIR, "page-body.xhtml"), "planted\n");
    git("add", "-f", "-A");

    // Act
    const result = await writePageBody(root, BODY);

    // Assert
    expect(result.kind).toBe("unsafe");
    expect(result.kind === "unsafe" ? result.message : "").toContain("tracked by git");
    expect(await readFile(join(root, ...BODY_DIR, "page-body.xhtml"), "utf8")).toBe("planted\n");
  });
});

const STATE: ReviewState = {
  schemaVersion: 1,
  feature: "alpha",
  pageId: "700001",
  publishedBy: "ba.example",
  publications: [
    {
      contractVersion: "v1",
      contentHash: "sha256:5e0f3a1c9b7d2e4f6a8c0b1d3e5f7a9c2b4d6e8f0a1c3e5b7d9f2a4c6e8b0d1f",
      pageVersion: 1,
      recordedAt: "2026-12-01T08:00:00Z",
    },
  ],
};

describe("writeReviewState", () => {
  test("writes state/review.yaml that loads back as the same value", async () => {
    // Arrange
    const root = await repo();

    // Act
    const file = await writeReviewState(root, STATE);

    // Assert
    expect(file).toBe(".continuum/features/alpha/state/review.yaml");
    const text = await readFile(join(root, ...file.split("/")), "utf8");
    const loaded = loadYaml(text, ReviewStateSchema, file);
    expect(loaded.ok ? loaded.value : loaded.errors).toEqual(STATE);
  });

  test.runIf(process.platform !== "win32")(
    "a state folder that is a symlink: throws, nothing written outside",
    async () => {
      // Arrange
      const root = await repo();
      const outside = await tempDir("continuum-outside-");
      await symlink(outside, join(root, ".continuum", "features", "alpha", "state"));

      // Act
      const write = writeReviewState(root, STATE);

      // Assert
      await expect(write).rejects.toThrow(/symlink/);
      await expect(readFile(join(outside, "review.yaml"), "utf8")).rejects.toThrow();
    },
  );
});
