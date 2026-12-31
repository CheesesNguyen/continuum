import { describe, expect, test } from "vitest";
import { TRACE_UNKNOWN_ID, buildTrace, type TraceInput } from "../../src/diff/trace.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { DevPlan } from "../../src/schemas/dev-plan.ts";
import type { TestSpec } from "../../src/schemas/test-spec.ts";
import type { GateResult } from "../../src/schemas/workflow-state.ts";

// Traceability (SC6, DEV-05): Requirement -> ACs -> test cases -> phase -> files, with gaps.

const ac = (id: string) => ({
  id,
  pattern: "event" as const,
  trigger: "the user submits",
  response: "the system replies",
  provenance: "stated" as const,
});

const contract = {
  schemaVersion: 1,
  requirements: [
    {
      id: "REQ-001",
      kind: "story",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-001.AC-01"), ac("REQ-001.AC-02")],
    },
    {
      id: "REQ-002",
      kind: "story",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-002.AC-01")],
    },
  ],
} as unknown as Contract;

const plan: DevPlan = {
  schemaVersion: 1,
  feature: "reset",
  contractVersion: "v1",
  phases: [
    { id: "P1", title: "Core", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
    { id: "P2", title: "Second", acs: ["REQ-002.AC-01"] },
  ],
} as unknown as DevPlan;

const testSpec = {
  schemaVersion: 1,
  feature: "reset",
  contractVersion: "v1",
  cases: [
    { id: "TC-001", acs: ["REQ-001.AC-01"] },
    { id: "TC-002", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
  ],
} as unknown as TestSpec;

const result = (phase: string, outcome: "passed" | "failed", files?: string[]): GateResult => ({
  gate: "phase",
  step: "implement",
  outcome,
  at: "2026-12-01T00:00:00Z",
  findings: 0,
  phase,
  ...(files ? { changedFiles: files } : {}),
});

const input: TraceInput = {
  contract,
  testSpec,
  plan,
  gateResults: [result("P1", "passed", ["src/a.ts", "src/b.ts"])],
};

describe("buildTrace", () => {
  test("links each AC to its Requirement, test cases, phase and files", () => {
    const trace = buildTrace(input);

    expect(trace.ok).toBe(true);
    if (!trace.ok) return;
    expect(trace.entries[0]).toEqual({
      requirement: "REQ-001",
      ac: "REQ-001.AC-01",
      testCases: ["TC-001", "TC-002"],
      phase: "P1",
      files: ["src/a.ts", "src/b.ts"],
    });
    expect(trace.entries[1]?.testCases).toEqual(["TC-002"]);
  });

  test("lists ACs with no test case and ACs with no code", () => {
    const trace = buildTrace(input);

    expect(trace.ok && trace.gaps).toEqual([
      { ac: "REQ-002.AC-01", gap: "no test case" },
      { ac: "REQ-002.AC-01", gap: "no code" },
    ]);
  });

  test("a failed Gate result's files are not code; the last passed result wins", () => {
    const trace = buildTrace({
      ...input,
      gateResults: [
        result("P1", "passed", ["src/old.ts"]),
        result("P1", "failed", ["src/bad.ts"]),
        result("P1", "passed", ["src/new.ts", "src/old.ts"]),
        result("P2", "failed", ["src/x.ts"]),
      ],
    });

    expect(trace.ok && trace.entries[0]?.files).toEqual(["src/new.ts", "src/old.ts"]);
    expect(trace.ok && trace.entries[2]?.files).toEqual([]);
  });

  test("an AC in no phase has no phase and no code", () => {
    const trace = buildTrace({ ...input, plan: undefined });

    expect(trace.ok && trace.entries[0]?.phase).toBeUndefined();
    expect(trace.ok && trace.gaps.filter((g) => g.gap === "no code")).toHaveLength(3);
  });

  test("with no Test Spec the test cases are none yet and no gap is listed for them", () => {
    const trace = buildTrace({ ...input, testSpec: undefined });

    expect(trace.ok && trace.testSpec).toBe("none yet");
    expect(trace.ok && trace.entries.every((e) => e.testCases.length === 0)).toBe(true);
    expect(trace.ok && trace.gaps.some((g) => g.gap === "no test case")).toBe(false);
  });

  test("a Requirement filter keeps only its ACs", () => {
    const trace = buildTrace({ ...input, query: "REQ-002" });

    expect(trace.ok && trace.entries.map((e) => e.ac)).toEqual(["REQ-002.AC-01"]);
    expect(trace.ok && trace.gaps.every((g) => g.ac === "REQ-002.AC-01")).toBe(true);
  });

  test("an AC filter keeps only that AC", () => {
    const trace = buildTrace({ ...input, query: "REQ-001.AC-02" });

    expect(trace.ok && trace.entries.map((e) => e.ac)).toEqual(["REQ-001.AC-02"]);
  });

  test("an unknown ID is refused", () => {
    const trace = buildTrace({ ...input, query: "REQ-009" });

    expect(trace.ok).toBe(false);
    expect(!trace.ok && trace.code).toBe(TRACE_UNKNOWN_ID);
    expect(!trace.ok && trace.message).toContain("REQ-009");
    expect(TRACE_UNKNOWN_ID).toBe("trace/unknown-id");
  });
});

describe("buildTrace with no DEV state", () => {
  test("lists no `no code` gap but keeps the test-case gaps", () => {
    const result = buildTrace({ contract, testSpec });

    expect(result).toMatchObject({
      ok: true,
      gaps: [{ ac: "REQ-002.AC-01", gap: "no test case" }],
    });
    expect(result.ok && result.entries.every((e) => e.files.length === 0)).toBe(true);
  });
});
