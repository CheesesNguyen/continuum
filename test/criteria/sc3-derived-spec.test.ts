import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

// SC3 (Phase 3): the Kiro spec stays derived. Editing, deleting or adding anything under
// `.kiro/specs/<feature>/` changes no byte of `.continuum/` and no output of `check`, `status`,
// `diff` or `publish`; a re-export restores the file. The CLI never reads the spec back.

const repos = tempRepos();
afterEach(() => repos.cleanup());

const CONFIG = ".continuum/config.yaml";
const CONTRACT = ".continuum/features/alpha/contract.yaml";
const SPEC_DIR = ".kiro/specs/alpha";
const SPEC = `${SPEC_DIR}/requirements.md`;
const NOW = new Date("2026-12-01T01:02:03Z");

const CONTRACT_YAML = `schemaVersion: 1
feature:
  id: alpha
  title: Alpha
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

async function files(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = `${prefix}${entry.name}`;
      return entry.isDirectory() ? files(join(dir, entry.name), `${path}/`) : [path];
    }),
  );
  return nested.flat().sort();
}

/** Path → sha256 of every file under `.continuum/`. */
async function continuumTree(root: string): Promise<Record<string, string>> {
  const base = join(root, ".continuum");
  const entries = await Promise.all(
    (await files(base)).map(async (path) => {
      const bytes = await readFile(join(base, ...path.split("/")));
      return [path, createHash("sha256").update(bytes).digest("hex")] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** The output of every read-only command that must not depend on the spec. */
async function outputs(root: string): Promise<string[]> {
  const commands = [
    ["check", "alpha", "--json"],
    ["status", "alpha", "--json"],
    ["diff", "alpha", "v1", "v1", "--json"],
    ["publish", "alpha", "--json"],
  ];
  const results = await Promise.all(
    commands.map(async (args) => {
      const result = await cli(root, args);
      return `${args.join(" ")} → ${String(result.exitCode)}\n${result.stdout}${result.stderr}`;
    }),
  );
  return results;
}

async function exportedRepo(): Promise<string> {
  const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: CONTRACT_YAML });
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  expect((await cli(root, ["export", "kiro-spec", "alpha"])).exitCode).toBe(0);
  return root;
}

async function writeUnder(root: string, path: string, text: string): Promise<void> {
  await mkdir(join(root, ".kiro/specs/alpha"), { recursive: true });
  await writeFile(join(root, ...path.split("/")), text, "utf8");
}

describe("SC3: the Kiro spec is derived output", () => {
  const damage: readonly [string, (root: string) => Promise<void>][] = [
    ["editing requirements.md", (root) => writeUnder(root, SPEC, "# I rewrote the spec\n")],
    ["deleting requirements.md", (root) => rm(join(root, SPEC))],
    ["deleting the whole spec folder", (root) => rm(join(root, SPEC_DIR), { recursive: true })],
    ["adding a design.md", (root) => writeUnder(root, `${SPEC_DIR}/design.md`, "# Design\n")],
    ["adding a tasks.md", (root) => writeUnder(root, `${SPEC_DIR}/tasks.md`, "- [ ] a task\n")],
    [
      "adding a file that looks like broken YAML",
      (root) => writeUnder(root, `${SPEC_DIR}/state.yaml`, "schemaVersion: [oops\n  - : :\n"),
    ],
    [
      "turning requirements.md into a symlink",
      async (root) => {
        await rm(join(root, SPEC));
        await symlink(join(root, CONTRACT), join(root, SPEC));
      },
    ],
  ];

  test.each(damage)(
    "%s changes no byte of .continuum/ and no command output",
    async (_name, change) => {
      // Arrange
      const root = await exportedRepo();
      const treeBefore = await continuumTree(root);
      const outputsBefore = await outputs(root);

      // Act
      await change(root);

      // Assert
      expect(await outputs(root)).toEqual(outputsBefore);
      expect(await continuumTree(root)).toEqual(treeBefore);
    },
  );

  test("a repo without any .kiro folder gives the same command output", async () => {
    // Arrange
    const withSpec = await exportedRepo();
    const without = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: CONTRACT_YAML });
    await cli(without, ["publish", "alpha"]);

    // Act
    const [first, second] = [await outputs(withSpec), await outputs(without)];

    // Assert
    expect(first).toEqual(second);
  });

  test("re-export restores the generated text after an edit and reports edited: true", async () => {
    // Arrange
    const root = await exportedRepo();
    const generated = await readFile(join(root, SPEC), "utf8");
    await writeUnder(root, SPEC, "# I rewrote the spec\n");

    // Act
    const result = await cli(root, ["export", "kiro-spec", "alpha", "--json"]);

    // Assert
    expect(JSON.parse(result.stdout)).toMatchObject({ data: { edited: true } });
    expect(await readFile(join(root, SPEC), "utf8")).toBe(generated);
  });

  test("re-export restores a deleted file", async () => {
    // Arrange
    const root = await exportedRepo();
    const generated = await readFile(join(root, SPEC), "utf8");
    await rm(join(root, SPEC_DIR), { recursive: true });

    // Act
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(await readFile(join(root, SPEC), "utf8")).toBe(generated);
  });

  test("the export itself changes no byte of .continuum/", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: CONTRACT_YAML });
    await cli(root, ["publish", "alpha"]);
    const before = await continuumTree(root);

    // Act
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(await continuumTree(root)).toEqual(before);
  });

  test("a draft newer than the latest version is not exported", async () => {
    // Arrange
    const root = await exportedRepo();
    await writeFile(
      join(root, CONTRACT),
      CONTRACT_YAML.replace("title: Alpha", "title: Alpha draft only"),
      "utf8",
    );

    // Act
    await cli(root, ["export", "kiro-spec", "alpha"]);

    // Assert
    expect(await readFile(join(root, SPEC), "utf8")).not.toContain("Alpha draft only");
  });
});
