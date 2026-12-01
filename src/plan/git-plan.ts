import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import type {
  GitPlan,
  GitPlanStep,
  MergeAbortPlan,
  MergeFinishPlan,
  PublishPlan,
  SyncPlan,
} from "../schemas/git-plan.ts";
import { SAFE_ARGUMENT_SOURCE } from "../schemas/git-plan.ts";
import type { OpenCounts } from "./pr-body.ts";
import { prBody } from "./pr-body.ts";

// The publish plan and the sync plan (F4, D3, D25, ADR-0007). Pure functions of the repo files:
// the CLI never runs git; the BA Workflow Skill runs these steps with git and gh. Free text
// (commit message, PR body) travels only in files the CLI writes itself before it emits the
// plan, listed in `messageFiles` with `written: true`; argv holds only names that pass the
// character test (H7).

/**
 * The one argv element allowed outside the character class (H1): with an empty
 * `credential.helper=` before it, `gh` is git's only credential helper for one command. Plain
 * HTTPS git has no usable credentials headless (SPIKES (a)). Never holds derived text.
 */
export const GH_CREDENTIAL_HELPER = "credential.helper=!gh auth git-credential";

const SAFE_ARGUMENT = new RegExp(SAFE_ARGUMENT_SOURCE);
const BRANCH_PREFIX = "ba/";
const REMOTE = "origin";
const REMOTE_HEAD = "origin/HEAD";
/**
 * The agent's working folder, repo-relative (D36): a Host Agent's sandbox refuses agent
 * writes under `.git/`, so Decision drafts live in `.continuum/.work/`, which the CLI creates with a
 * self-ignoring `.gitignore`. Plans never stage it, and the loader never reads it.
 */
export const WORK_DIR = ".continuum/.work";
/** Where a skill writes a Decision draft before `decision add --input` (by convention). */
export const DECISION_DRAFT_PATH = `${WORK_DIR}/decision-draft.yaml`;
const WORK_PREFIX = `${WORK_DIR}/`;
const MESSAGE_DIR = "continuum";

/**
 * The publish plan's message files (D36, amended): under `<gitDir>/continuum/`, because a
 * branch switch overwrites ignored work-tree files but never writes inside the git dir. The
 * CLI writes them itself. `gitDir` is relative to the repo root with `/` separators.
 */
export function messageFilePaths(gitDir: string): { commit: string; body: string } {
  const dir = `${gitDir}/${MESSAGE_DIR}`;
  return { commit: `${dir}/commit-message.txt`, body: `${dir}/pr-body.md` };
}
const WITH_GH_CREDENTIALS = ["git", "-c", "credential.helper=", "-c", GH_CREDENTIAL_HELPER];

export function isSafeArgument(value: string): boolean {
  return value === GH_CREDENTIAL_HELPER || SAFE_ARGUMENT.test(value);
}

/**
 * A value derived from repo data (branch, PR title, a staged file, a message path) passes the
 * character test and does not start with `-`, so git and gh never read it as an option (L1).
 * Fixed flags such as `--no-edit` are written in this file and never derived.
 */
export function isDerivedArgumentSafe(value: string): boolean {
  return SAFE_ARGUMENT.test(value) && !value.startsWith("-");
}

/** Every argv element of `plan` that fails the test, sorted, each once. */
export function unsafeArguments(plan: GitPlan): string[] {
  const elements = plan.steps.flatMap((step) => [
    ...step.argv,
    ...(step.skipIf ?? []),
    ...(step.ifFails ?? []),
  ]);
  return [...new Set(elements.filter((element) => !isSafeArgument(element)))].sort();
}

const branchOf = (feature: string): string => `${BRANCH_PREFIX}${feature}`;

/** BA-02's pull: fetch, switch or create the BA branch, then merge the default branch. */
export function buildSyncPlan(feature: string): SyncPlan {
  const branch = branchOf(feature);
  return {
    schemaVersion: 1,
    kind: "sync",
    feature,
    branch,
    steps: [
      { id: "fetch", argv: [...WITH_GH_CREDENTIALS, "fetch", REMOTE] },
      {
        id: "branch",
        argv: ["git", "switch", branch],
        // --no-track: no upstream, so nothing is written to `.git/config`, which a Host Agent's
        // sandbox denies (D31). Push names its remote and branch, so it needs no upstream.
        ifFails: ["git", "switch", "-c", branch, "--no-track", REMOTE_HEAD],
      },
      // Never --ff-only: it fails once the branches diverge; a conflict stops the plan.
      { id: "merge", argv: ["git", "merge", "--no-edit", REMOTE_HEAD] },
    ],
  };
}

/**
 * Finishes a merge once the feature's files hold no conflict marker (H6): stage `files` (the
 * feature's `.continuum/` files, from the CLI), then `git commit --no-edit`. Or the files that
 * fail the derived-argument test.
 */
