import { z } from "zod";
import {
  ContractVersionRef,
  DefectId,
  EscalationId,
  FeatureId,
  Role,
  SchemaVersion,
} from "./common.ts";
import { SAFE_ARGUMENT_SOURCE } from "./git-plan.ts";
import { JiraIssueKey } from "./review-state.ts";

// Handoff plans (P4-14, HND-01, HND-02): the abstract ops `continuum handoff plan` emits once a
// Contract Version is Contract Ready: merge the `.continuum/` pull request, move the Jira story
// by transition name, and mirror open Escalations and Defects as Jira issues. The CLI never
// calls GitHub or Jira: CI (`gh`, `curl`) or the BA Workflow Skill (mcp-atlassian) carries the
// plan out. Arguments hold only IDs, keys, names and repo paths, never free text. Output only:
// never stored in the repo.

/** One argv element of the merge step: the git plans' safe character class. */
const ArgvElement = z.string().regex(new RegExp(SAFE_ARGUMENT_SOURCE));

/** A Jira transition name such as `Ready for Dev`: letters, digits, spaces and `._-`. */
export const TransitionName = z.string().regex(/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,63}$/u, {
  error: "must be a transition name of letters, digits, spaces, dots, dashes and underscores",
});

export const JiraProjectKey = z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/, {
  error: "must be a Jira project key such as PAY",
});

/** A repo-relative path under `.continuum/`. */
const RecordFile = z.string().regex(/^\.continuum\/[A-Za-z0-9._/-]+$/);

const MergeStep = z.strictObject({
  id: z.literal("merge"),
  op: z.literal("git.merge-auto"),
  /** `gh pr merge [<number>] --auto --merge`: GitHub merges when the required check passes. */
  argv: z.array(ArgvElement).min(1),
});

const TransitionStep = z.strictObject({
  id: z.literal("transition"),
  op: z.literal("jira.transition"),
  args: z.strictObject({ issueKey: JiraIssueKey, transition: TransitionName }),
  ifFails: z.literal("continue"),
});

const UpsertStep = z.strictObject({
  id: z.string().regex(/^(?:escalation|defect)-[a-z0-9-]+$/),
  op: z.literal("jira.issue.upsert"),
  args: z.strictObject({
    recordKind: z.enum(["escalation", "defect"]),
    recordId: z.union([EscalationId, DefectId]),
    /** The record's file: the skill reads the text from it, so no free text travels here. */
    file: RecordFile,
    /** Who the Jira issue is assigned to, by Role (the record's `ownerRole`). */
    ownerRole: Role,
    projectKey: JiraProjectKey.optional(),
    parentKey: JiraIssueKey.optional(),
  }),
  ifFails: z.literal("continue"),
});

const HandoffStep = z.discriminatedUnion("op", [MergeStep, TransitionStep, UpsertStep]);
export type HandoffStep = z.infer<typeof HandoffStep>;

export const HandoffPlan = z.strictObject({
  schemaVersion: SchemaVersion,
  kind: z.literal("handoff"),
  feature: FeatureId,
  version: ContractVersionRef,
  steps: z.array(HandoffStep).min(1),
});
export type HandoffPlan = z.infer<typeof HandoffPlan>;
