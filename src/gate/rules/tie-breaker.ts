import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { gateFinding } from "./common.ts";

// gate/tie-breaker: when the config names a tie-breaker, a reviewer-conflict is settled only by a
// Decision whose `decidedBy` is that reviewer (their ID or name). Conflicts with no usable
// Decision are left to gate/open-questions, so each failure is reported once.

const RULE = "gate/tie-breaker";

function normalise(text: string): string {
  return text.trim().toLowerCase();
}

export function checkTieBreaker(subject: GateSubject): Finding[] {
  const { contract, tieBreaker } = subject;
  if (contract === undefined || tieBreaker === undefined) return [];
  const accepted = [tieBreaker.id, tieBreaker.name].map(normalise);
  const decisions = new Map(subject.decisions.map((file) => [file.value.id, file.value]));
  return contract.value.openQuestions.flatMap((question, i) => {
    if (question.kind !== "reviewer-conflict" || question.resolvedBy == null) return [];
    const decision = decisions.get(question.resolvedBy);
    if (decision === undefined || !(decision.resolves ?? []).includes(question.id)) return [];
    if (accepted.includes(normalise(decision.decidedBy))) return [];
    const detail = `reviewer-conflict must be decided by the tie-breaker ${tieBreaker.id}; ${decision.id} names someone else`;
    return [gateFinding(contract, RULE, ["openQuestions", i], question.id, detail)];
  });
}
