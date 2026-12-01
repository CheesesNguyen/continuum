import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import * as stateIo from "../../src/io/state.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { BA_STEPS, BA_TRANSITIONS } from "../../src/workflow/ba-steps.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, minimalContractYaml, tempRepos } from "../helpers/temp-repo.ts";

// `continuum step <feature> <step>` (F1, F6, D1, D25, D26): legal moves are written atomically,
// illegal ones refused; leaving decompose records a readiness result; update needs --synced.

const repos = tempRepos();
afterEach(async () => {
  vi.restoreAllMocks();
  await repos.cleanup();
});

const NOW = new Date("2026-11-30T09:15:30.123Z");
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

/** A git config with the `origin` remote, so `step update` emits a sync plan (C1). */
const WITH_ORIGIN = { ".git/config": '[remote "origin"]\n\turl = https://example.invalid/x.git\n' };

const repoAt = (
  step: string | undefined,
  contract = minimalContractYaml("alpha"),
  extra: Record<string, string> = WITH_ORIGIN,
) =>
  repos.create({
    [CONFIG]: CONFIG_YAML,
    [CONTRACT]: contract,
    ...(step === undefined ? {} : { [STATE]: BA_STATE(step) }),
    ...extra,
  });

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

async function stateOf(root: string): Promise<WorkflowState> {
  const loaded = loadYaml(await read(root, STATE), WorkflowState, STATE);
  if (!loaded.ok) throw new Error("state/ba.yaml does not load");
  return loaded.value;
}

/** Synced only where it matters: entering update needs --synced to write. */
const argsFor = (to: string) =>
  to === "update" ? ["step", "alpha", to, "--synced"] : ["step", "alpha", to];

const PAIRS = BA_STEPS.flatMap((from) => BA_STEPS.map((to) => [from, to] as const));

describe("continuum step — every pair of the table", () => {
  test.each(PAIRS)("%s → %s", async (from, to) => {
    // Arrange
    const root = await repoAt(from);

    // Act
    const result = await json(root, argsFor(to));

    // Assert
    const legal = BA_TRANSITIONS[from];
    if (from === to) {
      expect(result.exitCode).toBe(0);
      expect(await read(root, STATE)).toBe(BA_STATE(from));
    } else if (legal.includes(to)) {
      expect(result.exitCode).toBe(0);
      expect((await stateOf(root)).currentStep).toBe(to);
    } else {
      expect(result.exitCode).toBe(3);
      expect(result.envelope.errors.map((e) => e.rule)).toEqual(["step/illegal-transition"]);
      expect(result.envelope.errors[0]?.message).toContain(legal.join(", "));
      expect(await read(root, STATE)).toBe(BA_STATE(from));
    }
  });
});

describe("continuum step — output", () => {
  test("a legal move reports from and to, and no gate result outside decompose", async () => {
    const root = await repoAt("elicit");

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.envelope).toEqual({
      ok: true,
      data: { feature: "alpha", from: "elicit", to: "decompose" },
      errors: [],
    });
    expect((await stateOf(root)).gateResults).toEqual([]);
  });

  test("leaving decompose appends a readiness result, recorded not required", async () => {
    // Arrange: the minimal Contract has no Requirement, so the Gate fails with one finding
    const root = await repoAt("decompose");

    // Act
    const result = await json(root, ["step", "alpha", "elicit"]);

    // Assert
    const gateResult = {
      gate: "readiness",
      step: "decompose",
      outcome: "failed",
      at: "2026-11-30T09:15:30Z",
      findings: 1,
    };
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toEqual({
      feature: "alpha",
      from: "decompose",
      to: "elicit",
      gateResult,
    });
    expect(await stateOf(root)).toMatchObject({ currentStep: "elicit", gateResults: [gateResult] });
  });

  test("text output names the move and the Gate result", async () => {
    const root = await repoAt("decompose");

    const result = await cli(root, ["step", "alpha", "publish"]);

    expect(result).toEqual({
      exitCode: 0,
      stdout: "BA Step: decompose → publish (readiness: 1 finding)\n",
      stderr: "",
    });
  });

  test("moving to the current Step is a no-op that exits 0", async () => {
    const root = await repoAt("elicit");

    const result = await cli(root, ["step", "alpha", "elicit"]);

    expect(result).toEqual({ exitCode: 0, stdout: "BA Step: elicit (unchanged)\n", stderr: "" });
  });

  test("output is byte-identical across runs on equal repos", async () => {
    const first = await json(await repoAt("decompose"), ["step", "alpha", "publish"]);
    const second = await json(await repoAt("decompose"), ["step", "alpha", "publish"]);

    expect(second.stdout).toBe(first.stdout);
  });
});

