import { mkdtemp, readdir, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, minimalContractYaml, tempRepos } from "../helpers/temp-repo.ts";

// `continuum start <feature>` (F1, F6, D1, D25): without --synced and with no BA state it only
// returns the sync plan; with --synced it creates what is missing and sets the Step to elicit.

const repos = tempRepos();
afterEach(async () => {
  vi.restoreAllMocks();
  await repos.cleanup();
});

const NOW = new Date("2026-11-30T09:00:00.000Z");
const CONFIG = ".continuum/config.yaml";
const ALPHA = ".continuum/features/alpha";
const CONTRACT = `${ALPHA}/contract.yaml`;
const STATE = `${ALPHA}/state/ba.yaml`;

const BA_STATE = (step: string) => `schemaVersion: 1
role: BA
feature: alpha
workflow: ba
currentStep: ${step}
gateResults: []
`;

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

async function json(root: string, args: readonly string[]) {
  const result = await cli(root, [...args, "--json"]);
  const envelope = JSON.parse(result.stdout) as {
    ok: boolean;
    data: Record<string, unknown> | null;
    errors: { rule: string; message: string }[];
  };
  return { ...result, envelope };
}

const read = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");

async function listAll(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true });
  return entries.map((entry) => entry.split("\\").join("/")).sort();
}

