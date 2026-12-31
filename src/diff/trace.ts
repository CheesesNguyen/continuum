import type { Contract } from "../schemas/contract.ts";
import type { DevPlan } from "../schemas/dev-plan.ts";
import type { TestSpec } from "../schemas/test-spec.ts";
import type { GateResult } from "../schemas/workflow-state.ts";

// Traceability (DEV-05): Requirement -> AC -> test cases -> phase -> files. Pure. Test cases are
// read only from the Test Spec (never from the DEV's own unit tests). The file links are what the
// DEV's agent reported at each Phase Gate (known limit), so they are a map, not proof.

/** `trace` was asked for an ID that is not in the Contract Version. */
export const TRACE_UNKNOWN_ID = "trace/unknown-id";

export interface TraceInput {
  readonly contract: Contract;
  readonly testSpec?: TestSpec | undefined;
  readonly plan?: DevPlan | undefined;
  /** Absent with no DEV state: there is no code to miss, so no `no code` gap is listed. */
  readonly gateResults?: readonly GateResult[] | undefined;
  /** A `REQ-…` or `AC-…` ID to narrow the output to. */
  readonly query?: string | undefined;
}

export interface TraceEntry {
  readonly requirement: string;
  readonly ac: string;
  readonly testCases: readonly string[];
  readonly phase?: string;
  readonly files: readonly string[];
}

export interface TraceGap {
  readonly ac: string;
  readonly gap: "no test case" | "no code";
}

export type TraceResult =
  | {
      readonly ok: true;
      /** `none yet` when the feature has no Test Spec. */
      readonly testSpec: "present" | "none yet";
      readonly entries: readonly TraceEntry[];
      readonly gaps: readonly TraceGap[];
    }
  | { readonly ok: false; readonly code: typeof TRACE_UNKNOWN_ID; readonly message: string };

/** Files of the last `passed` Phase Gate result for the phase, in the order reported. */
function filesOfPhase(phase: string, results: readonly GateResult[]): string[] {
  const passed = results.filter((r) => r.phase === phase && r.outcome === "passed");
  return [...(passed.at(-1)?.changedFiles ?? [])];
}

export function buildTrace(input: TraceInput): TraceResult {
  const { contract, testSpec, plan, gateResults, query } = input;
  const all = contract.requirements.flatMap((req) =>
    req.acceptanceCriteria.map((ac) => ({ requirement: req.id, ac: ac.id })),
  );
  const selected =
    query === undefined ? all : all.filter((e) => e.requirement === query || e.ac === query);
  if (selected.length === 0 && query !== undefined) {
    return {
      ok: false,
      code: TRACE_UNKNOWN_ID,
      message: `${TRACE_UNKNOWN_ID}: ${query} is not a Requirement or AC of this Contract Version`,
    };
  }

  const entries = selected.map(({ requirement, ac }): TraceEntry => {
    const testCases = (testSpec?.cases ?? []).filter((c) => c.acs.includes(ac)).map((c) => c.id);
    const phase = plan?.phases.find((p) => p.acs.includes(ac))?.id;
    const files = phase === undefined ? [] : filesOfPhase(phase, gateResults ?? []);
    return phase === undefined
      ? { requirement, ac, testCases, files }
      : { requirement, ac, testCases, phase, files };
  });

  const gaps = entries.flatMap((e): TraceGap[] => [
    ...(testSpec !== undefined && e.testCases.length === 0
      ? [{ ac: e.ac, gap: "no test case" as const }]
      : []),
    ...(gateResults !== undefined && e.files.length === 0
      ? [{ ac: e.ac, gap: "no code" as const }]
      : []),
  ]);

  return { ok: true, testSpec: testSpec === undefined ? "none yet" : "present", entries, gaps };
}