export function buildMergeFinishPlan(
  feature: string,
  files: readonly string[],
): MergeFinishPlan | { readonly unsafe: readonly string[] } {
  const sorted = [...files].sort();
  const unsafe = [...new Set(sorted.filter((file) => !isDerivedArgumentSafe(file)))].sort();
  if (unsafe.length > 0) return { unsafe };
  const stage: GitPlanStep[] =
    sorted.length === 0 ? [] : [{ id: "stage", argv: ["git", "add", "--", ...sorted] }];
  return {
    schemaVersion: 1,
    kind: "merge-finish",
    feature,
    files: sorted,
    steps: [...stage, { id: "commit", argv: ["git", "commit", "--no-edit"] }],
  };
}

/** Gives up a merge while conflicts remain (H6): one fixed step. */
export function buildMergeAbortPlan(feature: string): MergeAbortPlan {
  return {
    schemaVersion: 1,
    kind: "merge-abort",
    feature,
    steps: [{ id: "abort", argv: ["git", "merge", "--abort"] }],
  };
}

export interface PublishPlanInput {
  readonly feature: string;
  /** The version to publish or retry: the one just written, or the latest when unchanged. */
  readonly version: ContractVersion;
  readonly previous: ContractVersion | undefined;
  readonly decisions: readonly Decision[];
  readonly open: OpenCounts;
  /** Repo-relative paths of config.yaml and every file in the feature folder. */
  readonly files: readonly string[];
  /** The git dir, relative to the repo root with `/` separators (`.git` or a worktree's). */
  readonly gitDir: string;
}

function publishSteps(branch: string, title: string, files: readonly string[], paths: Paths) {
  const steps: GitPlanStep[] = [
    { id: "branch", argv: ["git", "switch", branch], ifFails: ["git", "switch", "-c", branch] },
    { id: "stage", argv: ["git", "add", "--", ...files] },
    {
      id: "commit",
      skipIf: ["git", "diff", "--cached", "--quiet"],
      argv: ["git", "commit", "-F", paths.commit],
    },
    { id: "push", argv: [...WITH_GH_CREDENTIALS, "push", REMOTE, branch] },
    { id: "auth", argv: ["gh", "auth", "status"] },
    // Always try to create: `gh pr view <branch>` exits 0 for a CLOSED or MERGED PR too, so as a
    // skipIf it would hide the next PR. Create fails while an open PR exists for the branch; the
    // fallback then prints that PR's `url` and `state` (two `--json` flags: a comma is outside
    // the argv class). The skill reports the URL only when `state` is OPEN.
    {
      id: "pr",
      argv: ["gh", "pr", "create", "--head", branch, "--title", title, "--body-file", paths.body],
      ifFails: ["gh", "pr", "view", branch, "--json", "url", "--json", "state"],
    },
  ];
  return steps;
}

interface Paths {
  readonly commit: string;
  readonly body: string;
}

/** The publish plan, or the argv elements that failed the character test (`plan/unsafe-argument`). */
export function buildPublishPlan(
  input: PublishPlanInput,
): PublishPlan | { readonly unsafe: readonly string[] } {
  const { feature, version } = input;
  const branch = branchOf(feature);
  const paths = messageFilePaths(input.gitDir);
  // The work folder is never staged (D36).
  const files = input.files.filter((file) => !file.startsWith(WORK_PREFIX)).sort();
  const plan: PublishPlan = {
    schemaVersion: 1,
    kind: "publish",
    feature,
    version: version.version,
    branch,
    files,
    messageFiles: {
      // The CLI writes both before it emits the plan (security: never the skill, never via a link).
      commit: {
        path: paths.commit,
        text: `docs: publish ${feature} Contract ${version.version}\n`,
        written: true,
      },
      pullRequest: { path: paths.body, text: prBody(input), written: true },
    },
    steps: publishSteps(branch, `${feature}/${version.version}`, files, paths),
  };
  const derived = [branch, `${feature}/${version.version}`, ...files, paths.commit, paths.body];
  const unsafe = [
    ...new Set([...unsafeArguments(plan), ...derived.filter((v) => !isDerivedArgumentSafe(v))]),
  ].sort();
  return unsafe.length === 0 ? plan : { unsafe };
}

const shellWord = (value: string): string => (SAFE_ARGUMENT.test(value) ? value : `'${value}'`);
const commandText = (argv: readonly string[]): string => argv.map(shellWord).join(" ");

function stepText(step: GitPlanStep): string {
  const skip = step.skipIf === undefined ? "" : ` (skip if: ${commandText(step.skipIf)})`;
  const fallback = step.ifFails === undefined ? "" : ` (if it fails: ${commandText(step.ifFails)})`;
  return `  ${step.id}: ${commandText(step.argv)}${skip}${fallback}\n`;
}

/** The plan as text for a person: message files to write first, then one line per step. */
export function planText(plan: GitPlan): string {
  const writes =
    plan.kind === "publish"
      ? [plan.messageFiles.commit, plan.messageFiles.pullRequest].map(
          (f) => `  written by continuum: ${f.path}\n`,
        )
      : [];
  return [...writes, ...plan.steps.map(stepText)].join("");
}