describe("continuum step update — sync first", () => {
  test.each(["publish", "resolve-review"])(
    "from %s without --synced returns the sync plan and writes nothing",
    async (from) => {
      // Arrange
      const root = await repoAt(from);

      // Act
      const result = await json(root, ["step", "alpha", "update"]);

      // Assert
      expect(result.exitCode).toBe(0);
      expect(result.envelope.data).toMatchObject({
        feature: "alpha",
        from,
        to: "update",
        sync: { kind: "sync", feature: "alpha", branch: "ba/alpha" },
      });
      expect(await read(root, STATE)).toBe(BA_STATE(from));
    },
  );

  test("an illegal update is refused before any sync plan", async () => {
    const root = await repoAt("elicit");

    const result = await json(root, ["step", "alpha", "update"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["step/illegal-transition"]);
  });

  test("text output of the sync plan says to repeat with --synced", async () => {
    const root = await repoAt("publish");

    const result = await cli(root, ["step", "alpha", "update"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("--synced");
    expect(await read(root, STATE)).toBe(BA_STATE("publish"));
  });
});

describe("continuum step — refusals", () => {
  test("no BA state: step/no-state (exit 3) telling to run start", async () => {
    const root = await repoAt(undefined);

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["step/no-state"]);
    expect(result.envelope.errors[0]?.message).toContain("continuum start alpha");
  });

  test("an unknown Step name is usage/invalid-arguments", async () => {
    const root = await repoAt("elicit");

    const result = await json(root, ["step", "alpha", "implement"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/invalid-arguments"]);
  });

  test("invalid files are refused with exit 2 and the state is unchanged", async () => {
    const root = await repoAt("elicit", "schemaVersion: 1\n");

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(2);
    expect(await read(root, STATE)).toBe(BA_STATE("elicit"));
  });

  test("an unknown feature is usage/unknown-feature", async () => {
    const root = await repoAt("elicit");

    const result = await json(root, ["step", "beta", "decompose"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/unknown-feature"]);
  });

  test("text refusal goes to stderr", async () => {
    const root = await repoAt(undefined);

    const result = await cli(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("continuum start alpha");
  });
});

describe("continuum step — unsafe writes", () => {
  test("a state folder that became a symlink is usage/unsafe-path (exit 3)", async () => {
    const root = await repoAt("elicit");
    vi.spyOn(stateIo, "writeBaState").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ALPHA, "state")),
    );

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/unsafe-path"]);
  });

  test("an unexpected write failure is an internal error (exit 4)", async () => {
    const root = await repoAt("elicit");
    vi.spyOn(stateIo, "writeBaState").mockRejectedValueOnce(new Error("EIO: simulated"));

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(4);
  });
});

describe("continuum step update — no origin remote (C1)", () => {
  test("moves to update at once and says the sync was skipped", async () => {
    // Arrange
    const root = await repoAt("publish", undefined, {});

    // Act
    const result = await json(root, ["step", "alpha", "update"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toEqual({
      feature: "alpha",
      from: "publish",
      to: "update",
      syncSkipped: "no-remote",
    });
    expect(await read(root, STATE)).toBe(BA_STATE("update"));
  });

  test("text output says it works locally", async () => {
    const root = await repoAt("resolve-review", undefined, {});

    const result = await cli(root, ["step", "alpha", "update"]);

    expect(result.stdout).toBe(
      "no origin remote: nothing to sync, working locally\nBA Step: resolve-review → update\n",
    );
  });

  test("other moves never report a skipped sync", async () => {
    const root = await repoAt("elicit", undefined, {});

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.envelope.data).not.toHaveProperty("syncSkipped");
  });

  test("is byte-identical across runs", async () => {
    const first = await json(await repoAt("publish", undefined, {}), ["step", "alpha", "update"]);
    const second = await json(await repoAt("publish", undefined, {}), ["step", "alpha", "update"]);

    expect(second.stdout).toBe(first.stdout);
  });
});

describe("continuum step update — merge in progress (H6)", () => {
  const MERGING = { ...WITH_ORIGIN, ".git/MERGE_HEAD": "0123abcd\n" };
  const CONFLICTED = `${minimalContractYaml("alpha")}<<<<<<< HEAD\nx: 1\n=======\nx: 2\n>>>>>>> origin/HEAD\n`;

  test("markers left: exit 3, the conflicted files and a merge-abort plan", async () => {
    const root = await repoAt("update", CONFLICTED, MERGING);

    const result = await json(root, ["step", "alpha", "update", "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["sync/merge-in-progress"]);
    expect(result.envelope.data).toMatchObject({
      feature: "alpha",
      conflicts: [CONTRACT],
      plan: { kind: "merge-abort" },
    });
  });

  test("markers resolved: a merge-finish plan, and the state is not touched", async () => {
    const root = await repoAt("publish", undefined, MERGING);

    const result = await json(root, ["step", "alpha", "update"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.data).toMatchObject({
      conflicts: [],
      plan: { kind: "merge-finish", files: [CONFIG, CONTRACT, STATE] },
    });
    expect(await read(root, STATE)).toBe(BA_STATE("publish"));
  });

  test.each([
    ["elicit", "decompose"],
    ["publish", "resolve-review"],
  ])("every move is refused during a merge: %s → %s (N2)", async (from, to) => {
    const root = await repoAt(from, undefined, MERGING);

    const result = await json(root, ["step", "alpha", to]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["sync/merge-in-progress"]);
    expect(await read(root, STATE)).toBe(BA_STATE(from));
  });

  test("markers left in the files give sync/merge-in-progress, never yaml/syntax (N2)", async () => {
    const root = await repoAt("publish", CONFLICTED, MERGING);

    const result = await json(root, ["step", "alpha", "resolve-review"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["sync/merge-in-progress"]);
    expect(result.envelope.data).toMatchObject({
      conflicts: [CONTRACT],
      abortPlan: { kind: "merge-abort" },
    });
  });

  test("an unknown feature during a merge is still usage/unknown-feature", async () => {
    const root = await repoAt("publish", undefined, MERGING);

    const result = await json(root, ["step", "beta", "update"]);

    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/unknown-feature"]);
  });
});

describe("continuum step — the work folder (D36)", () => {
  test("a move that writes the state also creates .continuum/.work/", async () => {
    const root = await repoAt("elicit");

    const result = await json(root, ["step", "alpha", "decompose"]);

    expect(result.exitCode).toBe(0);
    expect(await read(root, ".continuum/.work/.gitignore")).toBe("*\n");
  });

  test("a move to the current Step writes nothing", async () => {
    const root = await repoAt("elicit");

    await json(root, ["step", "alpha", "elicit"]);

    await expect(read(root, ".continuum/.work/.gitignore")).rejects.toThrow();
  });
});

const TIE_DEC = "DEC-20261129-bbbb";
const TIE_CONFIG = `${CONFIG_YAML}requiredReviewers:
  - { id: qa, name: Test Lead, role: Tester, confluenceUser: test.lead }
tieBreaker: qa
`;
const conflictContract = (base: string) =>
  base.replace(
    "openQuestions: []",
    `openQuestions:\n  - id: OQ-001\n    kind: reviewer-conflict\n    question: Which limit applies?\n    resolvedBy: ${TIE_DEC}`,
  );
const tieDecision = `schemaVersion: 1
id: ${TIE_DEC}
feature: alpha
what: The first limit applies
raisedBy: Elicit
decidedBy: Product Owner
why: It is the stricter one
provenance: confirmed
resolves: [OQ-001]
createdAt: 2026-11-29T10:00:00Z
`;

describe("continuum step — tie-breaker (REV-06)", () => {
  const leaveDecompose = async (config: string) => {
    const root = await repos.create({
      [CONFIG]: config,
      [CONTRACT]: conflictContract(minimalContractYaml("alpha")),
      [`${ALPHA}/decisions/${TIE_DEC}.yaml`]: tieDecision,
      [STATE]: BA_STATE("decompose"),
    });
    await cli(root, ["step", "alpha", "publish"]);
    return (await stateOf(root)).gateResults[0]?.findings ?? -1;
  };

  test("a reviewer-conflict decided by someone else adds a finding to the recorded result", async () => {
    const without = await leaveDecompose(CONFIG_YAML);
    const withTieBreaker = await leaveDecompose(TIE_CONFIG);

    expect(withTieBreaker).toBe(without + 1);
  });
});
