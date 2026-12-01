import type { ContractItemId, ContractVersionRef, FeatureId } from "../schemas/common.ts";
import type {
  CommentKind,
  CommentLedger,
  CommentRef,
  LedgerComment,
} from "../schemas/comment-ledger.ts";
import type { InputComment, ReviewCommentsInput } from "../schemas/review-comments-input.ts";
import type { CarriedComment } from "./render-page.ts";
import { parseSignoffLine } from "./signoff-line.ts";

// Comment intake and carry-forward (REV-02). Pure: merges one pull of the page's comments into
// the ledger. A Confluence comment keeps its `C<n>` ref, origin `onVersion` and resolution for
// ever; a new one gets the next ref. Nothing is ever removed, and a comment resolved on
// Confluence stays open until a Decision or Open Question resolves it in the ledger. Pulling the
// same input twice gives the same ledger.

const ITEM_ANCHOR =
  /<ac:structured-macro ac:name="anchor"[^>]*><ac:parameter ac:name="">([^<]+)<\/ac:parameter><\/ac:structured-macro>/u;
const ANY_ANCHOR_MACRO = new RegExp(ITEM_ANCHOR.source, "gu");
const SECTION_HEADING = /^<h[1-6]>/u;
const TAG = /<[^>]*>/gu;
/** Emphasis and code marks a reviewer may wrap the Sign-off line in (markdown from MCP). */
const LINE_MARKS = /[*_`~]/gu;
/** Bounds the walk up a reply chain; deeper chains take no anchor. */
const MAX_REPLY_DEPTH = 50;

const ENTITIES: Readonly<Record<string, string>> = {
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&amp;": "&",
};

const collapse = (text: string): string => text.normalize("NFC").replace(/\s+/gu, " ").trim();

const decode = (text: string): string =>
  text.replace(/&(?:lt|gt|quot|#39|apos|amp);/gu, (entity) => ENTITIES[entity] ?? entity);

const plainText = (xhtml: string): string =>
  decode(xhtml.replace(ANY_ANCHOR_MACRO, "").replace(TAG, " "));

export function emptyLedger(feature: FeatureId): CommentLedger {
  return { schemaVersion: 1, feature, comments: [] };
}

/** The text of each rendered item: from its anchored heading to the next heading. */
function itemTexts(page: string): ReadonlyMap<string, string> {
  const texts = new Map<string, string[]>();
  let current: string[] | undefined;
  for (const line of page.split("\n")) {
    const id = ITEM_ANCHOR.exec(line)?.[1];
    if (id !== undefined) {
      current = texts.get(id) ?? [];
      texts.set(id, current);
    } else if (SECTION_HEADING.test(line)) {
      current = undefined;
      continue;
    }
    current?.push(plainText(line));
  }
  return new Map([...texts].map(([id, parts]) => [id, collapse(parts.join(" "))]));
}

/**
 * The item whose rendered section holds the selected text, or `null` when no single item does
 * (in none, in several, or blank). The page is the storage XHTML from `renderPage`.
 */
export function anchorForSelection(page: string, selection: string): ContractItemId | null {
  const wanted = collapse(selection);
  if (wanted === "") return null;
  const matches = [...itemTexts(page)].filter(([, text]) => text.includes(wanted));
  const [only] = matches;
  return matches.length === 1 && only !== undefined ? only[0] : null;
}

/** A top-level footer comment whose whole text, without markup, is this feature's Sign-off line. */
function isSignoff(comment: InputComment, feature: FeatureId): boolean {
  if (comment.location !== "footer" || comment.parentId !== undefined) return false;
  const text = decode(comment.text.replace(TAG, " ")).replace(LINE_MARKS, "");
  return parseSignoffLine(text)?.feature === feature;
}

const refNumber = (ref: CommentRef): number => Number(ref.slice(1));

/** The first occurrence of each comment ID, in input order. */
function uniqueById(comments: readonly InputComment[]): InputComment[] {
  const seen = new Set<string>();
  return comments.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}

/** Existing refs kept; each new comment takes the next number after the highest ref. */
function assignRefs(
  ledger: CommentLedger,
  comments: readonly InputComment[],
): ReadonlyMap<string, CommentRef> {
  const refs = new Map<string, CommentRef>();
  for (const entry of ledger.comments) {
    if (entry.confluenceId !== null) refs.set(entry.confluenceId, entry.ref);
  }
  let next = Math.max(0, ...ledger.comments.map((c) => refNumber(c.ref))) + 1;
  for (const comment of comments) {
    if (refs.has(comment.id)) continue;
    refs.set(comment.id, `C${String(next)}`);
    next += 1;
  }
  return refs;
}

interface IntakeContext {
  readonly page: string;
  readonly byId: ReadonlyMap<string, InputComment>;
  readonly existing: ReadonlyMap<string, LedgerComment>;
}

/** An inline comment's own selection; a reply takes its parent's anchor. */
function anchorOf(comment: InputComment, context: IntakeContext, depth = 0): ContractItemId | null {
  if (comment.location === "inline" && comment.selection !== undefined) {
    return anchorForSelection(context.page, comment.selection);
  }
  if (comment.parentId === undefined || depth >= MAX_REPLY_DEPTH) return null;
  const known = context.existing.get(comment.parentId);
  if (known !== undefined) return known.anchor;
  const parent = context.byId.get(comment.parentId);
  return parent === undefined ? null : anchorOf(parent, context, depth + 1);
}

function kindOf(comment: InputComment, feature: FeatureId): CommentKind {
  if (comment.location === "inline") return "inline";
  return isSignoff(comment, feature) ? "signoff" : "footer";
}

export interface IntakeInput {
  readonly ledger: CommentLedger;
  readonly input: ReviewCommentsInput;
  /** The Contract Version the page shows now; new comments are made on it. */
  readonly onVersion: ContractVersionRef;
  /** The page body as rendered for that version, to place inline comments. */
  readonly page: string;
}

function toEntry(
  comment: InputComment,
  ref: CommentRef,
  parent: CommentRef | undefined,
  context: IntakeContext & { readonly feature: FeatureId; readonly onVersion: string },
): LedgerComment {
  const known = context.existing.get(comment.id);
  return {
    ref,
    confluenceId: comment.id,
    kind: kindOf(comment, context.feature),
    author: comment.author,
    onVersion: known?.onVersion ?? context.onVersion,
    anchor: known === undefined ? anchorOf(comment, context) : known.anchor,
    ...(parent === undefined ? {} : { parent }),
    text: comment.text,
    // A Decision resolved the text it saw; if the text changed on Confluence, the comment is open again.
    resolution: known === undefined || known.text !== comment.text ? null : known.resolution,
  };
}

/** Merges one pull into the ledger and returns a new ledger in `ref` order. */
export function intakeComments({ ledger, input, onVersion, page }: IntakeInput): CommentLedger {
  const comments = uniqueById(input.comments);
  const refs = assignRefs(ledger, comments);
  const context = {
    page,
    feature: ledger.feature,
    onVersion,
    byId: new Map(comments.map((c) => [c.id, c])),
    existing: new Map(
      ledger.comments.flatMap((c) =>
        c.confluenceId === null ? [] : [[c.confluenceId, c] as const],
      ),
    ),
  };
  const pulled = new Map<CommentRef, LedgerComment>();
  for (const comment of comments) {
    const ref = refs.get(comment.id);
    if (ref === undefined) continue;
    const parent = comment.parentId === undefined ? undefined : refs.get(comment.parentId);
    pulled.set(ref, toEntry(comment, ref, parent, context));
  }
  const merged = [...ledger.comments.filter((c) => !pulled.has(c.ref)), ...pulled.values()];
  merged.sort((a, b) => refNumber(a.ref) - refNumber(b.ref));
  return { ...ledger, comments: merged };
}

/** Unresolved comments for the page's carried-forward section, Sign-offs excluded. */
export function carriedComments(ledger: CommentLedger): CarriedComment[] {
  return ledger.comments
    .filter((c) => c.resolution === null && c.kind !== "signoff")
    .map(({ ref, onVersion, anchor, author, text }) => ({ ref, onVersion, anchor, author, text }));
}
