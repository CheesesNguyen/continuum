import { classifyVersions } from "../../diff/classify.ts";
import { snapshotGate } from "../../ready/contract-ready.ts";
import { plural } from "../../render/plural.ts";
import type { Config, RequiredReviewer } from "../../schemas/config.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import type { Decision } from "../../schemas/decision.ts";
import type { Defect } from "../../schemas/defect.ts";
import type { DevPlan } from "../../schemas/dev-plan.ts";
import type { Escalation } from "../../schemas/escalation.ts";
import type { TestSpec } from "../../schemas/test-spec.ts";
import type { GateResult, WorkflowState } from "../../schemas/workflow-state.ts";
import { latestVersion, versionNumber } from "../../version/publish.ts";
import type { LoadedFile } from "../integrity.ts";
import type { Finding } from "../report.ts";
import { checkPlanCoverage } from "../rules/plan-coverage.ts";
import { isTesterTestPath } from "../tester-paths.ts";

// The `verify` rules on one feature's DEV records (P5-11). Pure. The DEV's Contract Version, its
// content and the answering Decisions come from the base tree; the head's records (state, plan,
// Gate results, Escalations) are agent-written, so they can only make a rule fail. Defects and
// Tester-raised Escalations (Phase 6) are read from the base only: a DEV cannot close them in
// the head, and one written only in the head does not count.

/** One feature as `verify` reads it from a tree. */
export interface VerifyFeature {
  readonly id: string;
  readonly versions: readonly ContractVersion[];
  readonly decisions: readonly Decision[];
  /** Version name → the exact text of `versions/<name>.yaml`. */
  readonly versionBytes: ReadonlyMap<string, string>;
  readonly escalations: readonly Escalation[];
  readonly defects: readonly Defect[];
}

