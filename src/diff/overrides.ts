import type { Finding } from "../gate/report.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import { diffContracts } from "./diff.ts";

// Classification Decisions (P1-19, CTRT-08): a Decision whose `classification` names the two
// compared versions overrides the default outcome of the items it lists. Decisions apply in
// `createdAt` order and the latest wins, so a Required Reviewer's later escalation beats an
// earlier BA downgrade. Only a Decision a person stated or confirmed applies: an `ai-inferred`
// one has no effect until the BA confirms it (`check` reports it as `classification/ai-inferred`).
// The random ID suffix is not time order, so two Decisions with the same `createdAt` touching one
// item cannot be ordered: that is an error (`classification/same-time`) and the item counts as a
// Change until one of them gets a different `createdAt`; no later Decision hides the tie.
// These Decisions apply in `diff`, `check` and `status`. The trusted `ready` (and `handoff plan`)
// ignores them and uses the default table only, since they are files the BA's agent can write
// (Phase 4 W2 review H1); a downgrade backed by the Review Surface is deferred (Phase 4 PLAN).

export type Outcome = "change" | "clarification";

export interface VersionPair {
  readonly from: string;
  readonly to: string;
}

/** The outcome a Decision set for one item; no `decidedBy` when a same-time tie decided it. */
export interface Override {
  readonly outcome: Outcome;
  readonly decidedBy?: string;
}

export interface SameTimeConflict {
  readonly from: string;
  readonly to: string;
  readonly itemId: string;
  /** The tied Decisions, sorted by ID. */
  readonly decisionIds: readonly string[];
}

interface Classifying {
  readonly decision: Decision;
  readonly classification: NonNullable<Decision["classification"]>;
  /** `createdAt` in milliseconds, so `…:00Z` and `…:00.000Z` are the same instant. */
  readonly time: number;
}

const AI_INFERRED = "ai-inferred";

/** Classification Decisions that apply: every one that is not `ai-inferred`. */
function classifying(decisions: readonly Decision[]): Classifying[] {
  return decisions.flatMap(({ classification, ...rest }) =>
    classification === undefined || rest.provenance === AI_INFERRED
      ? []
      : [
          {
            decision: { ...rest, classification },
            classification,
            time: Date.parse(rest.createdAt),
          },
        ],
  );
}

const isFor = (pair: VersionPair) => (entry: Classifying) =>
  entry.classification.from === pair.from && entry.classification.to === pair.to;

/** Groups entries by `createdAt` instant, earliest first. */
function byInstant(entries: readonly Classifying[]): Classifying[][] {
  const groups = new Map<number, Classifying[]>();
  for (const entry of entries) groups.set(entry.time, [...(groups.get(entry.time) ?? []), entry]);
  return [...groups.entries()].sort(([a], [b]) => a - b).map(([, group]) => group);
}

/** Item ID → the Decisions of one instant that list it (each Decision counted once). */
function itemsOfGroup(group: readonly Classifying[]): Map<string, Classifying[]> {
  const byItem = new Map<string, Classifying[]>();
  for (const entry of group) {
    for (const itemId of new Set(entry.classification.items)) {
      byItem.set(itemId, [...(byItem.get(itemId) ?? []), entry]);
    }
  }
  return byItem;
}

/** Item IDs two or more of `entries` set at the same instant. */
function tiedItems(entries: readonly Classifying[]): Map<string, Classifying[]> {
  return new Map(
    byInstant(entries).flatMap((group) =>
      [...itemsOfGroup(group)].filter(([, tied]) => tied.length > 1),
    ),
  );
}

/**
 * The winning outcome per item for the Decisions that classify `pair`. A tied item is a change
 * decided by no Decision, exactly the items `sameTimeConflicts` reports for the pair.
 */
export function resolveOverrides(
  decisions: readonly Decision[],
  pair: VersionPair,
): ReadonlyMap<string, Override> {
  const entries = classifying(decisions).filter(isFor(pair));
  const result = new Map<string, Override>();
  for (const entry of [...entries].sort((a, b) => a.time - b.time)) {
    for (const itemId of entry.classification.items) {
      result.set(itemId, { outcome: entry.classification.outcome, decidedBy: entry.decision.id });
    }
  }
  for (const itemId of tiedItems(entries).keys()) result.set(itemId, { outcome: "change" });
  return result;
}

const pairKey = (entry: Classifying): string =>
  `${entry.classification.from}\u0000${entry.classification.to}`;

/** Every item two or more classification Decisions set at the same instant, per version pair. */
export function sameTimeConflicts(decisions: readonly Decision[]): SameTimeConflict[] {
  const pairs = new Map<string, Classifying[]>();
  for (const entry of classifying(decisions)) {
    pairs.set(pairKey(entry), [...(pairs.get(pairKey(entry)) ?? []), entry]);
  }
  return [...pairs.values()].flatMap((entries) =>
    [...tiedItems(entries)].map(([itemId, tied]) => ({
      from: tied[0]?.classification.from ?? "",
      to: tied[0]?.classification.to ?? "",
      itemId,
      decisionIds: tied.map((entry) => entry.decision.id).sort(),
    })),
  );
}

