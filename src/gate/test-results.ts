import { defectOwner } from "../handoff/plan.ts";
import type {
  AcceptanceCriterionId,
  ContractVersionRef,
  DefectId,
  EscalationId,
  FeatureId,
  Role,
  TestCaseId,
} from "../schemas/common.ts";
import type { Defect } from "../schemas/defect.ts";
import type { Origin } from "../schemas/escalation.ts";
import type { ReportedResult, TestResultsInput } from "../schemas/test-results-input.ts";
import type { TestRunResult, TestTarget } from "../schemas/test-run.ts";
import type { TestSpec } from "../schemas/test-spec.ts";
import type { Finding } from "./report.ts";

// The Verify decision behind `continuum tester results` (P6-04, SC4): pure, no I/O. The Tester
// reports one outcome per case; this checks the report against the recorded Test Spec, then
// drafts the TestRun, one Defect per failed case routed by its classification, a companion BA
// Escalation per requirement gap, and the open Defects a passing case closes. Reported text is
// data: copied verbatim into drafts, never read for meaning. Refusal messages interpolate only
// schema-checked IDs and branch names, never reported text.

const CASE_MISSING = "results/case-missing";
const CASE_UNKNOWN = "results/case-unknown";
const DEFECT_MISMATCH = "results/defect-mismatch";
const BLOCKED_NO_ESCALATION = "results/blocked-no-escalation";
const WRONG_TARGET = "results/wrong-target";

/** Where a companion Escalation comes from: the `verify` Step's test run. */
export const TEST_RUN_ORIGIN: Origin = { step: "verify", gate: "test-run" };

/** What the decision reads besides the input: facts from the tree the caller trusts. */
export interface TestResultsSubject {
  readonly feature: FeatureId;
  /** The recorded Test Spec of the feature. */
  readonly testSpec: TestSpec;
  /** The feature's Defects; only `open` ones of this feature can be closed. */
  readonly openDefects: readonly Defect[];
  /** IDs of the feature's open Escalations raised by the Tester. */
  readonly openTesterEscalationIds: readonly EscalationId[];
  /** The input's display path, used as the `file` of a refusal finding. */
  readonly inputFile: string;
  /** Allocates a new Defect ID; called once per failed case, only when the input is accepted. */
  readonly nextDefectId: () => DefectId;
}

/** The TestRun fields the decision fixes; the caller adds ID, feature, Contract Version, time. */
export interface TestRunDraft {
  readonly testSpecVersion: ContractVersionRef;
  readonly target: TestTarget;
  /** One per case, in the Test Spec's order. */
  readonly results: TestRunResult[];
}

/** The Defect fields the decision fixes; the caller adds feature, Contract Version, time. */
export interface DefectDraft {
  readonly id: DefectId;
  readonly acId: AcceptanceCriterionId;
  readonly testCaseId: TestCaseId;
  readonly classification: Defect["classification"];
  readonly summary: string;
  readonly observed: string;
  readonly expected: string;
  readonly status: "open";
}

/** A companion Escalation; the caller adds ID, feature, Contract Version, status and time. */
export interface CompanionEscalationDraft {
  readonly raisedBy: "Tester";
  readonly ownerRole: "BA";
  readonly question: string;
  readonly origin: Origin;
  readonly relatesTo: AcceptanceCriterionId[];
}

export interface TestFailure {
  readonly defect: DefectDraft;
  /** Who acts on the Defect, by its classification. */
  readonly ownerRole: Role;
  /** Only for a `requirement-gap`. */
  readonly escalation?: CompanionEscalationDraft;
}

export type TestResultsDecision =
  | {
      readonly outcome: "recorded";
      readonly run: TestRunDraft;
      /** In the Test Spec's order. */
      readonly failures: TestFailure[];
      /** Open Defects of the feature whose case passed in this run. */
      readonly closedDefects: DefectId[];
    }
  | { readonly outcome: "refused"; readonly findings: Finding[] };

type Refuse = (rule: string, message: string, itemId?: string) => Finding;

function caseRefusals(input: TestResultsInput, spec: TestSpec, refuse: Refuse): Finding[] {
  const known = new Set(spec.cases.map((c) => c.id));
  const seen = new Set<string>();
  const found: Finding[] = [];
  for (const { case: id } of input.results) {
    if (!known.has(id)) found.push(refuse(CASE_UNKNOWN, `${id}: not a case of the Test Spec`, id));
    else if (seen.has(id)) found.push(refuse(CASE_UNKNOWN, `${id}: reported more than once`, id));
    seen.add(id);
  }
  for (const id of known) {
    if (!seen.has(id)) found.push(refuse(CASE_MISSING, `${id}: no result reported`, id));
  }
  return found;
}

