import type { AcceptanceCriterion, EarsPattern } from "../../schemas/ears.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { acceptanceCriteriaOf, gateFinding, isBlank } from "./common.ts";

// gate/ears-parts: each EARS pattern has the parts it needs and no part it does not use.
// `response` is always needed; complex needs at least two of the four lead-in parts and may use
// any of them.

const RULE = "gate/ears-parts";
const LEAD_INS = ["trigger", "state", "condition", "feature"] as const;
type LeadIn = (typeof LEAD_INS)[number];
const COMPLEX_MIN_LEAD_INS = 2;

/** The lead-in part each simple pattern needs; the others are unused. */
const SIMPLE_LEAD_IN: Readonly<Record<Exclude<EarsPattern, "complex">, LeadIn | undefined>> = {
  ubiquitous: undefined,
  event: "trigger",
  state: "state",
  unwanted: "condition",
  optional: "feature",
};

interface PartProblems {
  readonly missing: readonly string[];
  readonly unused: readonly string[];
}

function present(ac: AcceptanceCriterion): readonly LeadIn[] {
  return LEAD_INS.filter((part) => !isBlank(ac[part]));
}

function problemsOf(ac: AcceptanceCriterion): PartProblems {
  const needsResponse = isBlank(ac.response) ? ["response"] : [];
  const used = present(ac);
  if (ac.pattern === "complex") {
    const tooFew = used.length < COMPLEX_MIN_LEAD_INS;
    const leadIns = tooFew ? [`at least two of ${LEAD_INS.join(", ")}`] : [];
    return { missing: [...needsResponse, ...leadIns], unused: [] };
  }
  const needed = SIMPLE_LEAD_IN[ac.pattern];
  const missingLeadIn = needed !== undefined && !used.includes(needed) ? [needed] : [];
  return {
    missing: [...missingLeadIn, ...needsResponse],
    unused: used.filter((part) => part !== needed),
  };
}

function describe(pattern: EarsPattern, problems: PartProblems): string {
  const parts = [
    ...(problems.missing.length > 0 ? [`needs ${problems.missing.join(", ")}`] : []),
    ...(problems.unused.length > 0 ? [`does not use ${problems.unused.join(", ")}`] : []),
  ];
  return `pattern ${pattern} ${parts.join("; ")}`;
}

export function checkEarsParts(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  return acceptanceCriteriaOf(contract.value).flatMap(({ ac, path }) => {
    const problems = problemsOf(ac);
    if (problems.missing.length === 0 && problems.unused.length === 0) return [];
    return [gateFinding(contract, RULE, path, ac.id, describe(ac.pattern, problems))];
  });
}
