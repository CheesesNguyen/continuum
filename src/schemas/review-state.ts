import { z } from "zod";
import {
  ContentHash,
  ContractVersionRef,
  FeatureId,
  NonEmptyText,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";

// `state/review.yaml`: where a feature's Contract is published on the Review Surface (Confluence
// Data Center) and which page version holds which Contract Version. Written only by the CLI
// (`review record`). Bookkeeping, never Sign-off evidence. That every Contract Version named here
// exists and has this hash is a `check` rule (`review/unknown-version`, `review/hash-mismatch`).

const PAGE_ID_MAX_DIGITS = 20;

/** A Confluence content ID (a page or a comment): digits, kept as a string as the REST API and mcp-atlassian give it. */
export const ConfluenceId = z
  .string()
  .regex(new RegExp(`^[1-9][0-9]{0,${String(PAGE_ID_MAX_DIGITS - 1)}}$`), {
    error: "Must be a Confluence content ID such as 700001",
  });
export type ConfluenceId = z.infer<typeof ConfluenceId>;

/** A Jira issue key such as `PAY-101`. */
export const JiraIssueKey = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}-[1-9][0-9]{0,8}$/, {
  error: "Must be a Jira issue key such as PAY-101",
});
export type JiraIssueKey = z.infer<typeof JiraIssueKey>;

/** One Contract Version published as one page version. */
export const Publication = z.strictObject({
  contractVersion: ContractVersionRef,
  /** The content hash of that Contract Version. */
  contentHash: ContentHash,
  /** The Confluence page version that holds it. */
  pageVersion: z.int().positive(),
  recordedAt: UtcDateTime,
});
export type Publication = z.infer<typeof Publication>;

export const ReviewState = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: FeatureId,
  pageId: ConfluenceId,
  /** The Confluence username of the publisher; their own comments never count as a Sign-off. */
  publishedBy: NonEmptyText,
  /** In the order they were recorded. */
  publications: z.array(Publication).min(1),
  /** The Jira story the handoff mirrors to, once recorded. */
  jiraIssue: JiraIssueKey.optional(),
});
export type ReviewState = z.infer<typeof ReviewState>;
