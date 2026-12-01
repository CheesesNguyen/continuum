import type { Finding } from "./report.ts";
import { sortFindings } from "./report.ts";
import type { GateRule, GateSubject } from "./rules/common.ts";
import { checkEarsParts } from "./rules/ears-parts.ts";
import { checkFieldComplete } from "./rules/field-complete.ts";
import { checkMessageRefs } from "./rules/message-refs.ts";
import { checkOpenQuestions } from "./rules/open-questions.ts";
import { checkProvenance } from "./rules/provenance.ts";
import { checkRequirementCoverage } from "./rules/requirement-coverage.ts";
import { checkTieBreaker } from "./rules/tie-breaker.ts";

// The Readiness Gate (CTRT-06, CTRT-11): checks a Contract's form, not its meaning, and reports
// every failing item with its ID and a reason. Pure; `check` runs it only on a feature whose files
// are structurally valid. Supporting material is never checked.

/** What the Readiness Gate reads: a feature's Contract and its Decisions, each with `locate`. */
export type ReadinessInput = GateSubject;

const RULES: readonly GateRule[] = [
  checkEarsParts,
  checkRequirementCoverage,
  checkFieldComplete,
  checkMessageRefs,
  checkOpenQuestions,
  checkProvenance,
  checkTieBreaker,
];

/** Runs every Readiness Gate rule; one `gate` finding per failing item per rule, sorted. */
export function checkReadiness(feature: ReadinessInput): Finding[] {
  return sortFindings(RULES.flatMap((rule) => rule(feature)));
}
