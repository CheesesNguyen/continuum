import type { Command } from "commander";
import type { MirrorRecord } from "../../handoff/plan.ts";
import { buildHandoffPlan, defectOwner, handoffPlanText } from "../../handoff/plan.ts";
import { outOfScope, parseChangedPaths } from "../../handoff/scope.ts";
import { UnsafePathError } from "../../io/atomic-write.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { writeReviewState } from "../../io/review-write.ts";
import { JiraIssueKey } from "../../schemas/review-state.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope } from "../output.ts";
import { decideReady } from "./ready.ts";
import type { Output } from "./review/input.ts";
import { readInput, refuseFindings, refuseUsage } from "./review/input.ts";

// `continuum handoff plan <feature> [version] --evidence <dir> --trusted-config <file>` and
// `continuum jira record <feature> --issue <key>` (P4-14, HND-01, HND-02, SC5).
//
// `handoff plan` is the Contract Ready decision of `ready`, on the base branch's config, and then
// a plan: merge the `.continuum/` pull request, move the Jira story by transition name, and
// mirror open Escalations and Defects as Jira issues assigned by Role (the thin slice: live
// mirroring is Phases 5 and 6). Not Ready, or a changed file outside `.continuum/`: exit 1 and no
// plan. The CLI never calls GitHub or Jira. `jira record` stores the story key in
// `state/review.yaml`; the same key again changes nothing.

export interface HandoffPlanOptions {
  readonly evidence: string;
  readonly trustedConfig: string;
  readonly changedFiles?: string;
  readonly pr?: string;
  readonly json?: boolean;
}

export interface JiraRecordOptions {
  readonly issue: string;
  readonly json?: boolean;
}

const NO_PLAN = "no plan: fix the problems above first";
const q = (value: string): string => JSON.stringify(value);

function refuseGate(output: Output, rule: string, message: string, data: unknown): number {
  const text = `${rule}: ${escapeControls(message)}\nno plan\n`;
  output.context.writeOut(output.isJson ? jsonEnvelope(false, data, [{ rule, message }]) : text);
  return EXIT_GATE_FAILED;
}

/** The changed paths from `--changed-files` (one per line), undefined when none were given. */
async function changedPaths(
  input: string | undefined,
  output: Output,
): Promise<string[] | undefined | number> {
  if (input === undefined) return undefined;
  const read = await readInput(input, output.context);
  if (read.kind === "failed") return refuseFindings(output, [read.finding], NO_PLAN);
  return parseChangedPaths(read.text);
}

const byId = (a: MirrorRecord, b: MirrorRecord): number => a.id.localeCompare(b.id);

/** The open Escalations and Defects of a feature, each with the Role that owns it. */
function openRecords(feature: LoadedFeature): {
  escalations: MirrorRecord[];
  defects: MirrorRecord[];
} {
  const escalations = feature.escalations
    .filter((e) => e.value.status === "open")
    .map((e) => ({ id: e.value.id, file: e.file, ownerRole: e.value.ownerRole }));
  const defects = feature.defects
    .filter((d) => d.value.status === "open")
    .map((d) => ({
      id: d.value.id,
      file: d.file,
      ownerRole: defectOwner(d.value.classification),
    }));
  return { escalations: escalations.sort(byId), defects: defects.sort(byId) };
}

export async function runHandoffPlan(
  featureId: string,
  versionName: string | undefined,
  options: HandoffPlanOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const paths = await changedPaths(options.changedFiles, output);
  if (typeof paths === "number") return paths;
  const outside = paths === undefined ? [] : outOfScope(paths);
  if (outside.length > 0) {
    const names = outside.map((path) => q(path)).join(", ");
    const message = `the pull request changes files outside .continuum/: ${names}; only a .continuum/ pull request is handed off`;
    return refuseGate(output, "handoff/out-of-scope", message, { feature: featureId, outside });
  }
  const decision = await decideReady(featureId, versionName, options, output);
  if (typeof decision === "number") return decision;
  const { decided, checked, feature, config } = decision;
  if (!decided.data.ready) {
    const why = [...decided.errors.map((e) => `${e.rule}: ${e.message}`), ...decided.data.reasons];
    const message = `${feature.id} ${checked.version} is not Contract Ready${why.length === 0 ? "" : `: ${why.join("; ")}`}`;
    return refuseGate(output, "handoff/not-ready", message, decided.data);
  }
  const plan = buildHandoffPlan({
    feature: feature.id,
    version: checked.version,
    pullRequest: options.pr,
    readyTransition: config.jira?.readyTransition,
    jiraIssue: feature.reviewState?.value.jiraIssue,
    ...openRecords(feature),
  });
  if ("unsafe" in plan) {
    const message = `${plan.unsafe.map((v) => q(v)).join(", ")} fails the plan's character test`;
    return refuseUsage(output, "plan/unsafe-argument", escapeControls(message));
  }
  const hasTransition = plan.steps.some((s) => s.op === "jira.transition");
  const note = hasTransition
    ? ""
    : "no Jira transition: set jira.readyTransition in config.yaml and run jira record\n";
  context.writeOut(
    output.isJson
      ? jsonEnvelope(true, plan, [])
      : `${feature.id} ${checked.version}: handoff plan\n${handoffPlanText(plan)}${note}`,
  );
  return EXIT_OK;
}

