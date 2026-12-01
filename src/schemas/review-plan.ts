import { z } from "zod";
import { ContentHash, ContractVersionRef, FeatureId, SchemaVersion } from "./common.ts";
import { SAFE_ARGUMENT_SOURCE } from "./git-plan.ts";
import { ConfluenceId } from "./review-state.ts";

// Review plans (ADR-0008 draft, P4-11): the abstract Review Surface operations `review publish`
// and `review record` emit for the BA Workflow Skill to carry out through the person's own
// mcp-atlassian. The CLI never calls Confluence. Each op maps to an mcp-atlassian tool in the
// skill reference `review-plans.md`. Arguments hold only IDs, names and file paths, all in the
// safe character class; the page body travels as a file. Output only: never stored in the repo.
// `ReviewResultInput` is what the agent records back: bookkeeping, never Sign-off evidence.

/** An argument value: the git plans' safe class, and never a leading `-`. */
export const SafeArgument = z
  .string()
  .regex(new RegExp(SAFE_ARGUMENT_SOURCE))
  .regex(/^[^-]/, { error: "must not start with -" });

/** An absolute path (POSIX, or a Windows drive with `/` separators), in the safe class. */
export const AbsoluteFile = SafeArgument.regex(/^(?:\/|[A-Za-z]:\/)/, {
  error: "must be an absolute path",
});

/** The page ID, or the ID the upsert step returned (a page the plan creates). */
const PageIdRef = z.union([ConfluenceId, z.strictObject({ fromStep: z.literal("upsert") })]);

const IfFails = z.literal("continue");

const CreateArgs = z.strictObject({
  mode: z.literal("create"),
  spaceKey: SafeArgument,
  title: SafeArgument,
  parentId: ConfluenceId.optional(),
  contentFormat: z.literal("storage"),
  contentFile: AbsoluteFile,
  // No `versionComment`: confluence_create_page has none (W0-4).
});

const UpdateArgs = z.strictObject({
  mode: z.literal("update"),
  pageId: ConfluenceId,
  title: SafeArgument,
  contentFormat: z.literal("storage"),
  contentFile: AbsoluteFile,
  versionComment: SafeArgument,
});

const UpsertStep = z.strictObject({
  id: z.literal("upsert"),
  op: z.literal("page.upsert"),
  args: z.discriminatedUnion("mode", [CreateArgs, UpdateArgs]),
});

/**
 * Sets the page's edit restriction to the publisher only. `read: "keep"`: the skill first reads
 * the current view restrictions and passes them back unchanged, because the tool replaces every
 * list and an omitted one becomes empty (W0-2). A view list is never part of the plan.
 */
const RestrictStep = z.strictObject({
  id: z.literal("restrict"),
  op: z.literal("page.restrict"),
  args: z.strictObject({
    pageId: PageIdRef,
    editUsers: z.array(SafeArgument).length(1),
    editGroups: z.array(SafeArgument).length(0),
    read: z.literal("keep"),
  }),
  ifFails: IfFails,
});

const LabelStep = z.strictObject({
  id: z.literal("label"),
  op: z.literal("page.label"),
  args: z.strictObject({ pageId: PageIdRef, name: SafeArgument }),
  ifFails: IfFails,
});

const VersionStep = z.strictObject({
  id: z.literal("version"),
  op: z.literal("page.version"),
  args: z.strictObject({ pageId: ConfluenceId }),
});

const PublishStep = z.discriminatedUnion("op", [UpsertStep, RestrictStep, LabelStep]);
export type ReviewPublishStep = z.infer<typeof PublishStep>;
export type ReviewVersionStep = z.infer<typeof VersionStep>;
export type ReviewPlanStep = ReviewPublishStep | ReviewVersionStep;

/** The page body file the CLI writes before it emits the plan (never the skill). */
const BodyFile = z.strictObject({ path: AbsoluteFile, written: z.literal(true) });

export const ReviewPublishPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("review-publish"),
  feature: FeatureId,
  version: ContractVersionRef,
  contentHash: ContentHash,
  bodyFile: BodyFile,
  steps: z.array(PublishStep).min(1),
});
export type ReviewPublishPlan = z.infer<typeof ReviewPublishPlan>;

/** Reads the page's current version when a create result carried none (gap G1). */
export const ReviewVersionPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("review-version"),
  feature: FeatureId,
  version: ContractVersionRef,
  steps: z.array(VersionStep).length(1),
});
export type ReviewVersionPlan = z.infer<typeof ReviewVersionPlan>;

export const ReviewPlan = z.discriminatedUnion("kind", [ReviewPublishPlan, ReviewVersionPlan]);
export type ReviewPlan = z.infer<typeof ReviewPlan>;

/**
 * `review record --input`: the result of a review publish plan, mapped by the agent from the
 * tool output. `pageVersion` may be absent: a create result need not carry one (gap G1); the
 * CLI then emits a `page.version` plan and records nothing yet.
 */
export const ReviewResultInput = z.strictObject({
  contractVersion: ContractVersionRef,
  pageId: ConfluenceId,
  pageVersion: z.int().positive().optional(),
  /** The publisher's Confluence username, as given to `review publish --as`. */
  publishedBy: SafeArgument,
});
export type ReviewResultInput = z.infer<typeof ReviewResultInput>;
