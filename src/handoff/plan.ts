import type { ContractVersionRef, FeatureId, Role } from "../schemas/common.ts";
import type { HandoffPlan, HandoffStep } from "../schemas/handoff-plan.ts";
import { JiraProjectKey, TransitionName } from "../schemas/handoff-plan.ts";
import { JiraIssueKey } from "../schemas/review-state.ts";

// Builds the handoff plan (P4-14, HND-01, HND-02). Pure and deterministic. A Contract Ready
// version gets a `git.merge-auto` step; when the Jira story is recorded and the config names the
// ready transition, a `jira.transition` step by name; and every open Escalation and Defect gets
// a `jira.issue.upsert` step assigned by Role (the thin slice: live mirroring is Phases 5 and 6).

const SCHEMA_VERSION = 1;
const PR_NUMBER = /^[1-9][0-9]{0,8}$/;

/** An open Escalation or Defect to mirror: its ID, its file and the Role that owns it. */
export interface MirrorRecord {
  readonly id: string;
  /** Repo-relative, with `/` separators. */
  readonly file: string;
  readonly ownerRole: Role;
}

export interface HandoffInput {
  readonly feature: FeatureId;
  readonly version: ContractVersionRef;
  /** The pull request to merge; without it `gh` uses the current branch's. */
  readonly pullRequest?: string | undefined;
  /** The Jira transition from config; no Jira steps for the story without it. */
  readonly readyTransition?: string | undefined;
  /** The Jira story recorded in `state/review.yaml`. */
  readonly jiraIssue?: string | undefined;
  /** Open Escalations, sorted by ID. */
  readonly escalations: readonly MirrorRecord[];
  /** Open Defects, sorted by ID; `ownerRole` follows the classification. */
  readonly defects: readonly MirrorRecord[];
}

/** The Role a Defect is routed to: code-fault DEV, requirement-gap BA, wrong-test Tester. */
export function defectOwner(classification: "code-fault" | "requirement-gap" | "wrong-test"): Role {
  if (classification === "code-fault") return "DEV";
  return classification === "requirement-gap" ? "BA" : "Tester";
}

/** The input values that would not pass the plan schema, sorted; empty when all pass. */
function unsafeValues(input: HandoffInput): string[] {
  const bad: string[] = [];
  if (input.pullRequest !== undefined && !PR_NUMBER.test(input.pullRequest)) {
    bad.push(input.pullRequest);
  }
  const transition = input.readyTransition;
  if (transition !== undefined && !TransitionName.safeParse(transition).success) {
    bad.push(transition);
  }
  if (input.jiraIssue !== undefined && !JiraIssueKey.safeParse(input.jiraIssue).success) {
    bad.push(input.jiraIssue);
  }
  return [...new Set(bad)].sort();
}

const projectOf = (issueKey: string): string => issueKey.slice(0, issueKey.lastIndexOf("-"));

function upsertStep(
  recordKind: "escalation" | "defect",
  record: MirrorRecord,
  story: string | undefined,
): HandoffStep {
  const jira =
    story === undefined || !JiraProjectKey.safeParse(projectOf(story)).success
      ? {}
      : { projectKey: projectOf(story), parentKey: story };
  return {
    id: `${recordKind}-${record.id.toLowerCase()}`,
    op: "jira.issue.upsert",
    args: {
      recordKind,
      recordId: record.id,
      file: record.file,
      ownerRole: record.ownerRole,
      ...jira,
    },
    ifFails: "continue",
  };
}

/** The handoff plan, or the input values outside the safe class (nothing is emitted). */
export function buildHandoffPlan(
  input: HandoffInput,
): HandoffPlan | { readonly unsafe: readonly string[] } {
  const unsafe = unsafeValues(input);
  if (unsafe.length > 0) return { unsafe };
  const merge: HandoffStep = {
    id: "merge",
    op: "git.merge-auto",
    argv: [
      "gh",
      "pr",
      "merge",
      ...(input.pullRequest === undefined ? [] : [input.pullRequest]),
      "--auto",
      "--merge",
    ],
  };
  const transition: HandoffStep[] =
    input.jiraIssue === undefined || input.readyTransition === undefined
      ? []
      : [
          {
            id: "transition",
            op: "jira.transition",
            args: { issueKey: input.jiraIssue, transition: input.readyTransition },
            ifFails: "continue",
          },
        ];
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: "handoff",
    feature: input.feature,
    version: input.version,
    steps: [
      merge,
      ...transition,
      ...input.escalations.map((record) => upsertStep("escalation", record, input.jiraIssue)),
      ...input.defects.map((record) => upsertStep("defect", record, input.jiraIssue)),
    ],
  };
}

function argText(value: unknown): string {
  return Array.isArray(value) ? value.join(" ") : String(value);
}

function stepText(step: HandoffStep): string {
  if (step.op === "git.merge-auto") return `  ${step.id}: ${step.op} ${argText(step.argv)}\n`;
  const args = Object.entries(step.args).map(([key, value]) => `${key}=${argText(value)}`);
  return `  ${step.id}: ${[step.op, ...args].join(" ")} (if it fails: ${step.ifFails})\n`;
}

/** The plan as text for a person: one line per step. */
export function handoffPlanText(plan: HandoffPlan): string {
  return plan.steps.map(stepText).join("");
}
