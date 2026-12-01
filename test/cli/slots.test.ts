import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum slots [--json]` (F2, F6): which skill serves each Slot, team binding or Base Skill.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const CONFIG = ".continuum/config.yaml";
const NO_SLOTS = "schemaVersion: 1\nlanguage: vi\n";
const WITH_SLOT = "schemaVersion: 1\nlanguage: vi\nslots:\n  elicit: speckit-clarify\n";
const ALL_SLOTS =
  "schemaVersion: 1\nlanguage: vi\nslots:\n  resolve-review: my-review\n  decompose: my-decompose\n  elicit: my-elicit\n";

interface Envelope {
  readonly ok: boolean;
  readonly data: Record<string, unknown> & { slots?: unknown[] };
  readonly errors: { rule: string; file?: string; line?: number }[];
}

const envelopeOf = (stdout: string): Envelope => JSON.parse(stdout) as Envelope;

async function slots(root: string, ...args: string[]) {
  const io = captureOutput(root);
  const exitCode = await run(["slots", ...args], io.context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

describe("continuum slots --json", () => {
  test("lists the three Base Skills when config.yaml has no slots", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: NO_SLOTS });

    // Act
    const result = await slots(root, "--json");

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelopeOf(result.stdout)).toEqual({
      ok: true,
      data: {
        slots: [
          { slot: "elicit", skill: "continuum-elicit", source: "base" },
          { slot: "decompose", skill: "continuum-decompose", source: "base" },
          { slot: "resolve-review", skill: "continuum-resolve-review", source: "base" },
          { slot: "plan", skill: "continuum-plan", source: "base" },
          { slot: "implement", skill: "continuum-implement", source: "base" },
          { slot: "test-design", skill: "continuum-test-design", source: "base" },
          { slot: "automate", skill: "continuum-test-automate", source: "base" },
        ],
      },
      errors: [],
    });
  });

  test("a team binding replaces only its own Slot", async () => {
    const root = await repos.create({ [CONFIG]: WITH_SLOT });

    const result = await slots(root, "--json");

    expect(envelopeOf(result.stdout).data.slots).toEqual([
      { slot: "elicit", skill: "speckit-clarify", source: "team" },
      { slot: "decompose", skill: "continuum-decompose", source: "base" },
      { slot: "resolve-review", skill: "continuum-resolve-review", source: "base" },
      { slot: "plan", skill: "continuum-plan", source: "base" },
      { slot: "implement", skill: "continuum-implement", source: "base" },
      { slot: "test-design", skill: "continuum-test-design", source: "base" },
      { slot: "automate", skill: "continuum-test-automate", source: "base" },
    ]);
  });

  test("keeps the order elicit, decompose, resolve-review whatever the file order", async () => {
    const root = await repos.create({ [CONFIG]: ALL_SLOTS });

    const result = await slots(root, "--json");

    const entries = envelopeOf(result.stdout).data.slots as { slot: string; source: string }[];
    expect(entries.map((s) => [s.slot, s.source])).toEqual([
      ["elicit", "team"],
      ["decompose", "team"],
      ["resolve-review", "team"],
      ["plan", "base"],
      ["implement", "base"],
      ["test-design", "base"],
      ["automate", "base"],
    ]);
  });

  test("is byte-identical across runs", async () => {
    const root = await repos.create({ [CONFIG]: WITH_SLOT });

    const first = await slots(root, "--json");
    const second = await slots(root, "--json");

    expect(second.stdout).toBe(first.stdout);
  });

  test("exits 2 with a located schema finding for a bad binding name", async () => {
    const root = await repos.create({
      [CONFIG]: "schemaVersion: 1\nlanguage: vi\nslots:\n  elicit: Bad Name\n",
    });

    const result = await slots(root, "--json");

    const envelope = JSON.parse(result.stdout) as { ok: boolean; errors: { rule: string }[] };
    expect(result.exitCode).toBe(2);
    expect(envelope.ok).toBe(false);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["schema/invalid"]);
  });

  test("exits 3 with usage/no-repo outside a repo", async () => {
    const root = await repos.create();

    const result = await slots(root, "--json");

    const envelope = envelopeOf(result.stdout);
    expect(result.exitCode).toBe(3);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["usage/no-repo"]);
  });
});

describe("continuum slots (text)", () => {
  test("prints one line per Slot with its skill and source", async () => {
    const root = await repos.create({ [CONFIG]: WITH_SLOT });

    const result = await slots(root);

    expect(result).toEqual({
      exitCode: 0,
      stdout:
        "elicit: speckit-clarify (team)\n" +
        "decompose: continuum-decompose (base)\n" +
        "resolve-review: continuum-resolve-review (base)\n" +
        "plan: continuum-plan (base)\n" +
        "implement: continuum-implement (base)\n" +
        "test-design: continuum-test-design (base)\n" +
        "automate: continuum-test-automate (base)\n",
      stderr: "",
    });
  });

  test("exits 2 and prints the finding for an invalid config", async () => {
    const root = await repos.create({
      [CONFIG]: "schemaVersion: 1\nlanguage: vi\nslots:\n  x: y\n",
    });

    const result = await slots(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("schema/invalid");
  });
});

describe("continuum slots DEV Slots", () => {
  test("a team binding replaces the plan and implement Slots only", async () => {
    const root = await repos.create({
      [CONFIG]: "schemaVersion: 1\nlanguage: vi\nslots:\n  plan: my-plan\n  implement: my-impl\n",
    });

    const result = await slots(root, "--json");

    const entries = envelopeOf(result.stdout).data.slots as { slot: string; skill: string }[];
    expect(entries.slice(3, 5)).toEqual([
      { slot: "plan", skill: "my-plan", source: "team" },
      { slot: "implement", skill: "my-impl", source: "team" },
    ]);
    expect(entries.slice(0, 3).map((e) => e.skill)).toEqual([
      "continuum-elicit",
      "continuum-decompose",
      "continuum-resolve-review",
    ]);
  });
});

describe("continuum slots Tester Slots", () => {
  test("a team binding replaces the test-design and automate Slots only", async () => {
    const root = await repos.create({
      [CONFIG]:
        "schemaVersion: 1\nlanguage: vi\nslots:\n  test-design: my-design\n  automate: my-auto\n",
    });

    const result = await slots(root, "--json");

    const entries = envelopeOf(result.stdout).data.slots as { source: string }[];
    expect(entries.slice(5)).toEqual([
      { slot: "test-design", skill: "my-design", source: "team" },
      { slot: "automate", skill: "my-auto", source: "team" },
    ]);
    expect(entries.slice(0, 5).map((e) => e.source)).toEqual(Array(5).fill("base"));
  });
});

describe("continuum slots reads only config.yaml (L2)", () => {
  test("a broken feature file does not matter: slots never loads features", async () => {
    // Arrange
    const root = await repos.create({
      [CONFIG]: WITH_SLOT,
      ".continuum/features/alpha/contract.yaml": "feature: [\n",
    });

    // Act
    const result = await slots(root, "--json");

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelopeOf(result.stdout).ok).toBe(true);
  });

  test("a missing config.yaml is file/missing (exit 2), located at config.yaml", async () => {
    const root = await repos.create({ ".continuum/features/.keep": "" });

    const result = await slots(root, "--json");

    expect(result.exitCode).toBe(2);
    const envelope = envelopeOf(result.stdout);
    expect(envelope.errors.map((e) => [e.rule, e.file])).toEqual([["file/missing", CONFIG]]);
  });
});
