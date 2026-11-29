import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  appendGateResult,
  baStateFile,
  newBaState,
  parseState,
  recordGateResult,
  serialiseState,
} from "../../src/io/state.ts";
import type { GateResult } from "../../src/schemas/workflow-state.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const FIRST: GateResult = {
  gate: "readiness",
  step: "publish",
  contractVersion: "v1",
  outcome: "failed",
  at: "2026-11-29T15:04:05Z",
  findings: 2,
};
const SECOND: GateResult = { ...FIRST, contractVersion: "v2", outcome: "passed", findings: 0 };

describe("Workflow state (BA)", () => {
  test("a new BA state has the role, feature, workflow and step the plan fixes", () => {
    const state = newBaState("demo");

    expect(state).toEqual({
      schemaVersion: 1,
      role: "BA",
      feature: "demo",
      workflow: "ba",
      currentStep: "publish",
      gateResults: [],
    });
  });

  test("serialise → parse → serialise is byte-stable", () => {
    const state = appendGateResult(appendGateResult(newBaState("demo"), FIRST), SECOND);

    const text = serialiseState(state);
    const parsed = parseState(text, "state/ba.yaml");

    expect(parsed.ok).toBe(true);
    expect(parsed.ok && serialiseState(parsed.value)).toBe(text);
  });

  test("append keeps earlier entries in order and does not mutate the input", () => {
    const before = appendGateResult(newBaState("demo"), FIRST);

    const after = appendGateResult(before, SECOND);

    expect(after.gateResults).toEqual([FIRST, SECOND]);
    expect(before.gateResults).toEqual([FIRST]);
  });

  test("parseState reports an invalid file instead of throwing", () => {
    const parsed = parseState("schemaVersion: 1\nrole: BA\n", "state/ba.yaml");

    expect(parsed.ok).toBe(false);
  });

  test("recordGateResult creates state/ba.yaml, then appends without touching earlier entries", async () => {
    const root = await repos.create();
    const path = join(root, ".continuum", "features", "demo", "state", "ba.yaml");

    await recordGateResult(root, "demo", undefined, FIRST);
    const afterFirst = await readFile(path, "utf8");
    const loaded = parseState(afterFirst, baStateFile("demo"));
    await recordGateResult(root, "demo", loaded.ok ? loaded.value : undefined, SECOND);
    const afterSecond = await readFile(path, "utf8");

    expect(afterSecond.startsWith(afterFirst.trimEnd())).toBe(true);
    const final = parseState(afterSecond, baStateFile("demo"));
    expect(final.ok && final.value.gateResults).toEqual([FIRST, SECOND]);
  });
});
