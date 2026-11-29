import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos, writeRepoFiles } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(repos.cleanup);

const CONFIG = ".continuum/config.yaml";
const CONTRACT = ".continuum/features/password-reset/contract.yaml";

const read = (root: string, relative: string) =>
  readFile(join(root, ...relative.split("/")), "utf8");

describe("continuum init", () => {
  test("creates config.yaml with language vi by default and nothing else", async () => {
    // Arrange
    const root = await repos.create();
    const io = captureOutput(root);

    // Act
    const exitCode = await run(["init"], io.context);

    // Assert
    expect(exitCode).toBe(0);
    expect(await read(root, CONFIG)).toBe(CONFIG_YAML);
    expect(await readdir(join(root, ".continuum"))).toEqual(["config.yaml"]);
    expect(io.stdout()).toBe(`created ${CONFIG}\n`);
    expect(io.stderr()).toBe("");
  });

  test("writes the chosen language", async () => {
    const root = await repos.create();
    const io = captureOutput(root);

    const exitCode = await run(["init", "--language", "en"], io.context);

    expect(exitCode).toBe(0);
    expect(await read(root, CONFIG)).toBe("schemaVersion: 1\nlanguage: en\n");
  });

  test("rejects a language other than vi or en with exit 3 and writes nothing", async () => {
    const root = await repos.create();
    const io = captureOutput(root);

    const exitCode = await run(["init", "--language", "fr"], io.context);

    expect(exitCode).toBe(3);
    expect(await readdir(root)).toEqual([]);
  });

  test("with --feature also creates a contract skeleton that parses with the Contract schema", async () => {
    const root = await repos.create();
    const io = captureOutput(root);

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(0);
    const loaded = loadYaml(await read(root, CONTRACT), Contract, CONTRACT);
    expect(loaded).toEqual({
      ok: true,
      value: {
        schemaVersion: 1,
        feature: { id: "password-reset", title: "password-reset" },
        requirements: [],
        messages: [],
        supportingMaterial: [],
        openQuestions: [],
      },
    });
    expect(await readdir(join(root, ".continuum", "features", "password-reset"))).toEqual([
      "contract.yaml",
    ]);
    expect(io.stdout()).toBe(`created ${CONFIG}\ncreated ${CONTRACT}\n`);
  });

  test("adds a feature to an initialised repo, found from a subdirectory, keeping config.yaml", async () => {
    const root = await repos.create({ [CONFIG]: "schemaVersion: 1\nlanguage: en\n", "src/x": "" });
    const io = captureOutput(join(root, "src"));

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(0);
    expect(await read(root, CONFIG)).toBe("schemaVersion: 1\nlanguage: en\n");
    expect(io.stdout()).toBe(`created ${CONTRACT}\n`);
  });

  test("never overwrites an existing config.yaml: exit 3 naming the file", async () => {
    const root = await repos.create({ [CONFIG]: "custom: true\n" });
    const io = captureOutput(root);

    const exitCode = await run(["init"], io.context);

    expect(exitCode).toBe(3);
    expect(await read(root, CONFIG)).toBe("custom: true\n");
    expect(io.stderr()).toBe(`continuum: ${CONFIG} already exists; init never overwrites files\n`);
  });

  test("refuses --language when config.yaml already exists rather than ignoring it", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    const io = captureOutput(root);

    const exitCode = await run(["init", "--language", "en", "--feature", "x"], io.context);

    expect(exitCode).toBe(3);
    expect(io.stderr()).toBe(`continuum: ${CONFIG} already exists; init never overwrites files\n`);
    expect(await readdir(join(root, ".continuum"))).toEqual(["config.yaml"]);
  });

  test("never overwrites an existing contract and writes nothing else", async () => {
    const root = await repos.create({ [CONTRACT]: "keep: me\n" });
    const io = captureOutput(root);

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(3);
    expect(await read(root, CONTRACT)).toBe("keep: me\n");
    expect(await readdir(join(root, ".continuum"))).toEqual(["features"]);
    expect(io.stderr()).toBe(
      `continuum: ${CONTRACT} already exists; init never overwrites files\n`,
    );
  });

  test.each(["Password_Reset", "x-", "a".repeat(65)])(
    "rejects the invalid feature ID %s with exit 3 and writes nothing",
    async (id) => {
      const root = await repos.create();
      const io = captureOutput(root);

      const exitCode = await run(["init", "--feature", id], io.context);

      expect(exitCode).toBe(3);
      expect(await readdir(root)).toEqual([]);
      expect(io.stderr()).toMatch(/^continuum: invalid feature ID /);
    },
  );
});

