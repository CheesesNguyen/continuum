import { z } from "zod";
import { NonEmptyText } from "./common.ts";
import { ConfluenceId } from "./review-state.ts";

// `review pull --input`: the comments the BA's agent fetched from the feature's page (the
// `comments.fetch` op), mapped to this shape. Shaped so mcp-atlassian output fits it as is
// (SPIKES F5): it drops the author's username and the comment version, and gives times in the
// server's local time, so none of those is required. Bookkeeping only: nothing here is ever
// Sign-off evidence; that comes only from the raw REST fetch (`ready --evidence`).

export const COMMENT_LOCATIONS = ["footer", "inline"] as const;
export const CommentLocation = z.enum(COMMENT_LOCATIONS);
export type CommentLocation = z.infer<typeof CommentLocation>;

export const InputComment = z.strictObject({
  /** The Confluence comment ID. */
  id: ConfluenceId,
  location: CommentLocation,
  /** The author as the tool shows it (a display name through MCP); never used to confirm a Sign-off. */
  author: NonEmptyText,
  /** The author's username when the source gives one (the paste fallback); advisory only. */
  username: NonEmptyText.optional(),
  /** The comment body as text or markdown. */
  text: NonEmptyText,
  /** For an inline comment: the page text the reviewer selected. */
  selection: z.string().optional(),
  /** The comment this one replies to. */
  parentId: ConfluenceId.optional(),
  /** Resolved on Confluence; does not resolve it in the ledger. */
  resolved: z.boolean().optional(),
  /** As the tool shows it, in any format; informational only. */
  createdAt: z.string().optional(),
});
export type InputComment = z.infer<typeof InputComment>;

export const ReviewCommentsInput = z.strictObject({
  /** The page the comments were read from. */
  pageId: ConfluenceId,
  /** Set when the tool capped the read; such an input is refused by `review pull`. */
  truncated: z.boolean().optional(),
  comments: z.array(InputComment),
});
export type ReviewCommentsInput = z.infer<typeof ReviewCommentsInput>;
