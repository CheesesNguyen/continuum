import { z } from "zod";
import { ContractVersionRef, FeatureId, NonEmptyText, SchemaVersion } from "./common.ts";

// Git plans (F4, D3, D25, ADR-0007): the git and gh commands `publish`, `start` and `step … update`
// emit for the BA Workflow Skill to run (publish, sync, and merge-finish or merge-abort while a
// merge is in progress). The CLI never runs them. A plan limits what an honest
// agent does; it enforces nothing. Output only: never stored in the repo.

/**
 * The one argv element allowed outside the safe character class (H1): makes `gh` git's only
 * credential helper for one command. Equals `GH_CREDENTIAL_HELPER` in src/plan/git-plan.ts
 * (schemas/ may not import plan/, so a test keeps them equal).
 */
export const CREDENTIAL_HELPER_ARGUMENT = "credential.helper=!gh auth git-credential";

/** Every other argv element: no spaces, quotes, `$`, backticks or shell metacharacters (H7). */
export const SAFE_ARGUMENT_SOURCE = "^[A-Za-z0-9._/@:=-]+$";

const ArgvElement = z.union([
  z.string().regex(new RegExp(SAFE_ARGUMENT_SOURCE)),
  z.literal(CREDENTIAL_HELPER_ARGUMENT),
]);
const Argv = z.array(ArgvElement).min(1);

export const GitPlanStep = z.strictObject({
  id: z.string().regex(/^[a-z]+$/),
  argv: Argv,
  /** Run first; when it exits 0, the step is skipped. */
  skipIf: Argv.optional(),
  /** Run once when `argv` fails; if it fails too, the plan stops. */
  ifFails: Argv.optional(),
});
export type GitPlanStep = z.infer<typeof GitPlanStep>;

/**
 * A message file a step reads (`commit -F`, `pr create --body-file`). The CLI writes it itself
 * before it emits the plan, never through a link, so `written` is always true; `text` is kept
 * for display. The skill never writes these files.
 */
export const MessageFile = z.strictObject({
  /** Relative to the repo root, in `.continuum/.work/` (D36). */
  path: z.string().regex(new RegExp(SAFE_ARGUMENT_SOURCE)),
  text: NonEmptyText,
  written: z.literal(true),
});
export type MessageFile = z.infer<typeof MessageFile>;

const Branch = z.string().regex(/^ba\/[a-z0-9]+(?:-[a-z0-9]+)*$/);

export const PublishPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("publish"),
  feature: FeatureId,
  version: ContractVersionRef,
  branch: Branch,
  /** Repo-relative, sorted, all under `.continuum/`. */
  files: z.array(z.string().regex(/^\.continuum\/[A-Za-z0-9._/-]+$/)).min(1),
  messageFiles: z.strictObject({ commit: MessageFile, pullRequest: MessageFile }),
  steps: z.array(GitPlanStep).min(1),
});
export type PublishPlan = z.infer<typeof PublishPlan>;

export const SyncPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("sync"),
  feature: FeatureId,
  branch: Branch,
  steps: z.array(GitPlanStep).min(1),
});
export type SyncPlan = z.infer<typeof SyncPlan>;

/** Finishes a merge whose conflicts are resolved: stage the feature's files, then commit (H6). */
export const MergeFinishPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("merge-finish"),
  feature: FeatureId,
  /** Repo-relative, sorted, all under `.continuum/`. */
  files: z.array(z.string().regex(/^\.continuum\/[A-Za-z0-9._/-]+$/)),
  steps: z.array(GitPlanStep).min(1),
});
export type MergeFinishPlan = z.infer<typeof MergeFinishPlan>;

/** Gives up a merge whose conflicts remain: `git merge --abort` (H6). */
export const MergeAbortPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("merge-abort"),
  feature: FeatureId,
  steps: z.array(GitPlanStep).min(1),
});
export type MergeAbortPlan = z.infer<typeof MergeAbortPlan>;

export const GitPlan = z.discriminatedUnion("kind", [
  PublishPlan,
  SyncPlan,
  MergeFinishPlan,
  MergeAbortPlan,
]);
export type GitPlan = z.infer<typeof GitPlan>;