describe("continuum start — sync first", () => {
  test("on an empty repo without --synced returns the sync plan and writes nothing", async () => {
    // Arrange
    const root = await repos.create();

    // Act
    const result = await json(root, ["start", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.envelope.ok).toBe(true);
    expect(result.envelope.data).toMatchObject({
      feature: "alpha",
      currentStep: null,
      written: [],
      sync: { schemaVersion: 1, kind: "sync", feature: "alpha", branch: "ba/alpha" },
    });
    expect(await listAll(root)).toEqual([]);
  });

  test("text output names the plan and says to repeat with --synced", async () => {
    const root = await repos.create();

    const result = await cli(root, ["start", "alpha"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("--synced");
    expect(result.stdout).toContain("git switch ba/alpha");
    expect(await listAll(root)).toEqual([]);
  });

  test("is byte-identical across runs", async () => {
    const root = await repos.create();

    const first = await cli(root, ["start", "alpha", "--json"]);
    const second = await cli(root, ["start", "alpha", "--json"]);

    expect(second).toEqual(first);
  });
});

describe("continuum start --synced", () => {
  test("on an empty repo creates config.yaml, the Contract skeleton and state at elicit", async () => {
    // Arrange
    const root = await repos.create();

    // Act
    const result = await json(root, ["start", "alpha", "--synced"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toEqual({
      feature: "alpha",
      currentStep: "elicit",
      written: [CONFIG, CONTRACT, STATE],
    });
    expect(await read(root, CONFIG)).toBe(CONFIG_YAML);
    expect(loadYaml(await read(root, CONTRACT), Contract, CONTRACT).ok).toBe(true);
    const state = loadYaml(await read(root, STATE), WorkflowState, STATE);
    expect(state.ok && state.value).toEqual({
      schemaVersion: 1,
      role: "BA",
      feature: "alpha",
      workflow: "ba",
      currentStep: "elicit",
      gateResults: [],
    });
  });

  test("--language en applies to a new config.yaml", async () => {
    const root = await repos.create();

    const result = await cli(root, ["start", "alpha", "--language", "en", "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(await read(root, CONFIG)).toBe("schemaVersion: 1\nlanguage: en\n");
  });

  test("an existing feature keeps its config.yaml and Contract and gains only the state", async () => {
    // Arrange
    const contract = minimalContractYaml("alpha").replace("title: alpha", "title: Alpha draft");
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: contract });

    // Act
    const result = await json(root, ["start", "alpha", "--synced", "--language", "en"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toEqual({
      feature: "alpha",
      currentStep: "elicit",
      written: [STATE],
    });
    expect(await read(root, CONFIG)).toBe(CONFIG_YAML);
    expect(await read(root, CONTRACT)).toBe(contract);
  });

  test("text output lists each file created and the Step", async () => {
    const root = await repos.create();

    const result = await cli(root, ["start", "alpha", "--synced"]);

    expect(result.stdout).toBe(
      `created ${CONFIG}\ncreated ${CONTRACT}\ncreated ${STATE}\nBA Step: elicit\n`,
    );
  });
});

describe("continuum start — resumed feature", () => {
  test.each([[[]], [["--synced"]]])(
    "with a BA state present reports its Step and changes nothing (args %j)",
    async (extra) => {
      // Arrange
      const files = {
        [CONFIG]: CONFIG_YAML,
        [CONTRACT]: minimalContractYaml("alpha"),
        [STATE]: BA_STATE("decompose"),
      };
      const root = await repos.create(files);

      // Act
      const result = await json(root, ["start", "alpha", ...extra]);

      // Assert
      expect(result.exitCode).toBe(0);
      expect(result.envelope.data).toEqual({
        feature: "alpha",
        currentStep: "decompose",
        written: [],
      });
      expect(await read(root, STATE)).toBe(BA_STATE("decompose"));
    },
  );

  test("text output for a resumed feature is the Step only", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [CONTRACT]: minimalContractYaml("alpha"),
      [STATE]: BA_STATE("update"),
    });

    const result = await cli(root, ["start", "alpha"]);

    expect(result).toEqual({ exitCode: 0, stdout: "BA Step: update\n", stderr: "" });
  });
});

describe("continuum start — refusals", () => {
  test("an invalid feature ID is a usage error (exit 3) and writes nothing", async () => {
    const root = await repos.create();

    const result = await json(root, ["start", "Bad Name", "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/invalid-arguments"]);
    expect(await listAll(root)).toEqual([]);
  });

  test("an invalid feature file is refused with exit 2 and nothing is written", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: "schemaVersion: 1\n" });

    const result = await json(root, ["start", "alpha", "--synced"]);

    expect(result.exitCode).toBe(2);
    expect(result.envelope.errors[0]?.rule).toBe("schema/invalid");
    await expect(read(root, STATE)).rejects.toThrow();
  });

  test("a state file with an unknown Step is refused with state/unknown-step", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [CONTRACT]: minimalContractYaml("alpha"),
      [STATE]: BA_STATE("implement"),
    });

    const result = await json(root, ["start", "alpha"]);

    expect(result.exitCode).toBe(2);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["state/unknown-step"]);
  });

  test("text refusal of an invalid ID goes to stderr", async () => {
    const root = await repos.create();

    const result = await cli(root, ["start", "Bad_Name"]);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("invalid feature ID");
  });

  test.runIf(process.platform !== "win32")(
    "a symlinked features folder is refused (exit 2, file/ignored) and nothing is written through it",
    async () => {
      // Arrange
      const root = await repos.create({ [CONFIG]: CONFIG_YAML });
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      await symlink(outside, join(root, ".continuum", "features"));

      // Act
      const result = await json(root, ["start", "alpha", "--synced"]);

      // Assert
      expect(result.exitCode).toBe(2);
      expect(result.envelope.errors.map((e) => e.rule)).toContain("file/ignored");
      expect(await readdir(outside)).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    },
  );

  test("a write refused as unsafe is usage/unsafe-path (exit 3)", async () => {
    // Arrange: a symlink swapped in after the check
    const root = await repos.create();
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ".continuum")),
    );

    // Act
    const result = await json(root, ["start", "alpha", "--synced"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/unsafe-path"]);
  });

  test("a symlinked .continuum is refused (exit 3) before anything is written", async () => {
    const root = await repos.create();
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    await symlink(outside, join(root, ".continuum"));

    const result = await cli(root, ["start", "alpha", "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("exists but is not a directory");
    expect(await readdir(outside)).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });

  test("an unexpected write failure is an internal error (exit 4)", async () => {
    const root = await repos.create();
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(new Error("EIO: simulated"));

    const result = await json(root, ["start", "alpha", "--synced"]);

    expect(result.exitCode).toBe(4);
  });
});

describe("continuum start — the sync plan (D25, H3)", () => {
  test("fetches with the credential helper, then switches or creates the branch, then merges", async () => {
    const root = await repos.create();

    const result = await json(root, ["start", "alpha"]);

    const sync = (result.envelope.data as { sync: { steps: { id: string; argv: string[] }[] } })
      .sync;
    expect(sync.steps.map((s) => s.id)).toEqual(["fetch", "branch", "merge"]);
    expect(sync.steps[0]?.argv).toContain("credential.helper=!gh auth git-credential");
    expect(sync.steps[2]?.argv).toEqual(["git", "merge", "--no-edit", "origin/HEAD"]);
  });
});
