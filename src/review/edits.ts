import { ContractItemId } from "../schemas/common.ts";

// Direct-edit suggestions (REV-03). Pure: a line diff of two texts of the same page, as the
// Atlassian converter returned them, turned into one suggested change per hunk. Each one names
// the nearest Contract item ID at or above the hunk in the base text, or `null` above the first.

/** A change someone made on the page itself, to be decided like a comment. */
export interface EditSuggestion {
  readonly editor: string;
  readonly pageVersion: number;
  /** The nearest item above the hunk, or `null` when the hunk is above the first item. */
  readonly anchor: ContractItemId | null;
  /** The base text of the hunk; empty for an addition. */
  readonly removed: string;
  /** The edited text of the hunk; empty for a deletion. */
  readonly added: string;
}

export interface SuggestEditsInput {
  readonly base: string;
  readonly edited: string;
  readonly editor: string;
  readonly pageVersion: number;
}

/** A non-blank line and where it sits in its text. */
interface Row {
  readonly text: string;
  readonly index: number;
}

/** Where a hunk sits: `removed` and `added` are the first and last row indexes in each text. */
interface Hunk {
  readonly baseStart: number;
  readonly removed: readonly [number, number] | null;
  readonly added: readonly [number, number] | null;
}

/** The most cells the diff table may hold (2,000 × 2,000 lines) after the common ends are cut. */
const MAX_DIFF_CELLS = 4_000_000;

/** Leading heading, list, quote and emphasis marks that may come before an item ID. */
const LEADING_MARKS = /^[\s#>*_`-]*/u;

const toLines = (text: string): string[] => text.replace(/\r\n?/gu, "\n").trimEnd().split("\n");

/** Blank lines never start or end a hunk, so a section's inner blanks stay in its text. */
const rowsOf = (lines: readonly string[]): Row[] =>
  lines.flatMap((text, index) => (text.trim() === "" ? [] : [{ text, index }]));

/** The item ID a line starts with, once markdown marks are dropped; `null` for any other line. */
function itemIdOf(line: string): ContractItemId | null {
  const token = line.replace(LEADING_MARKS, "").split(/[\s*_`]/u, 1)[0] ?? "";
  const parsed = ContractItemId.safeParse(token);
  return parsed.success ? parsed.data : null;
}

/** Longest-common-subsequence table, built from the ends so a forward walk reads it. */
function lcsTable(a: readonly Row[], b: readonly Row[]): number[][] {
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const row = table[i] as number[];
      row[j] =
        a[i]?.text === b[j]?.text
          ? ((table[i + 1] as number[])[j + 1] as number) + 1
          : Math.max((table[i + 1] as number[])[j] as number, row[j + 1] as number);
    }
  }
  return table;
}

function commonEnds(base: readonly Row[], edited: readonly Row[]): [number, number] {
  const limit = Math.min(base.length, edited.length);
  let head = 0;
  while (head < limit && base[head]?.text === edited[head]?.text) head += 1;
  let tail = 0;
  while (
    tail < limit - head &&
    base[base.length - 1 - tail]?.text === edited[edited.length - 1 - tail]?.text
  ) {
    tail += 1;
  }
  return [head, tail];
}

/** Diffs only the part between the common first and last lines, so a small edit stays cheap. */
function hunksOf(base: readonly Row[], edited: readonly Row[]): Hunk[] {
  const [head, tail] = commonEnds(base, edited);
  const middleBase = base.slice(head, base.length - tail);
  const middleEdited = edited.slice(head, edited.length - tail);
  if (middleBase.length * middleEdited.length > MAX_DIFF_CELLS) {
    throw new RangeError(
      `the two page texts differ over too many lines to compare (${String(middleBase.length)} and ${String(middleEdited.length)}); compare them by hand`,
    );
  }
  // A pure addition at the end of the middle sits just above the first common line after it.
  const after = base[base.length - tail]?.index ?? Number.MAX_SAFE_INTEGER;
  return diffRows(middleBase, middleEdited, after);
}

function diffRows(base: readonly Row[], edited: readonly Row[], after: number): Hunk[] {
  const table = lcsTable(base, edited);
  const at = (i: number, j: number): number => (table[i] as number[])[j] as number;
  const hunks: Hunk[] = [];
  let removed: [number, number] | null = null;
  let added: [number, number] | null = null;
  let start = 0;
  const flush = (): void => {
    if (removed !== null || added !== null) hunks.push({ baseStart: start, removed, added });
    removed = null;
    added = null;
  };
  let i = 0;
  let j = 0;
  while (i < base.length || j < edited.length) {
    if (i < base.length && j < edited.length && base[i]?.text === edited[j]?.text) {
      flush();
      i += 1;
      j += 1;
      continue;
    }
    if (removed === null && added === null) start = base[i]?.index ?? after;
    if (j >= edited.length || (i < base.length && at(i + 1, j) >= at(i, j + 1))) {
      const index = (base[i] as Row).index;
      removed = [removed?.[0] ?? index, index];
      i += 1;
    } else {
      const index = (edited[j] as Row).index;
      added = [added?.[0] ?? index, index];
      j += 1;
    }
  }
  flush();
  return hunks;
}

/** The nearest item ID at or above `last` (a base line index), or `null`. */
function nearestItem(base: readonly string[], last: number): ContractItemId | null {
  for (let i = Math.min(last, base.length - 1); i >= 0; i -= 1) {
    const id = itemIdOf(base[i] as string);
    if (id !== null) return id;
  }
  return null;
}

const slice = (lines: readonly string[], range: readonly [number, number] | null): string =>
  range === null
    ? ""
    : lines
        .slice(range[0], range[1] + 1)
        .join("\n")
        .trim();

/** One suggestion per hunk, in page order; none when the texts match apart from line endings. */
export function suggestEdits({
  base,
  edited,
  editor,
  pageVersion,
}: SuggestEditsInput): EditSuggestion[] {
  const baseLines = toLines(base);
  const editedLines = toLines(edited);
  return hunksOf(rowsOf(baseLines), rowsOf(editedLines)).map((hunk) => ({
    editor,
    pageVersion,
    // A hunk that removes lines is anchored from its first removed line; a pure addition from the line above.
    anchor: nearestItem(baseLines, hunk.removed === null ? hunk.baseStart - 1 : hunk.baseStart),
    removed: slice(baseLines, hunk.removed),
    added: slice(editedLines, hunk.added),
  }));
}