describe("continuum init — repo boundaries", () => {
  test("in a nested git repository, initialises that repository, not the outer one", async () => {
    // Arrange
    const outer = await repos.create({ ".git/HEAD": "x", [CONFIG]: CONFIG_YAML });
    const inner = join(outer, "inner");
    await writeRepoFiles(outer, { "inner/.git/HEAD": "x", "inner/src/x.ts": "" });
    const io = captureOutput(join(inner, "src"));

    // Act
    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    // Assert
    expect(exitCode).toBe(0);
    expect(await read(inner, CONTRACT)).toContain("id: password-reset");
    expect(await read(inner, CONFIG)).toBe(CONFIG_YAML);
    expect(await readdir(join(outer, ".continuum"))).toEqual(["config.yaml"]);
  });

  test("from a subfolder of a git repository, initialises at the git root", async () => {
    const root = await repos.create({ ".git/HEAD": "x", "src/deep/x.ts": "" });
    const io = captureOutput(join(root, "src", "deep"));

    const exitCode = await run(["init"], io.context);

    expect(exitCode).toBe(0);
    expect(await read(root, CONFIG)).toBe(CONFIG_YAML);
  });

  test("refuses with exit 3 when .continuum is a file, not a directory", async () => {
    const root = await repos.create({ ".continuum": "oops" });
    const io = captureOutput(root);

    const exitCode = await run(["init"], io.context);

    expect(exitCode).toBe(3);
    expect(io.stderr()).toBe(
      `continuum: ${join(root, ".continuum")} exists but is not a directory; remove or rename it\n`,
    );
  });
});

describe("continuum init — concurrent runs", () => {
  test("when two inits race for the same file, exactly one creates it and the other exits 3", async () => {
    // Arrange: both runs pass the existence check before either writes.
    const root = await repos.create();
    const first = captureOutput(root);
    const second = captureOutput(root);

    // Act
    const codes = await Promise.all([
      run(["init", "--language", "en"], first.context),
      run(["init", "--language", "vi"], second.context),
    ]);

    // Assert
    expect([...codes].sort()).toEqual([0, 3]);
    const loser = codes[0] === 3 ? first : second;
    expect(loser.stderr()).toBe(
      `continuum: ${CONFIG} already exists; init never overwrites files\n`,
    );
    expect(await read(root, CONFIG)).toBe(
      codes[0] === 0 ? "schemaVersion: 1\nlanguage: en\n" : CONFIG_YAML,
    );
    expect(await readdir(join(root, ".continuum"))).toEqual(["config.yaml"]);
  });
});

describe.runIf(process.platform !== "win32")("continuum init — symlinks", () => {
  let outside: string;

  beforeEach(async () => {
    outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
  });

  afterEach(async () => {
    await rm(outside, { recursive: true, force: true });
  });

  test("refuses a symlinked .continuum with exit 3 and creates nothing outside", async () => {
    // Arrange
    const root = await repos.create({ ".git/HEAD": "x" });
    await symlink(outside, join(root, ".continuum"));
    const io = captureOutput(root);

    // Act
    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    // Assert
    expect(exitCode).toBe(3);
    expect(await readdir(outside)).toEqual([]);
    expect(io.stdout()).toBe("");
  });

  test("refuses a symlinked features/ folder with exit 3, naming it, and writes nothing", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await symlink(outside, join(root, ".continuum", "features"));
    const io = captureOutput(root);

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(3);
    expect(await readdir(outside)).toEqual([]);
    expect(io.stdout()).toBe("");
    expect(io.stderr()).toBe(
      "continuum: .continuum/features is a symlink; init never writes through symlinks\n",
    );
  });

  test("refuses a symlinked feature folder, before writing config.yaml", async () => {
    const root = await repos.create({ ".git/HEAD": "x" });
    await mkdir(join(root, ".continuum", "features"), { recursive: true });
    await symlink(outside, join(root, ".continuum", "features", "password-reset"));
    const io = captureOutput(root);

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(3);
    expect(await readdir(outside)).toEqual([]);
    expect(await readdir(join(root, ".continuum"))).toEqual(["features"]);
    expect(io.stderr()).toBe(
      "continuum: .continuum/features/password-reset is a symlink; init never writes through symlinks\n",
    );
  });

  test("still works when the repo itself is reached through a symlinked parent", async () => {
    const root = await repos.create({ ".git/HEAD": "x" });
    const linked = join(outside, "repo");
    await symlink(root, linked);
    const io = captureOutput(linked);

    const exitCode = await run(["init", "--feature", "password-reset"], io.context);

    expect(exitCode).toBe(0);
    expect(await read(root, CONTRACT)).toContain("id: password-reset");
  });
});

describe("continuum init — a symlink swapped in after the check", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("exits 3 with the helper's message when the write-time check refuses", async () => {
    // Arrange: the up-front check passes; the folder check at write time then refuses.
    const root = await repos.create({ ".git/HEAD": "x" });
    const outside = join(root, "..", "elsewhere");
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("outside-root", outside),
    );
    const io = captureOutput(root);

    // Act
    const exitCode = await run(["init"], io.context);

    // Assert
    expect(exitCode).toBe(3);
    expect(io.stderr()).toBe(
      `continuum: ${outside} is outside the repository; init never writes there\n`,
    );
    expect(await readdir(root)).toEqual([".git"]);
  });
});
