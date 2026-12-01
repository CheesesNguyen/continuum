import type { Contract } from "../schemas/contract.ts";
import type { TestSpec } from "../schemas/test-spec.ts";
import type { DiffEntry } from "./diff.ts";
import { diffContracts } from "./diff.ts";

// Contract Change flags (SC3, TST-03). Pure: which test cases of a Test Spec a newer Contract
// Version puts in doubt. A case is flagged when it lists an AC that was removed, or modified in
// any part except a provenance-only confirmation (`ai-inferred` → `confirmed`, the same rule as
// `classifyVersions`). A change elsewhere in the Requirement (a Field, a Message) flags nothing,
// nor does a Decision. ACs of `to` that no case lists are `uncovered`. Computed, never stored.

export interface FlaggedAc {
  readonly ac: string;
  readonly change: "modified" | "removed";
  readonly aspects: readonly string[];
}

export interface FlaggedCase {
  readonly id: string;
  /** The case's ACs that changed, in the case's own order. */
  readonly acs: readonly FlaggedAc[];
}

export interface TestImpact {
  /** In the Test Spec's order. */
  readonly flagged: readonly FlaggedCase[];
  /** ACs of `to` listed by no case, in Contract order. */
  readonly uncovered: readonly string[];
}

const PROVENANCE = "provenance";

function isConfirmationOnly(entry: DiffEntry): boolean {
  return (
    entry.aspects.length === 1 &&
    entry.aspects[0] === PROVENANCE &&
    entry.before?.[PROVENANCE] === "ai-inferred" &&
    entry.after?.[PROVENANCE] === "confirmed"
  );
}

/** AC ID → how it changed, for every AC removed or modified beyond a confirmation. */
function changedAcs(from: Contract, to: Contract): Map<string, FlaggedAc> {
  const entries = diffContracts(from, to).filter(
    (e) => e.kind === "acceptanceCriterion" && e.change !== "added" && !isConfirmationOnly(e),
  );
  return new Map(
    entries.map((e) => [
      e.itemId,
      {
        ac: e.itemId,
        change: e.change === "removed" ? "removed" : "modified",
        aspects: [...e.aspects],
      },
    ]),
  );
}

/** The cases `spec` (designed on `from`) must review before moving to `to`. */
export function testImpact(spec: TestSpec, from: Contract, to: Contract): TestImpact {
  const changed = changedAcs(from, to);
  const flagged = spec.cases.flatMap((c): FlaggedCase[] => {
    const acs = c.acs.flatMap((id) => {
      const hit = changed.get(id);
      return hit === undefined ? [] : [hit];
    });
    return acs.length === 0 ? [] : [{ id: c.id, acs }];
  });
  const listed = new Set<string>(spec.cases.flatMap((c) => c.acs));
  const uncovered = to.requirements
    .flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id))
    .filter((id) => !listed.has(id));
  return { flagged, uncovered };
}
