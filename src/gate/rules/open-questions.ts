import type { OpenQuestion } from "../../schemas/contract.ts";
import type { Decision } from "../../schemas/decision.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { gateFinding, isBlank } from "./common.ts";

// gate/open-questions: no Open Question is left open. One is closed only when `resolvedBy` names
// an existing Decision that lists it back in `resolves` and is not still ai-inferred (the BA has
// confirmed it); a reviewer-conflict also needs that Decision to name who decided. A
// missing-document question blocks like any other.

const RULE = "gate/open-questions";

/** Why `question` is still open, or undefined when it is properly resolved. */
function openReason(
  question: OpenQuestion,
  decisions: ReadonlyMap<string, Decision>,
): string | undefined {
  const decisionId = question.resolvedBy;
  if (decisionId === undefined || decisionId === null) {
    return `unresolved ${question.kind}, needs resolvedBy`;
  }
  const decision = decisions.get(decisionId);
  if (decision === undefined) return `resolvedBy names ${decisionId}, which does not exist`;
  if (!(decision.resolves ?? []).includes(question.id)) {
    return `${decisionId} does not list ${question.id} in resolves`;
  }
  if (decision.provenance === "ai-inferred") {
    return `${decisionId} is ai-inferred and needs BA confirmation`;
  }
  if (question.kind === "reviewer-conflict" && isBlank(decision.decidedBy)) {
    return `reviewer-conflict needs a Decision with decidedBy; ${decisionId} has none`;
  }
  return undefined;
}

export function checkOpenQuestions(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  const decisions = new Map(subject.decisions.map((file) => [file.value.id, file.value]));
  return contract.value.openQuestions.flatMap((question, i) => {
    const reason = openReason(question, decisions);
    if (reason === undefined) return [];
    return [gateFinding(contract, RULE, ["openQuestions", i], question.id, reason)];
  });
}
