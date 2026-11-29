import type { Contract } from "../schemas/contract.ts";
import { canonicalize } from "../version/canonical.ts";

// Compares two Contracts item by item (P1-18, CTRT-08). Items are matched by ID, never by
// position, so moving an item is not a difference. Values are compared in canonical form
// (c14n-v1: NFC, LF line endings, no trailing whitespace), so a formatting-only edit is not a
// difference either. The two spellings of "empty" the schema allows are the same here: an absent
// list and `[]`, an absent `resolvedBy` and `null`. Lists of item IDs (`messages`, `relatesTo`)
// are compared as sets.

/** The kinds of Contract item `diff` reports on; `feature` is the Contract's own header. */
export type ItemKind =
  | "feature"
  | "requirement"
  | "acceptanceCriterion"
  | "field"
  | "message"
  | "supportingMaterial"
  | "openQuestion";

export type ItemChange = "added" | "removed" | "modified";

type Row = Readonly<Record<string, unknown>>;

export interface DiffEntry {
  /** The item ID, or `feature` for the Contract's header (title, summary). */
  readonly itemId: string;
  readonly kind: ItemKind;
  readonly change: ItemChange;
  /** Changed part names, in `ASPECT_ORDER`; empty for an added or removed item. */
  readonly aspects: readonly string[];
  /** The item's own parts before and after; a Requirement's ACs and Fields are their own items. */
  readonly before?: Row;
  readonly after?: Row;
}

/** The item ID `diff` uses for the Contract's header. */
export const FEATURE_ITEM_ID = "feature";

/** The order aspects are listed in: kind first, EARS parts in sentence order, provenance last. */
export const ASPECT_ORDER = [
  "kind",
  "title",
  "summary",
  "story",
  "priority",
  "independentTest",
  "pattern",
  "feature",
  "state",
  "trigger",
  "condition",
  "response",
  "messages",
  "name",
  "type",
  "mandatory",
  "limits",
  "format",
  "default",
  "text",
  "to",
  "cc",
  "subject",
  "body",
  "ref",
  "version",
  "note",
  "question",
  "relatesTo",
  "raisedBy",
  "resolvedBy",
  "provenance",
] as const;

/** Lists of item IDs whose order carries no meaning. */
const ID_SET_KEYS: ReadonlySet<string> = new Set(["messages", "relatesTo"]);
/** Parts of an item that are not compared: the ID it is matched by, and its child items. */
const SKIPPED_KEYS: ReadonlySet<string> = new Set(["id", "acceptanceCriteria", "fields"]);
/** Zero-padding for numbers inside IDs, so REQ-1000 sorts after REQ-999. */
const ID_NUMBER_WIDTH = 9;

interface Item {
  readonly id: string;
  readonly kind: ItemKind;
  readonly row: Row;
}

const item = (kind: ItemKind) => (row: Row & { readonly id: string }) => ({
  id: row.id,
  kind,
  row,
});

/** Every item of a Contract with its own parts; a Requirement row excludes its ACs and Fields. */
function itemsOf(contract: Contract): Map<string, Item> {
  const items: Item[] = [
    { id: FEATURE_ITEM_ID, kind: "feature", row: contract.feature },
    ...contract.requirements.flatMap((requirement) => [
      item("requirement")(requirement),
      ...requirement.acceptanceCriteria.map(item("acceptanceCriterion")),
      ...(requirement.fields ?? []).map(item("field")),
    ]),
    ...contract.messages.map(item("message")),
    ...contract.supportingMaterial.map(item("supportingMaterial")),
    ...contract.openQuestions.map(item("openQuestion")),
  ];
  return new Map(items.map((entry) => [entry.id, entry]));
}

/** The canonical text of one part, with both spellings of "empty" mapped to absent. */
function partText(key: string, value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) return canonicalize(value);
  if (value.length === 0) return undefined;
  const list: unknown[] = ID_SET_KEYS.has(key) ? value.map(String).toSorted() : value;
  return canonicalize(list);
}

const KNOWN_ASPECTS: readonly string[] = ASPECT_ORDER;

/** Known aspects in `ASPECT_ORDER`; an unknown one (impossible under the schema) goes last. */
function compareAspects(a: string, b: string): number {
  const rank = (aspect: string) => {
    const index = KNOWN_ASPECTS.indexOf(aspect);
    return index === -1 ? KNOWN_ASPECTS.length : index;
  };
  return rank(a) - rank(b) || compareText(a, b);
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** The parts that differ between two rows of the same item, in `ASPECT_ORDER`. */
function changedAspects(kind: ItemKind, before: Row, after: Row): string[] {
  const skipped = kind === "feature" ? new Set<string>() : SKIPPED_KEYS;
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !skipped.has(key))
    .filter((key) => partText(key, before[key]) !== partText(key, after[key]))
    .sort(compareAspects);
}

/** Sort key: numbers zero-padded so IDs compare by number; `feature` sorts after every item. */
const sortKey = (itemId: string): string =>
  itemId.replace(/\d+/g, (digits) => digits.padStart(ID_NUMBER_WIDTH, "0"));

function entryFor(id: string, old: Item | undefined, now: Item | undefined): DiffEntry[] {
  if (old === undefined) {
    return now === undefined
      ? []
      : [{ itemId: id, kind: now.kind, change: "added", aspects: [], after: now.row }];
  }
  if (now === undefined) {
    return [{ itemId: id, kind: old.kind, change: "removed", aspects: [], before: old.row }];
  }
  const aspects = changedAspects(now.kind, old.row, now.row);
  if (aspects.length === 0) return [];
  const { kind, row: after } = now;
  return [{ itemId: id, kind, change: "modified", aspects, before: old.row, after }];
}

/** Every difference between two Contracts, sorted by item ID. Never mutates its inputs. */
export function diffContracts(from: Contract, to: Contract): DiffEntry[] {
  const before = itemsOf(from);
  const after = itemsOf(to);
  const ids = [...new Set([...before.keys(), ...after.keys()])];
  return ids
    .flatMap((id) => entryFor(id, before.get(id), after.get(id)))
    .sort((a, b) => compareText(sortKey(a.itemId), sortKey(b.itemId)));
}
