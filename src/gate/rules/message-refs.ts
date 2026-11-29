import type { Contract } from "../../schemas/contract.ts";
import type { LoadedFile } from "../integrity.ts";
import type { Message, MessageKind } from "../../schemas/message.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { acceptanceCriteriaOf, gateFinding, isBlank } from "./common.ts";

// gate/message-refs: every Message an acceptance criterion refers to exists (reported on the AC),
// and every Message is referred to and has the keys its kind needs (reported on the Message).

const RULE = "gate/message-refs";
const UNUSED = "no acceptance criterion refers to it";

const KEYS_BY_KIND: Readonly<Record<MessageKind, readonly ("text" | "subject" | "body")[]>> = {
  error: ["text"],
  notice: ["text"],
  "ui-text": ["text"],
  email: ["subject", "body"],
};

function unknownRefs(contract: LoadedFile<Contract>): Finding[] {
  const known = new Set(contract.value.messages.map((message) => message.id));
  return acceptanceCriteriaOf(contract.value).flatMap(({ ac, path }) => {
    const unknown = [...new Set(ac.messages ?? [])].filter((id) => !known.has(id));
    if (unknown.length === 0) return [];
    const verb = unknown.length === 1 ? "does" : "do";
    const detail = `refers to ${unknown.join(", ")}, which ${verb} not exist`;
    return [gateFinding(contract, RULE, path, ac.id, detail)];
  });
}

function problemsOf(message: Message, used: ReadonlySet<string>): string[] {
  const missing = KEYS_BY_KIND[message.kind].filter((key) => isBlank(message[key]));
  return [
    ...(missing.length > 0 ? [`${message.kind} needs ${missing.join(", ")}`] : []),
    ...(used.has(message.id) ? [] : [UNUSED]),
  ];
}

export function checkMessageRefs(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  const used = new Set(acceptanceCriteriaOf(contract.value).flatMap(({ ac }) => ac.messages ?? []));
  const messageFindings = contract.value.messages.flatMap((message, k) => {
    const problems = problemsOf(message, used);
    if (problems.length === 0) return [];
    return [gateFinding(contract, RULE, ["messages", k], message.id, problems.join("; "))];
  });
  return [...unknownRefs(contract), ...messageFindings];
}
