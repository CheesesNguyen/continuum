import type { EscalationId, Role } from "../schemas/common.ts";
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
import type { HandoffStep } from "../schemas/handoff-plan.ts";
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
const DEV_BRANCH_PREFIX = "dev/";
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
export function unsafeArguments(plan: { readonly steps: readonly GitPlanStep[] }): string[] {
  const elements = plan.steps.flatMap((step) => [
    ...step.argv,
    ...(step.skipIf ?? []),
    ...(step.ifFails ?? []),
  ]);
  return [...new Set(elements.filter((element) => !isSafeArgument(element)))].sort();
}

const branchOf = (feature: string): string => `${BRANCH_PREFIX}${feature}`;
const devBranchOf = (feature: string): string => `${DEV_BRANCH_PREFIX}${feature}`;

/** Fetch, switch or create `branch` from the default branch, then merge the default branch. */
function syncSteps(branch: string): GitPlanStep[] {
  return [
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
  ];
}

/** BA-02's pull: fetch, switch or create the BA branch, then merge the default branch. */
export function buildSyncPlan(feature: string): SyncPlan {
  const branch = branchOf(feature);
  return { schemaVersion: 1, kind: "sync", feature, branch, steps: syncSteps(branch) };
}

/** The DEV's pull (`dev start`, `dev resume`): the same steps on `dev/<feature>`. */
export interface DevSyncPlan {
  readonly schemaVersion: 1;
  readonly kind: "dev-sync";
  readonly feature: string;
  readonly branch: string;
  readonly steps: readonly GitPlanStep[];
}