function resultRefusals(
  result: ReportedResult,
  openEscalations: ReadonlySet<string>,
  refuse: Refuse,
): Finding[] {
  const id = result.case;
  const found: Finding[] = [];
  if (result.outcome === "failed" && result.defect === undefined) {
    found.push(refuse(DEFECT_MISMATCH, `${id}: failed, but no defect is described`, id));
  }
  if (result.outcome !== "failed" && result.defect !== undefined) {
    found.push(refuse(DEFECT_MISMATCH, `${id}: ${result.outcome}, but a defect is described`, id));
  }
  if (result.outcome === "blocked" && result.escalation === undefined) {
    found.push(refuse(BLOCKED_NO_ESCALATION, `${id}: blocked, but names no Escalation`, id));
  }
  const escalation = result.escalation;
  if (
    result.outcome === "blocked" &&
    escalation !== undefined &&
    !openEscalations.has(escalation)
  ) {
    const message = `${id}: ${escalation} is not an open Tester-raised Escalation of the feature`;
    found.push(refuse(BLOCKED_NO_ESCALATION, message, id));
  }
  return found;
}

function refusals(input: TestResultsInput, subject: TestResultsSubject): Finding[] {
  const refuse: Refuse = (rule, message, itemId) => ({
    rule,
    kind: "gate",
    file: subject.inputFile,
    message,
    ...(itemId === undefined ? {} : { itemId }),
  });
  const openEscalations = new Set<string>(subject.openTesterEscalationIds);
  const found = [
    ...caseRefusals(input, subject.testSpec, refuse),
    ...input.results.flatMap((r) => resultRefusals(r, openEscalations, refuse)),
  ];
  const expected = `dev/${subject.feature}`;
  if (input.target.branch !== expected) {
    const message = `target branch ${input.target.branch} is not ${expected}`;
    found.push(refuse(WRONG_TARGET, message));
  }
  return found;
}

function companionOf(defect: DefectDraft): CompanionEscalationDraft {
  return {
    raisedBy: "Tester",
    ownerRole: "BA",
    question: `${defect.summary}\n\nDefect: ${defect.id}`,
    origin: TEST_RUN_ORIGIN,
    relatesTo: [defect.acId],
  };
}

function failureOf(
  result: ReportedResult,
  reported: NonNullable<ReportedResult["defect"]>,
  acId: AcceptanceCriterionId,
  id: DefectId,
): TestFailure {
  const defect: DefectDraft = {
    id,
    acId,
    testCaseId: result.case,
    classification: reported.classification,
    summary: reported.summary,
    observed: reported.observed,
    expected: reported.expected,
    status: "open",
  };
  const ownerRole = defectOwner(reported.classification);
  if (reported.classification !== "requirement-gap") return { defect, ownerRole };
  return { defect, ownerRole, escalation: companionOf(defect) };
}

function runResultOf(result: ReportedResult, defectId?: DefectId): TestRunResult {
  const { case: id, outcome, how, escalation, note } = result;
  return {
    case: id,
    outcome,
    how,
    ...(defectId === undefined ? {} : { defect: defectId }),
    ...(escalation === undefined ? {} : { escalation }),
    ...(note === undefined ? {} : { note }),
  };
}

function closedBy(results: readonly TestRunResult[], subject: TestResultsSubject): DefectId[] {
  const passed = new Set(results.filter((r) => r.outcome === "passed").map((r) => r.case));
  return subject.openDefects
    .filter((d) => d.status === "open" && d.feature === subject.feature)
    .filter((d) => passed.has(d.testCaseId))
    .map((d) => d.id);
}

/** Decides a `tester results` input against the recorded Test Spec and the feature's state. */
export function decideTestResults(
  input: TestResultsInput,
  subject: TestResultsSubject,
): TestResultsDecision {
  const refused = refusals(input, subject);
  if (refused.length > 0) return { outcome: "refused", findings: refused };
  const byCase = new Map(input.results.map((r) => [r.case, r]));
  const results: TestRunResult[] = [];
  const failures: TestFailure[] = [];
  for (const testCase of subject.testSpec.cases) {
    const result = byCase.get(testCase.id);
    if (result === undefined) continue; // unreachable: refused as case-missing
    const reported = result.defect;
    const acId = testCase.acs[0];
    if (reported === undefined || acId === undefined) {
      results.push(runResultOf(result));
      continue;
    }
    const failure = failureOf(result, reported, acId, subject.nextDefectId());
    failures.push(failure);
    results.push(runResultOf(result, failure.defect.id));
  }
  const run = { testSpecVersion: subject.testSpec.contractVersion, target: input.target, results };
  return { outcome: "recorded", run, failures, closedDefects: closedBy(results, subject) };
}