// --- `check` integrity rules on classification Decisions ----------------------------------------

type Path = readonly PropertyKey[];

/** The parts of a loaded file these rules need (structurally the loader's `LoadedFile`). */
export interface ClassificationSource<T> {
  readonly file: string;
  readonly value: T;
  readonly locate: (path: Path) => { readonly line: number; readonly column: number };
}

export interface ClassificationInput {
  readonly decisions: readonly ClassificationSource<Decision>[];
  readonly versions: readonly ClassificationSource<ContractVersion>[];
  /** Sources with a file that failed to load; a missing version may be in a broken file. */
  readonly failed: ReadonlySet<string>;
}

const q = (value: string): string => JSON.stringify(value);

function finding(
  source: ClassificationSource<Decision>,
  path: Path,
  rule: string,
  message: string,
  kind: Finding["kind"] = "invalid",
): Finding {
  const { id } = source.value;
  return { rule, kind, itemId: id, file: source.file, ...source.locate(path), message };
}

/** An ai-inferred classification is a gate finding: `check` exits 1, `publish` is not blocked. */
function aiInferred(source: ClassificationSource<Decision>): Finding[] {
  const { id, classification, provenance } = source.value;
  if (classification === undefined || provenance !== AI_INFERRED) return [];
  const message = `${id} classifies items but is ai-inferred; it has no effect until the BA confirms it`;
  return [finding(source, ["classification"], "classification/ai-inferred", message, "gate")];
}

/** Version name → its Contract, read from the file name `versions/<v>.yaml`. */
function versionsByFileName(input: ClassificationInput): Map<string, ContractVersion> {
  return new Map(
    input.versions.map((source) => [
      source.file.slice(source.file.lastIndexOf("/") + 1).replace(/\.yaml$/, ""),
      source.value,
    ]),
  );
}

function unknownVersions(
  source: ClassificationSource<Decision>,
  known: ReadonlyMap<string, ContractVersion>,
): Finding[] {
  const { classification } = source.value;
  if (classification === undefined) return [];
  return (["from", "to"] as const)
    .filter((end) => !known.has(classification[end]))
    .map((end) => {
      const version = classification[end];
      const message = `classification.${end} names ${q(version)}, which has no versions/${version}.yaml`;
      return finding(source, ["classification", end], "classification/unknown-version", message);
    });
}

function itemsNotInDiff(
  source: ClassificationSource<Decision>,
  known: ReadonlyMap<string, ContractVersion>,
): Finding[] {
  const { classification } = source.value;
  const from = classification && known.get(classification.from);
  const to = classification && known.get(classification.to);
  if (classification === undefined || from === undefined || to === undefined) return [];
  const differences = new Set(diffContracts(from.contract, to.contract).map((e) => e.itemId));
  return classification.items.flatMap((itemId, index) => {
    if (differences.has(itemId)) return [];
    const message = `classification.items names ${q(itemId)}, which is not a difference between ${classification.from} and ${classification.to}`;
    const path = ["classification", "items", index];
    return [finding(source, path, "classification/item-not-in-diff", message)];
  });
}

function sameTimeFindings(input: ClassificationInput): Finding[] {
  const byId = new Map(input.decisions.map((source) => [source.value.id, source]));
  return sameTimeConflicts(input.decisions.map((source) => source.value)).flatMap((conflict) =>
    conflict.decisionIds.flatMap((id) => {
      const source = byId.get(id);
      if (source === undefined) return [];
      const others = conflict.decisionIds
        .filter((other) => other !== id)
        .map(q)
        .join(", ");
      const message = `classification of ${q(conflict.itemId)} (${conflict.from} to ${conflict.to}) is also set by ${others} at the same createdAt, so neither can be ordered; give one of them a different createdAt (until then the item counts as a change)`;
      return [finding(source, ["createdAt"], "classification/same-time", message)];
    }),
  );
}

/**
 * `classification/unknown-version`, `classification/item-not-in-diff`, `classification/same-time`
 * (invalid) and `classification/ai-inferred` (gate).
 */
export function checkClassifications(input: ClassificationInput): Finding[] {
  const known = versionsByFileName(input);
  const isVersionListComplete = !input.failed.has("versions");
  return [
    ...input.decisions.flatMap((source) => [
      ...(isVersionListComplete ? unknownVersions(source, known) : []),
      ...itemsNotInDiff(source, known),
      ...aiInferred(source),
    ]),
    ...sameTimeFindings(input),
  ];
}
