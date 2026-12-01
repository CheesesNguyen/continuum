import type { CommentLedger, LedgerComment } from "../schemas/comment-ledger.ts";
import type { ContractVersionRef } from "../schemas/common.ts";
import type { EditSuggestion } from "./edits.ts";

// Direct-edit suggestions as ledger entries (P4-12, REV-03). Pure: each suggestion becomes a
// `direct-edit` comment with the next `C<n>` and no Confluence ID, so it goes to the Resolve
// Review Slot like any comment. The same suggestion (editor, page version, anchor and text)
// is never added twice.

const refNumber = (ref: string): number => Number(ref.slice(1));

/** The entry text: who edited which page version, and the removed and added text. */
export function suggestionText(suggestion: EditSuggestion): string {
  const parts = [
    `${suggestion.editor} edited the page directly (page version ${String(suggestion.pageVersion)}).`,
  ];
  if (suggestion.removed !== "") parts.push(`Removed:\n${suggestion.removed}`);
  if (suggestion.added !== "") parts.push(`Added:\n${suggestion.added}`);
  return parts.join("\n\n");
}

export interface AddedEdits {
  readonly ledger: CommentLedger;
  /** How many suggestions were new. */
  readonly added: number;
}

/** Appends the suggestions not already in the ledger, made on `onVersion`. */
export function addEditSuggestions(
  ledger: CommentLedger,
  suggestions: readonly EditSuggestion[],
  onVersion: ContractVersionRef,
): AddedEdits {
  const seen = new Set(
    ledger.comments
      .filter((c) => c.kind === "direct-edit")
      .map((c) => `${c.author}\n${c.anchor ?? ""}\n${c.text}`),
  );
  let next = Math.max(0, ...ledger.comments.map((c) => refNumber(c.ref))) + 1;
  const added: LedgerComment[] = [];
  for (const suggestion of suggestions) {
    const text = suggestionText(suggestion);
    const key = `${suggestion.editor}\n${suggestion.anchor ?? ""}\n${text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    added.push({
      ref: `C${String(next)}`,
      confluenceId: null,
      kind: "direct-edit",
      author: suggestion.editor,
      onVersion,
      anchor: suggestion.anchor,
      text,
      resolution: null,
    });
    next += 1;
  }
  return { ledger: { ...ledger, comments: [...ledger.comments, ...added] }, added: added.length };
}