export function buildDevSyncPlan(feature: string): DevSyncPlan {
  const branch = devBranchOf(feature);
  return { schemaVersion: 1, kind: "dev-sync", feature, branch, steps: syncSteps(branch) };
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

const FEATURE_FILE = (feature: string): RegExp =>
  new RegExp(`^\\.continuum/features/${feature.replace(/[^A-Za-z0-9-]/g, "")}/[A-Za-z0-9._/-]+$`);

/** Only files inside this feature's folder, never the work folder, never a `..` segment. */
function isFeatureFile(feature: string, file: string): boolean {
  return (
    FEATURE_FILE(feature).test(file) &&
    !file.startsWith(WORK_PREFIX) &&
    !file.split("/").includes("..") &&
    isDerivedArgumentSafe(file)
  );
}

/** An Escalation the DEV just raised: its file and the Role it is routed to. */
export interface RaisedEscalation {
  readonly id: EscalationId;
  readonly ownerRole: Role;
  /** Repo-relative path of `escalations/ESC-….yaml`. */
  readonly file: string;
}

export interface DevEscalationPlanInput {
  readonly feature: string;
  readonly escalations: readonly RaisedEscalation[];
  /** The feature's `.continuum/` files to commit: the Escalations and `state/dev.yaml`. */
  readonly files: readonly string[];
  /** The git dir, relative to the repo root with `/` separators. */
  readonly gitDir: string;
}

type JiraUpsert = Extract<HandoffStep, { op: "jira.issue.upsert" }>;

/**
 * Commit the Escalation and the state on `dev/<feature>`, push, then mirror each Escalation to
 * Jira (`ifFails: continue`: Jira only mirrors, it never blocks the DEV).
 */
export interface DevEscalationPlan {
  readonly schemaVersion: 1;
  readonly kind: "dev-escalation";
  readonly feature: string;
  readonly branch: string;
  readonly files: readonly string[];
  readonly messageFiles: { readonly commit: MessageFileText };
  readonly steps: readonly GitPlanStep[];
  /** Carried out by the DEV's own Atlassian MCP after the push; abstract ops, no free text. */
  readonly ops: readonly JiraUpsert[];
}

interface MessageFileText {
  readonly path: string;
  readonly text: string;
  readonly written: true;
}

function escalationOp(e: RaisedEscalation): JiraUpsert {
  return {
    id: `escalation-${e.id.toLowerCase()}`,
    op: "jira.issue.upsert",
    args: { recordKind: "escalation", recordId: e.id, file: e.file, ownerRole: e.ownerRole },
    ifFails: "continue",
  };
}

function unsafeOf(derived: readonly string[], plan: { steps: readonly GitPlanStep[] }): string[] {
  return [
    ...new Set([...unsafeArguments(plan), ...derived.filter((v) => !isDerivedArgumentSafe(v))]),
  ].sort();
}

/** The DEV escalation plan, or the values that failed the character or path test. */
export function buildDevEscalationPlan(
  input: DevEscalationPlanInput,
): DevEscalationPlan | { readonly unsafe: readonly string[] } {
  const { feature } = input;
  const branch = devBranchOf(feature);
  const files = [...new Set(input.files)].sort();
  const outside = files.filter((file) => !isFeatureFile(feature, file));
  const raised = [...input.escalations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const outsideRecords = raised.map((e) => e.file).filter((file) => !isFeatureFile(feature, file));
  const path = messageFilePaths(input.gitDir).commit;
  const ids = raised.map((e) => e.id).join(", ");
  const steps: GitPlanStep[] = [
    { id: "branch", argv: ["git", "switch", branch], ifFails: ["git", "switch", "-c", branch] },
    { id: "stage", argv: ["git", "add", "--", ...files] },
    {
      id: "commit",
      skipIf: ["git", "diff", "--cached", "--quiet"],
      argv: ["git", "commit", "-F", path],
    },
    { id: "push", argv: [...WITH_GH_CREDENTIALS, "push", REMOTE, branch] },
  ];
  const unsafe = [
    ...new Set([
      ...outside,
      ...outsideRecords,
      ...unsafeOf([branch, path, ...raised.map((e) => e.id)], { steps }),
    ]),
  ].sort();
  if (unsafe.length > 0) return { unsafe };
  return {
    schemaVersion: 1,
    kind: "dev-escalation",
    feature,
    branch,
    files,
    messageFiles: {
      commit: {
        path,
        text: `docs: escalate ${feature} (${ids})\n`,
        written: true,
      },
    },
    steps,
    ops: raised.map((e) => escalationOp(e)),
  };
}

export interface EscalationAnswerPlanInput {
  readonly feature: string;
  /** The Escalations the new Decision answers. */
  readonly answers: readonly EscalationId[];
  /** The feature's `.continuum/` files to commit: the Decision. */
  readonly files: readonly string[];
  readonly gitDir: string;
}

/** The BA's answer, as a pull request from `ba/<feature>` like a publish (no new version needed). */
export interface EscalationAnswerPlan {
  readonly schemaVersion: 1;
  readonly kind: "escalation-answer";
  readonly feature: string;
  readonly branch: string;
  readonly answers: readonly EscalationId[];
  readonly files: readonly string[];
  readonly messageFiles: {
    readonly commit: MessageFileText;
    readonly pullRequest: MessageFileText;
  };
  readonly steps: readonly GitPlanStep[];
}

function answerBody(feature: string, answers: readonly EscalationId[]): string {
  return [
    `Answers ${answers.length === 1 ? "an Escalation" : "Escalations"} raised on \`dev/${feature}\`.`,
    "",
    ...answers.map((id) => `- ${id}`),
    "",
    "This pull request holds a Decision only. The DEV resumes with `continuum dev resume` once it is merged.",
    "",
  ].join("\n");
}

/** The BA escalation-answer plan, or the values that failed the character or path test. */
export function buildEscalationAnswerPlan(
  input: EscalationAnswerPlanInput,
): EscalationAnswerPlan | { readonly unsafe: readonly string[] } {
  const { feature } = input;
  const branch = branchOf(feature);
  const paths = messageFilePaths(input.gitDir);
  const files = [...new Set(input.files)].sort();
  const answers = [...new Set(input.answers)].sort();
  const title = `${feature}/escalation-answer`;
  const steps = publishSteps(branch, title, files, paths);
  const unsafe = [
    ...new Set([
      ...files.filter((file) => !isFeatureFile(feature, file)),
      ...unsafeOf([branch, title, paths.commit, paths.body, ...answers], { steps }),
    ]),
  ].sort();
  if (unsafe.length > 0) return { unsafe };
  return {
    schemaVersion: 1,
    kind: "escalation-answer",
    feature,
    branch,
    answers,
    files,
    messageFiles: {
      commit: {
        path: paths.commit,
        text: `docs: answer ${answers.join(", ")} on ${feature}\n`,
        written: true,
      },
      pullRequest: { path: paths.body, text: answerBody(feature, answers), written: true },
    },
    steps,
  };
}

const TESTER_BRANCH_PREFIX = "tester/";
const testerBranchOf = (feature: string): string => `${TESTER_BRANCH_PREFIX}${feature}`;

/** The Tester's pull: the same steps on `tester/<feature>` (`tester start`). */
export interface TesterSyncPlan {
  readonly schemaVersion: 1;
  readonly kind: "tester-sync";
  readonly feature: string;
  readonly branch: string;
  readonly steps: readonly GitPlanStep[];
}

export function buildTesterSyncPlan(feature: string): TesterSyncPlan {
  const branch = testerBranchOf(feature);
  return { schemaVersion: 1, kind: "tester-sync", feature, branch, steps: syncSteps(branch) };
}

/** A Defect or Escalation the Tester just wrote, mirrored to Jira. */
export interface TesterRecord {
  readonly kind: "defect" | "escalation";
  /** A `DEF-…` or `ESC-…` ID. */
  readonly id: string;
  readonly ownerRole: Role;
  /** Repo-relative path of the record's file. */
  readonly file: string;
}

export interface TesterPrPlanInput {
  readonly feature: string;
  /** `dev.testerTests.dir`, repo-relative. */
  readonly testerDir: string;
  /** Repo-relative paths to stage: Tester-owned feature files and files in the Tester folder. */
  readonly files: readonly string[];
  readonly records: readonly TesterRecord[];
  /** The git dir, relative to the repo root with `/` separators. */
  readonly gitDir: string;
}

/**
 * Commit the Tester's files on `tester/<feature>`, push, open the PR, then mirror each new Defect
 * and Escalation to Jira (`ifFails: continue`).
 */
export interface TesterPrPlan {
  readonly schemaVersion: 1;
  readonly kind: "tester-pr";
  readonly feature: string;
  readonly branch: string;
  readonly files: readonly string[];
  readonly messageFiles: {
    readonly commit: MessageFileText;
    readonly pullRequest: MessageFileText;
  };
  readonly steps: readonly GitPlanStep[];
  readonly ops: readonly JiraUpsert[];
}

/** The feature's Tester-owned files plus its Tester-raised Escalations (no `..`, flat names). */
function testerFeatureFile(feature: string, file: string): boolean {
  const safe = feature.replace(/[^A-Za-z0-9-]/g, "");
  const owned = new RegExp(
    `^\\.continuum/features/${safe}/(?:test-spec\\.yaml|state/tester\\.yaml|(?:test-runs|defects|escalations)/[A-Za-z0-9._-]+)$`,
  );
  return owned.test(file) && !file.split("/").includes("..") && isDerivedArgumentSafe(file);
}

/** A repo-relative folder with safe characters and no `.`, `..` or empty segment; no trailing `/`. */
function normalizedTesterDir(dir: string): string | undefined {
  const trimmed = dir.replace(/\/+$/, "");
  if (trimmed === "" || trimmed.startsWith("/") || !isDerivedArgumentSafe(trimmed))
    return undefined;
  const segments = trimmed.split("/");
  return segments.some((s) => s === "" || s === "." || s === "..") ? undefined : trimmed;
}

function testerFolderFile(dir: string | undefined, file: string): boolean {
  if (dir === undefined) return false;
  const rest = file.startsWith(`${dir}/`) ? file.slice(dir.length + 1) : undefined;
  if (rest === undefined || rest === "") return false;
  return (
    !file.split("/").some((s) => s === "" || s === "." || s === "..") && isDerivedArgumentSafe(file)
  );
}

function testerPrBody(feature: string, records: readonly TesterRecord[]): string {
  return [
    `Tester work on \`${feature}\`: Test Spec, Tester tests and results.`,
    "",
    ...(records.length === 0 ? [] : [...records.map((r) => `- ${r.id}`), ""]),
    "This pull request holds Tester-owned paths only. The merger runs `continuum verify` on it.",
    "",
  ].join("\n");
}

/** The Tester PR plan, or the values that failed the character or path test. */
export function buildTesterPrPlan(
  input: TesterPrPlanInput,
): TesterPrPlan | { readonly unsafe: readonly string[] } {
  const { feature } = input;
  const branch = testerBranchOf(feature);
  const paths = messageFilePaths(input.gitDir);
  const dir = normalizedTesterDir(input.testerDir);
  const files = [...new Set(input.files)].sort();
  const records = [...input.records].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const title = `${feature}/tester`;
  const steps = publishSteps(branch, title, files, paths);
  const outside = files.filter(
    (file) => !testerFeatureFile(feature, file) && !testerFolderFile(dir, file),
  );
  const outsideRecords = records.map((r) => r.file).filter((f) => !testerFeatureFile(feature, f));
  const unsafe = [
    ...new Set([
      ...(dir === undefined ? [input.testerDir] : []),
      ...outside,
      ...outsideRecords,
      ...unsafeOf([branch, title, paths.commit, paths.body, ...records.map((r) => r.id)], {
        steps,
      }),
    ]),
  ].sort();
  if (unsafe.length > 0) return { unsafe };
  return {
    schemaVersion: 1,
    kind: "tester-pr",
    feature,
    branch,
    files,
    messageFiles: {
      commit: {
        path: paths.commit,
        text: `test: record Tester work on ${feature}\n`,
        written: true,
      },
      pullRequest: { path: paths.body, text: testerPrBody(feature, records), written: true },
    },
    steps,
    ops: records
      .map((r): JiraUpsert => ({
        id: `${r.kind}-${r.id.toLowerCase()}`,
        op: "jira.issue.upsert",
        args: { recordKind: r.kind, recordId: r.id, file: r.file, ownerRole: r.ownerRole },
        ifFails: "continue",
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  };
}

const shellWord = (value: string): string => (SAFE_ARGUMENT.test(value) ? value : `'${value}'`);
const commandText = (argv: readonly string[]): string => argv.map(shellWord).join(" ");

function stepText(step: GitPlanStep): string {
  const skip = step.skipIf === undefined ? "" : ` (skip if: ${commandText(step.skipIf)})`;
  const fallback = step.ifFails === undefined ? "" : ` (if it fails: ${commandText(step.ifFails)})`;
  return `  ${step.id}: ${commandText(step.argv)}${skip}${fallback}\n`;
}

type AnyPlan =
  GitPlan | DevSyncPlan | DevEscalationPlan | EscalationAnswerPlan | TesterSyncPlan | TesterPrPlan;

function opText(op: JiraUpsert): string {
  return `  jira: ${op.op} ${op.args.recordId} (owner ${op.args.ownerRole}, file ${op.args.file})\n`;
}

/** The plan as text for a person: message files to write first, then one line per step. */
export function planText(plan: AnyPlan): string {
  const messages = "messageFiles" in plan ? Object.values(plan.messageFiles) : [];
  const writes = messages.map((f) => `  written by continuum: ${f.path}\n`);
  const ops = "ops" in plan ? plan.ops.map(opText) : [];
  return [...writes, ...plan.steps.map(stepText), ...ops].join("");
}
