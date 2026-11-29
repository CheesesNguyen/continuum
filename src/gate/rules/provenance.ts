import type { Contract } from "../../schemas/contract.ts";
import type { Provenance } from "../../schemas/common.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { gateFinding } from "./common.ts";

// gate/provenance: the BA has confirmed every item the AI inferred. Requirements, Fields,
// acceptance criteria and Messages carry provenance; Supporting material does not.

const RULE = "gate/provenance";
const INFERRED: Provenance = "ai-inferred";
const DETAIL = "still ai-inferred, needs BA confirmation";

interface Item {
  readonly id: string;
  readonly provenance: Provenance;
  readonly path: readonly PropertyKey[];
}

/** Every item with provenance, in document order. */
function itemsOf(contract: Contract): Item[] {
  const requirementItems = contract.requirements.flatMap((requirement, i) => [
    { id: requirement.id, provenance: requirement.provenance, path: ["requirements", i] },
    ...(requirement.fields ?? []).map((field, j) => ({
      id: field.id,
      provenance: field.provenance,
      path: ["requirements", i, "fields", j],
    })),
    ...requirement.acceptanceCriteria.map((ac, j) => ({
      id: ac.id,
      provenance: ac.provenance,
      path: ["requirements", i, "acceptanceCriteria", j],
    })),
  ]);
  const messageItems = contract.messages.map((message, k) => ({
    id: message.id,
    provenance: message.provenance,
    path: ["messages", k],
  }));
  return [...requirementItems, ...messageItems];
}

export function checkProvenance(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  return itemsOf(contract.value)
    .filter((item) => item.provenance === INFERRED)
    .map((item) => gateFinding(contract, RULE, item.path, item.id, DETAIL));
}
