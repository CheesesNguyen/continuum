import type { Requirement } from "../../schemas/contract.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { gateFinding, isBlank } from "./common.ts";

// gate/requirement-coverage: the Contract has at least one Requirement; every Requirement has at
// least one acceptance criterion, a priority and an independent test; a story Requirement also has
// who, what and why.

const RULE = "gate/requirement-coverage";
const STORY_PARTS = ["who", "what", "why"] as const;
const NO_REQUIREMENT = "Contract has no Requirement";

function needsOf(requirement: Requirement): string[] {
  const story = requirement.kind === "story" ? requirement.story : undefined;
  const storyNeeds =
    requirement.kind === "story"
      ? STORY_PARTS.filter((part) => isBlank(story?.[part])).map((part) => `story.${part}`)
      : [];
  return [
    ...(requirement.acceptanceCriteria.length === 0 ? ["at least one acceptance criterion"] : []),
    ...storyNeeds,
    ...(requirement.priority === undefined ? ["priority"] : []),
    ...(isBlank(requirement.independentTest) ? ["independentTest"] : []),
  ];
}

export function checkRequirementCoverage(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  const { requirements, feature } = contract.value;
  if (requirements.length === 0) {
    return [gateFinding(contract, RULE, ["requirements"], feature.id, NO_REQUIREMENT, "key")];
  }
  return requirements.flatMap((requirement, i) => {
    const needs = needsOf(requirement);
    if (needs.length === 0) return [];
    const detail = `needs ${needs.join(", ")}`;
    return [gateFinding(contract, RULE, ["requirements", i], requirement.id, detail)];
  });
}