export async function runJiraRecord(
  featureId: string,
  options: JiraRecordOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const loaded = await loadFeature(featureId, output.isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, output.isJson, context, "nothing recorded");
  if (refused !== undefined) return refused;
  const key = JiraIssueKey.safeParse(options.issue);
  if (!key.success) {
    const message = `${q(options.issue)} is not a Jira issue key such as PAY-101`;
    return refuseUsage(output, "usage/invalid-arguments", escapeControls(message));
  }
  const state = feature.reviewState?.value;
  if (state === undefined) {
    const message = `feature ${q(feature.id)} has no state/review.yaml: publish it for review and run review record first`;
    return refuseUsage(output, "usage/no-review-state", message);
  }
  const file = `${feature.dir}/state/review.yaml`;
  const base = { feature: feature.id, issue: key.data, file };
  if (state.jiraIssue === key.data) {
    const text = `already recorded: ${key.data} for ${feature.id}\n`;
    context.writeOut(output.isJson ? jsonEnvelope(true, { ...base, recorded: false }, []) : text);
    return EXIT_OK;
  }
  if (state.jiraIssue !== undefined) {
    const message = `feature ${q(feature.id)} already mirrors to ${state.jiraIssue}; edit state/review.yaml by hand to change the story`;
    return refuseUsage(output, "handoff/jira-issue-changed", message);
  }
  try {
    await writeReviewState(repo.root, { ...state, jiraIssue: key.data });
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    const message = `${escapeControls(error.message)}; jira record never writes there`;
    return refuseUsage(output, "usage/unsafe-path", message);
  }
  const text = `recorded ${key.data} for ${feature.id}: ${file}\n`;
  context.writeOut(output.isJson ? jsonEnvelope(true, { ...base, recorded: true }, []) : text);
  return EXIT_OK;
}

type SetExitCode = (code: number) => void;
const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const PLAN_HELP_AFTER = `
--changed-files takes git diff --no-renames --name-only <base>...<head>, or the
--name-status output (both paths of a rename or copy are checked).
Decides Contract Ready as ready does, on the base branch's config, then prints
the handoff plan: merge the pull request (gh pr merge --auto --merge), move the
Jira story by transition name, and mirror open Escalations and Defects as Jira
issues assigned by Role. The CLI calls neither GitHub nor Jira. Exits 0 with a
plan; 1 when not Ready (handoff/not-ready) or a changed file lies outside
.continuum/ (handoff/out-of-scope), with no plan; 2 when a file is invalid; 3
on a usage error.`;

const JIRA_HELP_AFTER = `
Stores the Jira story key in state/review.yaml. The same key again changes
nothing; another key than the recorded one is refused (exit 3).`;

/** Registers `continuum handoff plan` and `continuum jira record`. */
export function registerHandoffCommands(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("handoff")
    .description("Plan the handoff of a Contract Ready version")
    .command("plan")
    .description("Print the merge and Jira plan for a Contract Ready version; read-only")
    .argument("<feature>", "the feature to hand off")
    .argument("[version]", "a published version such as v2 (default: the latest)")
    .requiredOption("--evidence <dir>", "the folder holding the fetched REST responses")
    .requiredOption(
      "--trusted-config <file>",
      "the base branch's config.yaml (git show <base>:.continuum/config.yaml)",
    )
    .option(
      "--changed-files <file>",
      "the changed paths: git diff --no-renames --name-only, or --name-status; - for stdin",
    )
    .option("--pr <number>", "the pull request to merge (default: the current branch's)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", PLAN_HELP_AFTER)
    .action(async (feature: string, version: string | undefined, options: HandoffPlanOptions) => {
      setExitCode(await runHandoffPlan(feature, version, options, context));
    });
  program
    .command("jira")
    .description("Record the Jira story a feature mirrors to")
    .command("record")
    .description("Store the Jira story key in state/review.yaml")
    .argument("<feature>", "the feature the story belongs to")
    .requiredOption("--issue <key>", "the Jira issue key, such as PAY-101")
    .option("--json", JSON_OPTION)
    .addHelpText("after", JIRA_HELP_AFTER)
    .action(async (feature: string, options: JiraRecordOptions) => {
      setExitCode(await runJiraRecord(feature, options, context));
    });
}
