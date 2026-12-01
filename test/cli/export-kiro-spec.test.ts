import { lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

// `continuum export kiro-spec <feature> [--contract-version vN] [--json]` (P3-06, HOST-04): the derived
// Kiro requirements.md. The SC3 "derived" proof lives in test/criteria/sc3-derived-spec.test.ts.

const repos = tempRepos();
afterEach(() => repos.cleanup());

const CONFIG = ".continuum/config.yaml";
const CONTRACT = ".continuum/features/alpha/contract.yaml";
const SPEC = ".kiro/specs/alpha/requirements.md";
const NOW = new Date("2026-12-01T01:02:03Z");

const contractYaml = (title: string): string => `schemaVersion: 1
feature:
  id: alpha
  title: ${title}
requirements:
  - id: REQ-001
    kind: constraint
    title: Sessions expire
    priority: P1
    independentTest: Sign in, wait, act
    provenance: stated
    acceptanceCriteria:
      - id: REQ-001.AC-01
        pattern: ubiquitous
        response: end a session after 30 minutes
        provenance: stated
messages: []
supportingMaterial: []
openQuestions: []
`;

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const read = (root: string, path: string) => readFile(join(root, ...path.split("/")), "utf8");

async function put(root: string, path: string, text: string): Promise<void> {
  const full = join(root, ...path.split("/"));
  await mkdir(join(full, ".."), { recursive: true });
  await writeFile(full, text, "utf8");
}

/** A repo with alpha published as v1 (Alpha) and v2 (Alpha two), and the draft "Alpha three". */
async function publishedRepo(): Promise<string> {
  const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: contractYaml("Alpha") });
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  await put(root, CONTRACT, contractYaml("Alpha two"));
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  await put(root, CONTRACT, contractYaml("Alpha three"));
  return root;
}

interface Envelope {
  ok: boolean;
  data: Record<string, unknown> | null;
  errors: { rule: string; message: string }[];
}

describe("continuum export kiro-spec — what is written", () => {
  test("writes the latest version, not the newer draft, as requirements.md", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`wrote ${SPEC} (alpha v2)\n`);
    const spec = await read(root, SPEC);
    expect(spec).toContain("# Alpha two");
    expect(spec).not.toContain("Alpha three");
    expect(spec).toContain("generated from alpha v2 sha256:");
  });

  test("with --contract-version, writes that published version", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--contract-version", "v1"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(await read(root, SPEC)).toContain("# Alpha\n");
  });

  test("--json gives feature, version, file, edited and unchanged in a fixed order", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.ok).toBe(true);
    expect(Object.entries(envelope.data ?? {})).toEqual([
      ["feature", "alpha"],
      ["version", "v2"],
      ["file", SPEC],
      ["edited", false],
      ["unchanged", false],
    ]);
  });

  test("output is byte-identical across repos with the same history", async () => {
    // Arrange
    const first = await publishedRepo();
    const second = await publishedRepo();

    // Act
    await cli(first, ["export", "kiro-spec", "alpha"]);
    await cli(second, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(await read(first, SPEC)).toBe(await read(second, SPEC));
  });

  test("never creates design.md or tasks.md, and leaves existing ones byte-identical", async () => {
    // Arrange
    const root = await publishedRepo();
    await put(root, ".kiro/specs/alpha/design.md", "my design\r\n");
    await put(root, ".kiro/specs/alpha/tasks.md", "- [x] done\n");

    // Act
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(await read(root, ".kiro/specs/alpha/design.md")).toBe("my design\r\n");
    expect(await read(root, ".kiro/specs/alpha/tasks.md")).toBe("- [x] done\n");
  });

  test("creates no design.md or tasks.md when they are absent", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    await expect(lstat(join(root, ".kiro/specs/alpha/design.md"))).rejects.toThrow();
    await expect(lstat(join(root, ".kiro/specs/alpha/tasks.md"))).rejects.toThrow();
  });
});

