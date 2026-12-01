import type { Contract } from "../../schemas/contract.ts";
import type { RequiredReviewer } from "../../schemas/config.ts";
import type { Decision } from "../../schemas/decision.ts";
import type { LoadedFile } from "../integrity.ts";
import type { Finding } from "../report.ts";

// Shared by every Readiness Gate rule: what a rule reads and how it builds a finding.
// Messages interpolate only schema-validated IDs and enum values, never free user text.

/** A feature's Contract and its Decisions, each with a position lookup. */
export interface GateSubject {
  readonly contract?: LoadedFile<Contract> | undefined;
  readonly decisions: readonly LoadedFile<Decision>[];
  /** The configured tie-breaker reviewer, when the team set one (REV-06). */
  readonly tieBreaker?: RequiredReviewer | undefined;
}

/** A Readiness Gate rule: one finding per failing item. */
export type GateRule = (subject: GateSubject) => Finding[];

/** Same test as `NonEmptyText`: at least one character that is not whitespace or zero-width. */
const VISIBLE = /[^\s\u200B-\u200D\u2060]/;

/** Absent, whitespace-only or zero-width-only text counts as missing. */
export function isBlank(text: string | undefined): boolean {
  return text === undefined || !VISIBLE.test(text);
}

/** A `gate` finding located at the item at `path` (its `- id:` line, or its key with "key"). */
export function gateFinding(
  contract: LoadedFile<Contract>,
  rule: string,
  path: readonly PropertyKey[],
  itemId: string,
  detail: string,
  target: "value" | "key" = "value",
): Finding {
  const { line, column } = contract.locate(path, target);
  const message = `${itemId}: ${detail}`;
  return { rule, kind: "gate", file: contract.file, line, column, itemId, message };
}

/** Every acceptance criterion with its value path, in document order. */
export function acceptanceCriteriaOf(contract: Contract) {
  return contract.requirements.flatMap((requirement, i) =>
    requirement.acceptanceCriteria.map((ac, j) => ({
      ac,
      path: ["requirements", i, "acceptanceCriteria", j] as const,
    })),
  );
}
