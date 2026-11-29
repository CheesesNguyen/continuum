import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { createFileExclusive } from "../../src/cli/commands/init.ts";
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

describe("createFileExclusive", () => {
  test("creates the file with the text and leaves no temp file", async () => {
    // Arrange
    const root = await repos.create();
    const target = join(root, "a", "b.yaml");

    // Act
    const created = await createFileExclusive(target, "x: 1\n");

    // Assert
    expect(created).toBe(true);
    expect(await readFile(target, "utf8")).toBe("x: 1\n");
    expect(await readdir(join(root, "a"))).toEqual(["b.yaml"]);
  });

  test("never replaces a file that appeared before the final step, and cleans up", async () => {
    const root = await repos.create({ "b.yaml": "theirs\n" });
    const target = join(root, "b.yaml");

    const created = await createFileExclusive(target, "ours\n");

    expect(created).toBe(false);
    expect(await readFile(target, "utf8")).toBe("theirs\n");
    expect(await readdir(root)).toEqual(["b.yaml"]);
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
