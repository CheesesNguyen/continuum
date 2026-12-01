import type { Contract } from "../../schemas/contract.ts";
import type { DevPlan } from "../../schemas/dev-plan.ts";

// Plan coverage (SC7): every AC of the Contract Version is in some phase, no phase names an AC
// the version does not have, no phase is empty, and no phase ID or AC is listed twice. Pure:
// `dev plan` refuses a plan with a problem, and `verify` checks the recorded plan again
// (`verify/plan-uncovered`). Messages hold only IDs, never a phase title or other free text.

/** One coverage problem; `rule` is a `dev/*` code. */
export interface PlanProblem {
  readonly rule: "dev/ac-uncovered" | "dev/ac-unknown" | "dev/phase-empty" | "dev/phase-duplicate";
  readonly itemId: string;
  readonly message: string;
}

/** The IDs listed more than once, in first-seen order, with where each was listed. */
function repeated(entries: ReadonlyArray<{ id: string; at: string }>): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  for (const { id, at } of entries) seen.set(id, [...(seen.get(id) ?? []), at]);
  return new Map([...seen].filter(([, places]) => places.length > 1));
}

function duplicates(plan: DevPlan): PlanProblem[] {
  const phases = [...repeated(plan.phases.map((p) => ({ id: p.id, at: p.id }))).keys()].map(
    (id): PlanProblem => ({
      rule: "dev/phase-duplicate",
      itemId: id,
      message: `${id}: phase ID listed twice`,
    }),
  );
  const acs = [...repeated(plan.phases.flatMap((p) => p.acs.map((id) => ({ id, at: p.id }))))].map(
    ([id, places]): PlanProblem => ({
      rule: "dev/phase-duplicate",
      itemId: id,
      message: `${id}: listed twice (${places.join(", ")})`,
    }),
  );
  return [...phases, ...acs];
}

/** The plan's problems against `contract`, in a fixed order: duplicates, empty, unknown, uncovered. */
export function checkPlanCoverage(plan: DevPlan, contract: Contract): PlanProblem[] {
  const known = contract.requirements.flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id));
  const knownSet = new Set<string>(known);
  const listed = new Set<string>(plan.phases.flatMap((p) => p.acs));

  const empty = plan.phases
    .filter((p) => p.acs.length === 0)
    .map((p): PlanProblem => ({
      rule: "dev/phase-empty",
      itemId: p.id,
      message: `${p.id}: lists no AC`,
    }));
  const unknown = plan.phases.flatMap((p) =>
    p.acs
      .filter((id) => !knownSet.has(id))
      .map((id): PlanProblem => ({
        rule: "dev/ac-unknown",
        itemId: id,
        message: `${p.id}: ${id} is not in the Contract Version`,
      })),
  );
  const uncovered = known
    .filter((id) => !listed.has(id))
    .map((id): PlanProblem => ({
      rule: "dev/ac-uncovered",
      itemId: id,
      message: `${id}: no phase completes it`,
    }));
  return [...duplicates(plan), ...empty, ...unknown, ...uncovered];
}