/** The feature in the pull request head, with the DEV's and the Tester's records. */
export interface HeadFeature extends VerifyFeature {
  readonly testSpec: TestSpec | undefined;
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

/**
 * `verify/not-handed-off`: the base has no feature `named` by the `dev/` branch, and the pull
 * request changes that feature's folder. The folder is matched on the protecting side (folded).
 */
export function featureNotOnBase(paths: readonly string[], named: string): Finding[] {
  const folder = `.continuum/features/${named}`;
  if (!paths.some((path) => isTesterTestPath(path, folder))) return [];
  const message = `the feature ${q(named)} is not on the base branch; merge the BA's pull request with its Contract Version there first, then start from it`;
  return [finding("verify/not-handed-off", folder, message)];
}

/**
 * The newest of `versions` when it is a Change from `version`, else undefined. By default from the
 * default table only, as `verify/stale-contract` needs it: the BA's agent can write classification
 * Decisions. `dev resume` moves on that result, and also on a class that `decisions` raise.
 */
export function newerChange(
  versions: readonly ContractVersion[],
  version: string | undefined,
  decisions: readonly Decision[] = [],
): ContractVersion | undefined {
  const own = versions.find((v) => v.version === version);
  const latest = latestVersion(versions);
  if (own === undefined || latest === undefined) return undefined;
  if (versionNumber(latest.version) <= versionNumber(own.version)) return undefined;
  const refs = { from: own.version, to: latest.version };
  const classified = classifyVersions(own.contract, latest.contract, decisions, refs);
  return classified.overall === "change" ? latest : undefined;
}

/** `verify/stale-contract`: the base has a newer version that is a Change (`newerChange`). */
export function staleContract(base: VerifyFeature, version: string | undefined): Finding[] {
  const latest = newerChange(base.versions, version);
  if (latest === undefined || version === undefined) return [];
  const message = `the base branch has ${latest.version}, a Change from ${version}; run continuum dev resume ${base.id}, then re-plan on ${latest.version} and pass its Gates`;
  return [
    finding("verify/stale-contract", at(base.id, `versions/${latest.version}.yaml`), message),
  ];
}

/** A value with no position: `snapshotGate` returns only how many findings there are. */
const unlocated = <T>(value: T): LoadedFile<T> => ({
  file: "",
  value,
  locate: () => ({ line: 1, column: 1 }),
});

/**
 * Why `version` fails the Readiness Gate, or undefined when it passes. Recomputed from its
 * snapshot and `decisions`; the recorded `readiness` is never read. `dev start` and `verify`
 * share it.
 */
export function readinessProblem(
  version: ContractVersion,
  decisions: readonly Decision[],
  tieBreaker: RequiredReviewer | undefined,
): string | undefined {
  const gate = snapshotGate(unlocated(version), decisions.map(unlocated), tieBreaker);
  if (gate.passed) return undefined;
  const count = gate.findings === 0 ? [] : [plural(gate.findings, "finding")];
  return `${version.version} fails the Readiness Gate (${[...count, ...gate.reasons].join("; ")})`;
}

/**
 * `verify/readiness-failed`: neither the DEV's version nor the newest one on the base passes the
 * Readiness Gate. The newest counts so that a later Clarification can settle it; a later Change
 * is `verify/stale-contract`. Versions and Decisions are the base's, the tie-breaker is trusted.
 */
export function readinessFailed(
  base: VerifyFeature,
  version: string | undefined,
  trusted: Config,
): Finding[] {
  const latest = latestVersion(base.versions);
  if (latest === undefined) return [];
  const own = base.versions.find((v) => v.version === version);
  const checked = own === undefined || own.version === latest.version ? [latest] : [own, latest];
  const tieBreaker = trusted.requiredReviewers?.find((r) => r.id === trusted.tieBreaker);
  const problems = checked.flatMap((v) => readinessProblem(v, base.decisions, tieBreaker) ?? []);
  if (problems.length < checked.length) return [];
  const message = `${problems.join(" and ")}; the BA must publish a version that passes it and get it merged to the base branch`;
  const file = at(base.id, `versions/${latest.version}.yaml`);
  return [finding("verify/readiness-failed", file, message)];
}

const TESTER_RAISED = "tester";

/** Raised by the Tester (Phase 6); the name is compared folded, so a variant still counts. */
export const isTesterRaised = (escalation: Escalation): boolean =>
  escalation.raisedBy.trim().toLowerCase() === TESTER_RAISED;

/** A base-branch Decision names `id` in `answers`. */
const answeredOnBase = (base: VerifyFeature, id: string): boolean =>
  base.decisions.some((d) => d.answers?.includes(id) === true);

/**
 * A Tester-raised Escalation on the base that is not settled there: settled means its base copy
 * is `closed`, or a base-branch Decision answers it. Its head copy is never read.
 */
function testerEscalationsOpen(base: VerifyFeature): Finding[] {
  return base.escalations
    .filter(isTesterRaised)
    .filter((e) => e.status !== "closed" && !answeredOnBase(base, e.id))
    .map((e) =>
      finding(
        "verify/escalation-open",
        at(base.id, `escalations/${e.id}.yaml`),
        `${e.id}, raised by the Tester, is ${e.status} on the base branch; settle it there (an answer merged by the BA, or the Tester closes it)`,
        e.id,
      ),
    );
}

/**
 * `verify/escalation-open`: a head Escalation that is open, or not answered by a base-branch
 * Decision that names it; and every Tester-raised Escalation not settled on the base.
 */
export function escalationOpen(base: VerifyFeature, head: HeadFeature): Finding[] {
  const onBase = new Set(base.escalations.filter(isTesterRaised).map((e) => e.id));
  const fromHead = head.escalations.filter((e) => !onBase.has(e.id));
  return [...testerEscalationsOpen(base), ...headEscalationsOpen(base, head.id, fromHead)];
}

function headEscalationsOpen(
  base: VerifyFeature,
  feature: string,
  escalations: readonly Escalation[],
): Finding[] {
  return escalations.flatMap((escalation) => {
    const file = at(feature, `escalations/${escalation.id}.yaml`);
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

const BLOCKING: ReadonlySet<string> = new Set(["code-fault", "requirement-gap"]);

/**
 * The open Defects of `classes` that hold work on `version`: filed against an AC that version
 * has, whatever version they were filed on (a DEV cannot leave one behind by moving to a
 * Clarification). With no version, or one not on the base, every open one counts.
 */
export function openDefectsFor(
  defects: readonly Defect[],
  versions: readonly ContractVersion[],
  version: string | undefined,
  classes: ReadonlySet<string> = BLOCKING,
): Defect[] {
  const open = defects.filter((d) => d.status === "open" && classes.has(d.classification));
  if (version === undefined) return open;
  const own = versions.find((v) => v.version === version);
  if (own === undefined) return open;
  const acs = new Set(
    own.contract.requirements.flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id)),
  );
  return open.filter((d) => acs.has(d.acId));
}

/**
 * `verify/defect-open` (Q8): the base holds an open `code-fault` or `requirement-gap` Defect for
 * the DEV's Contract Version. Defects in the head are never read.
 */
export function defectOpen(base: VerifyFeature, version: string | undefined): Finding[] {
  return openDefectsFor(base.defects, base.versions, version).map((d) => {
    const next =
      d.classification === "code-fault"
        ? "fix it (continuum dev resume), then ask the Tester to re-run"
        : "wait for the BA's answer, then ask the Tester to re-run";
    const message = `${d.id} (${d.classification}, ${d.testCaseId} on ${d.acId}) is open on the base branch; ${next}`;
    return finding("verify/defect-open", at(base.id, `defects/${d.id}.yaml`), message, d.id);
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
