import { classifyVersions } from "../../diff/classify.ts";
import type { Config } from "../../schemas/config.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import type { Decision } from "../../schemas/decision.ts";
import type { DevPlan } from "../../schemas/dev-plan.ts";
import type { Escalation } from "../../schemas/escalation.ts";
import type { GateResult, WorkflowState } from "../../schemas/workflow-state.ts";
import { latestVersion, versionNumber } from "../../version/publish.ts";
import type { Finding } from "../report.ts";
import { checkPlanCoverage } from "../rules/plan-coverage.ts";

// The `verify` rules on one feature's DEV records (P5-11). Pure. The DEV's Contract Version, its
// content and the answering Decisions come from the base tree; the head's records (state, plan,
// Gate results, Escalations) are agent-written, so they can only make a rule fail.

/** One feature as `verify` reads it from a tree. */
export interface VerifyFeature {
  readonly id: string;
  readonly versions: readonly ContractVersion[];
  readonly decisions: readonly Decision[];
  /** Version name → the exact text of `versions/<name>.yaml`. */
  readonly versionBytes: ReadonlyMap<string, string>;
}

/** The feature in the pull request head, with the DEV's records. */
export interface HeadFeature extends VerifyFeature {
  readonly escalations: readonly Escalation[];
  readonly devState: WorkflowState | undefined;
  readonly devPlan: DevPlan | undefined;
}

export const PHASE_GATE = "phase-review";
export const PLAN_APPROVAL_GATE = "plan-approval";
const FINISH_STEP = "finish";
const q = (value: string): string => JSON.stringify(value);

const at = (feature: string, file: string) => `.continuum/features/${feature}/${file}`;
const finding = (rule: string, file: string, message: string, itemId?: string): Finding => ({
  rule,
  kind: "gate",
  ...(itemId === undefined ? {} : { itemId }),
  file,
  message,
});

/** `verify/not-handed-off`: the DEV's version is not on the base branch byte for byte. */
export function notHandedOff(base: VerifyFeature, head: HeadFeature): Finding[] {
  const file = at(head.id, "state/dev.yaml");
  const version = head.devState?.contractVersion;
  if (head.devState === undefined) return [];
  if (version === undefined) {
    return [
      finding(
        "verify/not-handed-off",
        file,
        "the DEV state names no Contract Version; run continuum dev start",
      ),
    ];
  }
  const baseText = base.versionBytes.get(version);
  if (baseText === undefined) {
    const message = `${version} is not on the base branch; start from a version on the base branch`;
    return [finding("verify/not-handed-off", file, message)];
  }
  if (head.versionBytes.get(version) === baseText) return [];
  const message = `versions/${version}.yaml differs from the base branch's copy, or is missing; a published version never changes`;
  return [finding("verify/not-handed-off", at(head.id, `versions/${version}.yaml`), message)];
}

/** `verify/stale-contract`: the base has a newer version that is a Change (default table only). */
export function staleContract(base: VerifyFeature, version: string | undefined): Finding[] {
  const own = base.versions.find((v) => v.version === version);
  const latest = latestVersion(base.versions);
  if (own === undefined || latest === undefined) return [];
  if (versionNumber(latest.version) <= versionNumber(own.version)) return [];
  const refs = { from: own.version, to: latest.version };
  const classified = classifyVersions(own.contract, latest.contract, [], refs);
  if (classified.overall !== "change") return [];
  const message = `the base branch has ${latest.version}, a Change from ${own.version}; sync, re-plan on ${latest.version} and pass its Gates`;
  return [
    finding("verify/stale-contract", at(base.id, `versions/${latest.version}.yaml`), message),
  ];
}

/** `verify/escalation-open`: open, or not answered by a base-branch Decision that names it. */
export function escalationOpen(base: VerifyFeature, head: HeadFeature): Finding[] {
  return head.escalations.flatMap((escalation) => {
    const file = at(head.id, `escalations/${escalation.id}.yaml`);
    const rule = "verify/escalation-open";
    if (escalation.status === "open") {
      return [
        finding(
          rule,
          file,
          `${escalation.id} is open; get the answer, then continuum dev resume`,
          escalation.id,
        ),
      ];
    }
    const decision = base.decisions.find((d) => d.id === escalation.resolvedBy);
    if (decision?.answers?.includes(escalation.id) === true) return [];
    const message = `${escalation.id} is ${escalation.status} without a Decision on the base branch whose answers name it; get the answer merged, then continuum dev resume`;
    return [finding(rule, file, message, escalation.id)];
  });
}

/** `verify/plan-uncovered`: the head's plan fails coverage against the base copy of the version. */
export function planUncovered(base: VerifyFeature, head: HeadFeature): Finding[] {
  const file = at(head.id, "dev/plan.yaml");
  const rule = "verify/plan-uncovered";
  const version = head.devState?.contractVersion;
  const plan = head.devPlan;
  if (plan === undefined)
    return [finding(rule, file, "there is no DEV plan; run continuum dev plan")];
  if (plan.contractVersion !== version) {
    const message = `the plan covers ${plan.contractVersion}, not the DEV's ${version ?? "(none)"}; run continuum dev plan`;
    return [finding(rule, file, message)];
  }
  const own = base.versions.find((v) => v.version === version);
  if (own === undefined) return [];
  return checkPlanCoverage(plan, own.contract).map((problem) =>
    finding(rule, file, `${problem.rule}: ${problem.message}`, problem.itemId),
  );
}

/** The last result of `gate` for `version` (and `phase`, when given) passed. */
function lastPassed(
  results: readonly GateResult[],
  gate: string,
  version: string | undefined,
  phase?: string,
): boolean {
  const runs = results.filter(
    (r) =>
      r.gate === gate &&
      r.contractVersion === version &&
      (phase === undefined || r.phase === phase),
  );
  return runs.at(-1)?.outcome === "passed";
}

/** `verify/gate-missing`: not at `finish`, or a Phase Gate or a trusted added Gate has no pass. */
export function gateMissing(trusted: Config, head: HeadFeature): Finding[] {
  const file = at(head.id, "state/dev.yaml");
  const rule = "verify/gate-missing";
  const state = head.devState;
  if (state === undefined) {
    return [
      finding(rule, file, "there is no DEV state; run the DEV Workflow from continuum dev start"),
    ];
  }
  const found: Finding[] = [];
  const version = state.contractVersion;
  const results = state.gateResults;
  if (state.currentStep !== FINISH_STEP) {
    found.push(
      finding(
        rule,
        file,
        `the DEV Workflow is at ${q(state.currentStep)}, not finish; run the missing Gates`,
      ),
    );
  }
  for (const phase of head.devPlan?.phases ?? []) {
    if (lastPassed(results, PHASE_GATE, version, phase.id)) continue;
    const message = `phase ${phase.id} has no passed Phase Gate after its last failed one; run continuum gate record`;
    found.push(finding(rule, file, message, phase.id));
  }
  const added = [
    ...(trusted.dev?.planApproval === true ? [PLAN_APPROVAL_GATE] : []),
    ...(trusted.dev?.extraChecks ?? []),
  ];
  for (const gate of added) {
    if (lastPassed(results, gate, version)) continue;
    found.push(
      finding(
        rule,
        file,
        `the Gate ${gate} that the trusted config adds has no passed result`,
        gate,
      ),
    );
  }
  return found;
}
