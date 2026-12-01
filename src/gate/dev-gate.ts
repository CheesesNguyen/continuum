import type { ContractItemId, DecisionId, Role } from "../schemas/common.ts";
import type { Contract } from "../schemas/contract.ts";
import type { Origin } from "../schemas/escalation.ts";
import type { FindingTarget, GateFinding, GateFindings } from "../schemas/gate-findings.ts";
import { TESTS_NOT_RUN } from "../schemas/gate-findings.ts";
import type { Finding } from "./report.ts";

// The Phase Gate decision behind `continuum gate record`: pure, no I/O. The reviewer judges
// meaning; this only checks that every cited ID exists, then decides and routes by fixed rules.
// Finding text is data: it is copied into Escalation drafts verbatim and never read for meaning.
// Refusal messages interpolate only schema-checked IDs, never finding text.

const UNKNOWN_ID = "gate/unknown-id";
const TESTS_NOT_RUN_RULE = "gate/tests-not-run";

/** Where a Phase Gate Escalation comes from: the `implement` Step's phase review. */
export const PHASE_GATE_ORIGIN: Origin = { step: "implement", gate: "phase-review" };

/** Who answers a serious finding, by its kind (DEV-04 for test disputes). */
export const OWNER_BY_KIND: Readonly<Record<GateFinding["kind"], Role>> = {
  drift: "BA",
  question: "BA",
  "test-dispute": "Tester",
  technical: "DEV",
};

/** What the decision reads besides the findings. */
export interface PhaseGateSubject {
  /** The DEV's Contract Version content. */
  readonly contract: Contract;
  /** The IDs of the feature's Decisions. */
  readonly decisionIds: readonly string[];
  /** Whether the Tester tests folder holds any test. */
  readonly testerTestsPresent: boolean;
  /** The input's display path, used as the `file` of a refusal finding. */
  readonly inputFile: string;
}

/** The Escalation fields the decision fixes; `gate record` adds ID, feature, version and time. */
export interface EscalationDraft {
  readonly ownerRole: Role;
  readonly question: string;
  readonly origin: Origin;
  /** Contract item IDs only; cited Decisions are named in `question`. */
  readonly relatesTo?: ContractItemId[];
}

export type PhaseGateResult =
  | { readonly outcome: "passed"; readonly minorFindings: number }
  | {
      readonly outcome: "failed";
      /** The Tester tests failed: the DEV agent fixes its code and records again. */
      readonly testsFailed: boolean;
      /** One per serious finding, in input order. */
      readonly escalations: EscalationDraft[];
      readonly minorFindings: number;
    }
  | { readonly outcome: "refused"; readonly findings: Finding[] };

const isDecisionId = (id: FindingTarget): id is DecisionId => id.startsWith("DEC-");
const isContractItemId = (id: FindingTarget): id is ContractItemId => !isDecisionId(id);

/** Every ID a finding may cite in this Contract Version: Requirements, ACs, Fields, Messages. */
function contractIds(contract: Contract): Set<string> {
  const ids = new Set<string>(contract.messages.map((m) => m.id));
  for (const requirement of contract.requirements) {
    ids.add(requirement.id);
    for (const ac of requirement.acceptanceCriteria) ids.add(ac.id);
    for (const field of requirement.fields ?? []) ids.add(field.id);
  }
  return ids;
}

function refusals(input: GateFindings, subject: PhaseGateSubject): Finding[] {
  const known = new Set([...contractIds(subject.contract), ...subject.decisionIds]);
  const cited = new Set(input.findings.flatMap((f) => f.relatesTo));
  const unknown = [...cited].filter((id) => !known.has(id));
  const file = subject.inputFile;
  const found: Finding[] = unknown.map((id) => ({
    rule: UNKNOWN_ID,
    kind: "invalid",
    file,
    itemId: id,
    message: `${id}: not in the Contract Version or its Decisions; the whole input is refused`,
  }));
  if (input.testsPassed === TESTS_NOT_RUN && subject.testerTestsPresent) {
    const message = "testsPassed is not-run, but the Tester tests folder holds tests";
    found.push({ rule: TESTS_NOT_RUN_RULE, kind: "invalid", file, message });
  }
  return found;
}

function draftOf(finding: GateFinding): EscalationDraft {
  const decisions = finding.relatesTo.filter(isDecisionId);
  const items = finding.relatesTo.filter(isContractItemId);
  const notes = [
    decisions.length > 0 ? `Decisions: ${decisions.join(", ")}` : undefined,
    finding.evidence?.length ? `Evidence: ${finding.evidence.join(", ")}` : undefined,
  ].filter((note) => note !== undefined);
  const question = [finding.summary, ...notes].join("\n\n");
  const draft = { ownerRole: OWNER_BY_KIND[finding.kind], question, origin: PHASE_GATE_ORIGIN };
  return items.length > 0 ? { ...draft, relatesTo: items } : draft;
}

/** Decides a Phase Gate from the Tester-test result and the reviewer's findings. */
export function decidePhaseGate(input: GateFindings, subject: PhaseGateSubject): PhaseGateResult {
  const refused = refusals(input, subject);
  if (refused.length > 0) return { outcome: "refused", findings: refused };
  const minorFindings = input.findings.filter((f) => f.severity === "minor").length;
  const escalations = input.findings.filter((f) => f.severity === "serious").map(draftOf);
  const testsFailed = input.testsPassed === false;
  if (!testsFailed && escalations.length === 0) return { outcome: "passed", minorFindings };
  return { outcome: "failed", testsFailed, escalations, minorFindings };
}