describe("continuum export kiro-spec — re-export", () => {
  test("a second export of the same version is unchanged and writes nothing", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha"]);
    const before = await lstat(join(root, SPEC));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.data).toMatchObject({ edited: false, unchanged: true });
    const after = await lstat(join(root, SPEC));
    expect(after.ino).toBe(before.ino);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });

  test("text output says the file is already up to date", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(result.stdout).toBe(`${SPEC} is already up to date (v2)\n`);
  });

  test("overwrites a hand-edited file and reports edited: true", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha"]);
    const generated = await read(root, SPEC);
    await put(root, SPEC, `${generated}\nMy own requirement\n`);

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.data).toMatchObject({ edited: true, unchanged: false });
    expect(await read(root, SPEC)).toBe(generated);
  });

  test("text output notes that a hand-edited file was overwritten", async () => {
    // Arrange
    const root = await publishedRepo();
    await put(root, SPEC, "# my own spec\n");

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(result.stdout).toBe(`wrote ${SPEC} (alpha v2); a hand-edited file was overwritten\n`);
  });

  test("a file with a forged header and another body counts as edited", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha"]);
    const generated = await read(root, SPEC);
    await put(root, SPEC, generated.replace("# Alpha two", "# Forged"));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect((JSON.parse(result.stdout) as Envelope).data).toMatchObject({ edited: true });
  });

  test("an older generated version replaced by a newer export is not an edit", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha", "--contract-version", "v1"]);

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect((JSON.parse(result.stdout) as Envelope).data).toMatchObject({
      version: "v2",
      edited: false,
      unchanged: false,
    });
  });
});

describe("continuum export kiro-spec — refusals", () => {
  test("a feature with no published version exits 3 and says to publish first", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: contractYaml("Alpha") });

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.errors[0]?.rule).toBe("usage/no-version");
    expect(envelope.errors[0]?.message).toContain("run publish first");
    await expect(lstat(join(root, ".kiro"))).rejects.toThrow();
  });

  test("an unknown version exits 3", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, [
      "export",
      "kiro-spec",
      "alpha",
      "--contract-version",
      "v9",
      "--json",
    ]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unknown-version");
  });

  test("an unknown feature exits 3", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["export", "kiro-spec", "beta", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unknown-feature");
  });

  test("a feature name that climbs out of the repo exits 3 and writes nothing", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["export", "kiro-spec", "../x", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    await expect(lstat(join(root, ".kiro"))).rejects.toThrow();
  });

  test("invalid feature files exit 2 and write nothing", async () => {
    // Arrange
    const root = await publishedRepo();
    await put(root, CONTRACT, "not: [valid");

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("nothing exported: fix the problems above first");
    await expect(lstat(join(root, ".kiro"))).rejects.toThrow();
  });

  test("a symlink as requirements.md exits 3 with usage/unsafe-path and its target is untouched", async () => {
    // Arrange
    const root = await publishedRepo();
    await put(root, "elsewhere.txt", "keep me\n");
    await mkdir(join(root, ".kiro/specs/alpha"), { recursive: true });
    await symlink(join(root, "elsewhere.txt"), join(root, SPEC));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unsafe-path");
    expect(await read(root, "elsewhere.txt")).toBe("keep me\n");
  });

  test("a symlinked specs/<feature> folder holding the identical text still exits 3", async () => {
    // Arrange
    const root = await publishedRepo();
    await cli(root, ["export", "kiro-spec", "alpha"]);
    const outside = await repos.create();
    await put(outside, "requirements.md", await read(root, SPEC));
    await rm(join(root, ".kiro/specs/alpha"), { recursive: true });
    await symlink(outside, join(root, ".kiro/specs/alpha"));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.errors[0]?.rule).toBe("usage/unsafe-path");
    expect(envelope.errors[0]?.message).toContain("is a symlink");
  });

  test("a directory as requirements.md is not called a symlink", async () => {
    // Arrange
    const root = await publishedRepo();
    await mkdir(join(root, SPEC), { recursive: true });

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    const message = (JSON.parse(result.stdout) as Envelope).errors[0]?.message ?? "";
    expect(message).toContain("is not a plain file");
    expect(message).not.toContain("symlink");
  });

  test("a directory as requirements.md exits 3 with usage/unsafe-path", async () => {
    // Arrange
    const root = await publishedRepo();
    await mkdir(join(root, SPEC), { recursive: true });

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unsafe-path");
  });

  test("a symlinked .kiro folder exits 3 and writes nothing through it", async () => {
    // Arrange
    const root = await publishedRepo();
    const outside = await repos.create();
    await symlink(outside, join(root, ".kiro"));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unsafe-path");
    await expect(lstat(join(outside, "specs"))).rejects.toThrow();
  });

  test("a symlinked specs/<feature> folder exits 3", async () => {
    // Arrange
    const root = await publishedRepo();
    const outside = await repos.create();
    await mkdir(join(root, ".kiro/specs"), { recursive: true });
    await symlink(outside, join(root, ".kiro/specs/alpha"));

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(3);
    await expect(lstat(join(outside, "requirements.md"))).rejects.toThrow();
  });

  test("--json on a refusal still writes one envelope with ok: false", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: contractYaml("Alpha") });

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.ok).toBe(false);
    expect(envelope.data).toBeNull();
  });
});
