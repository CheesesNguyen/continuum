import type { Contract } from "../schemas/contract.ts";
import type { Decision } from "../schemas/decision.ts";
import type { DiffEntry, ItemChange } from "./diff.ts";
import { diffContracts } from "./diff.ts";
import type { Outcome } from "./overrides.ts";
import { resolveOverrides } from "./overrides.ts";

// Change or Clarification for every difference between two Contract Versions (CTRT-08). The
// default table (P1-18) is an allowlist: an item is a Clarification only when every changed part
// is listed below; everything else — AC parts, Message text, Field attributes, story, kind, any
// removal — is a Change. Classification Decisions then override the default per item (P1-19).
// Contract Ready survives a Clarification-only version (GATE 1 decision 1).

export type ClassificationOutcome = Outcome;

export interface ClassifiedItem {
  itemId: string;
  change: ItemChange;
  aspects: string[];
  outcome: ClassificationOutcome;
  /** The Decision whose classification decided this item, when one did. */
  decidedBy?: string;
}

export interface Classification {
  items: ClassifiedItem[];
  overall: ClassificationOutcome | "none";
}

const PROVENANCE = "provenance";
const AI_INFERRED = "ai-inferred";
const CONFIRMED = "confirmed";
const RESOLVED_BY = "resolvedBy";

const NOTHING: ReadonlySet<string> = new Set();
/** Requirement parts that never change what a test checks. */
const REQUIREMENT_ALLOWLIST: ReadonlySet<string> = new Set(["priority", "independentTest"]);
/** The feature header's title; its summary is Markdown read by people, so it stays a Change. */
const FEATURE_ALLOWLIST: ReadonlySet<string> = new Set(["title"]);

/**
 * `ai-inferred` → `confirmed` with nothing else changed: a person confirmed the item as written.
 * Strict: a confirmation together with any other edit, even an allowlisted one, is a Change.
 */
function isConfirmationOnly(entry: DiffEntry): boolean {
  const isOnlyProvenance = entry.aspects.length === 1 && entry.aspects[0] === PROVENANCE;
  const isConfirmed =
    entry.before?.[PROVENANCE] === AI_INFERRED && entry.after?.[PROVENANCE] === CONFIRMED;
  return isOnlyProvenance && isConfirmed;
}

/** The confirmation alone, or every changed part on `allowlist`. */
function onlyAllowed(entry: DiffEntry, allowlist: ReadonlySet<string>): boolean {
  return isConfirmationOnly(entry) || entry.aspects.every((aspect) => allowlist.has(aspect));
}

/** An Open Question gains a `resolvedBy` and nothing else about it changes. */
function isResolution(entry: DiffEntry): boolean {
  const resolvedBy = entry.after?.[RESOLVED_BY];
  const isOnlyResolvedBy = entry.aspects.length === 1 && entry.aspects[0] === RESOLVED_BY;
  return isOnlyResolvedBy && resolvedBy !== undefined && resolvedBy !== null;
}

function openQuestionOutcome(entry: DiffEntry): Outcome {
  return entry.change === "added" || isResolution(entry) ? "clarification" : "change";
}

const ALLOWLIST_BY_KIND: Readonly<Partial<Record<DiffEntry["kind"], ReadonlySet<string>>>> = {
  requirement: REQUIREMENT_ALLOWLIST,
  feature: FEATURE_ALLOWLIST,
};

/** The default table: the outcome of one difference before any Decision applies. */
function defaultOutcome(entry: DiffEntry): Outcome {
  if (entry.kind === "supportingMaterial") return "clarification";
  if (entry.kind === "openQuestion") return openQuestionOutcome(entry);
  if (entry.change !== "modified") return "change";
  const allowlist = ALLOWLIST_BY_KIND[entry.kind] ?? NOTHING;
  return onlyAllowed(entry, allowlist) ? "clarification" : "change";
}

function overallOf(items: readonly ClassifiedItem[]): Classification["overall"] {
  if (items.length === 0) return "none";
  return items.some((item) => item.outcome === "change") ? "change" : "clarification";
}

/**
 * Classifies every difference between `from` and `to`, sorted by item ID. `refs` names the two
 * versions, so only classification Decisions for exactly that pair apply. Pure.
 */
export function classifyVersions(
  from: Contract,
  to: Contract,
  decisions: readonly Decision[],
  refs: { from: string; to: string },
): Classification {
  const overrides = resolveOverrides(decisions, refs);
  const items = diffContracts(from, to).map((entry): ClassifiedItem => {
    const base = { itemId: entry.itemId, change: entry.change, aspects: [...entry.aspects] };
    const override = overrides.get(entry.itemId);
    if (override === undefined) return { ...base, outcome: defaultOutcome(entry) };
    const { outcome, decidedBy } = override;
    return decidedBy === undefined ? { ...base, outcome } : { ...base, outcome, decidedBy };
  });
  return { items, overall: overallOf(items) };
}
