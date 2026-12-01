import type { CommentLedger, CommentResolution } from "../schemas/comment-ledger.ts";

// The comment map (P4-12, REV-02). The resolve-review skill ends part 1 with one line per
// comment, `C1 → DEC-20261130-8c7f, intended class: clarification` or `C3 → OQ-003, open`.
// Pure: applies that text to the ledger as each comment's `resolution`. An ID that does not
// exist, a ref the ledger does not have or a line that is not a map line refuses the whole map,
// so a half-read map never reaches the ledger. A line naming both a Decision and an Open
// Question resolves by the Decision.

const MAP_LINE = /^(C[1-9][0-9]{0,8})\s*(?:→|->)\s*(.+)$/u;
const DECISION_ID = /\bDEC-\d{8}-[0-9a-f]{4}\b/u;
const OPEN_QUESTION_ID = /\bOQ-\d{3,9}\b/u;

/** The IDs a map may name: the feature's Decisions and the Open Questions of its Contract. */
export interface KnownResolutions {
  readonly decisions: ReadonlySet<string>;
  readonly openQuestions: ReadonlySet<string>;
}

export type CommentMapResult =
  | { readonly ok: true; readonly ledger: CommentLedger; readonly changed: number }
  | { readonly ok: false; readonly problems: readonly string[] };

type Parsed =
  | {
      readonly kind: "entry";
      readonly ref: string;
      readonly id: string;
      readonly isDecision: boolean;
    }
  | { readonly kind: "problem"; readonly message: string };

function parseLine(line: string, number: number): Parsed {
  const where = `line ${String(number)}`;
  const match = MAP_LINE.exec(line);
  if (match === null) {
    return { kind: "problem", message: `${where}: not a comment map line (expected "C1 → DEC-…")` };
  }
  const [, ref = "", rest = ""] = match;
  const decision = DECISION_ID.exec(rest)?.[0];
  if (decision !== undefined) return { kind: "entry", ref, id: decision, isDecision: true };
  const question = OPEN_QUESTION_ID.exec(rest)?.[0];
  if (question !== undefined) return { kind: "entry", ref, id: question, isDecision: false };
  return { kind: "problem", message: `${where}: ${ref} names no Decision or Open Question ID` };
}

function entryProblem(
  entry: Extract<Parsed, { kind: "entry" }>,
  refs: ReadonlySet<string>,
  known: KnownResolutions,
): string | undefined {
  if (!refs.has(entry.ref)) return `${entry.ref} is not a comment in the ledger`;
  const pool = entry.isDecision ? known.decisions : known.openQuestions;
  if (pool.has(entry.id)) return undefined;
  const what = entry.isDecision ? "Decision" : "Open Question";
  return `${entry.ref}: no ${what} ${entry.id} in this feature`;
}

/** Applies the map text to the ledger, or returns every problem found. */
export function applyCommentMap(
  ledger: CommentLedger,
  text: string,
  known: KnownResolutions,
): CommentMapResult {
  const lines = text
    .split(/\r\n?|\n/u)
    .map((line, index) => ({ text: line.trim(), number: index + 1 }))
    .filter((line) => line.text !== "");
  if (lines.length === 0) return { ok: false, problems: ["the comment map is empty"] };
  const refs = new Set(ledger.comments.map((c) => c.ref));
  const parsed = lines.map((line) => parseLine(line.text, line.number));
  const problems = parsed.flatMap((item) =>
    item.kind === "problem" ? [item.message] : [entryProblem(item, refs, known) ?? []].flat(),
  );
  if (problems.length > 0) return { ok: false, problems };
  const resolutions = new Map<string, CommentResolution>();
  for (const item of parsed) {
    if (item.kind === "entry") resolutions.set(item.ref, item.id);
  }
  let changed = 0;
  const comments = ledger.comments.map((comment) => {
    const next = resolutions.get(comment.ref);
    if (next === undefined || next === comment.resolution) return comment;
    changed += 1;
    return { ...comment, resolution: next };
  });
  return { ok: true, ledger: { ...ledger, comments }, changed };
}
