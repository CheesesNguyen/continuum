import {
  featureFiles,
  filesWithConflictMarkers,
  hasOriginRemote,
  isMergeInProgress,
} from "../io/merge-state.ts";
import { unmergedPaths } from "../io/git-index.ts";
import { buildMergeAbortPlan, buildMergeFinishPlan, planText } from "../plan/git-plan.ts";
import type { MergeAbortPlan, MergeFinishPlan } from "../schemas/git-plan.ts";
import type { CliContext } from "./context.ts";
import { compareText } from "../io/listing.ts";
import { ensureWorkDir } from "../io/work-dir.ts";
import { EXIT_USAGE } from "./exit-codes.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "./output.ts";

// What `start` and `step … update` check before a sync (W2 review C1, H6). A merge in progress
// refuses with a plan that finishes or aborts it, so the skill never improvises git; a repo
// with no `origin` remote has nothing to sync, so the command writes at once. File reads only.
// The abort plan is always attached, so a merge the feature's files cannot finish never traps
// the BA (W2 recheck N1).

/** Why no sync plan was emitted although `--synced` was not given. */
export const SYNC_SKIPPED_NO_REMOTE = "no-remote" as const;
export const NO_REMOTE_TEXT = "no origin remote: nothing to sync, working locally";

type Output = { readonly context: CliContext; readonly isJson: boolean };

interface MergeData {
  readonly feature: string;
  readonly conflicts: readonly string[];
  /** Present (true) when a conflicted path is outside the feature's `.continuum/` files (N1). */
  readonly outsideFeature?: true;
  readonly plan: MergeFinishPlan | MergeAbortPlan;
  /** Always present, so the BA can always leave the merge (N1). */
  readonly abortPlan: MergeAbortPlan;
}

const OUTSIDE_MESSAGE =
  "a merge is in progress with conflicts outside this feature's files; a DEV must finish it, or run the merge-abort plan";

function mergeMessage(conflicts: readonly string[], isOutside: boolean): string {
  if (isOutside) return OUTSIDE_MESSAGE;
  if (conflicts.length === 0) {
    return "a merge is in progress and this feature's files hold no conflict markers; run the merge-finish plan, then repeat the command";
  }
  const names = conflicts.map((file) => JSON.stringify(file)).join(", ");
  return `a merge is in progress and these files still hold conflict markers: ${names}; resolve them and repeat the command, or run the merge-abort plan`;
}

function reportMerge(output: Output, data: MergeData): number {
  const { context, isJson } = output;
  const isOutside = data.outsideFeature === true;
  const error = {
    rule: "sync/merge-in-progress",
    message: mergeMessage(data.conflicts, isOutside),
  };
  if (isJson) {
    context.writeOut(jsonEnvelope(false, data, [error]));
    return EXIT_USAGE;
  }
  context.writeErr(`continuum: ${escapeControls(error.message)}\n`);
  const conflicts =
    data.conflicts.length === 0
      ? ""
      : `conflicts: ${data.conflicts.map(escapeControls).join(", ")}${isOutside ? " (outside this feature)" : ""}\n`;
  context.writeOut(`${conflicts}${planText(data.plan)}`);
  return EXIT_USAGE;
}

/** What blocks finishing the merge from the feature's files alone (N1, H6). */
async function conflictsOf(root: string, files: readonly string[]) {
  const own = new Set(files);
  const outside = (await unmergedPaths(root)).filter((path) => !own.has(path));
  const marked = await filesWithConflictMarkers(root, files);
  return { outside, marked };
}

/**
 * Exit 3 when a merge is in progress (`sync/merge-in-progress`, H6), else undefined. `data`
 * always carries `abortPlan`. An unmerged path outside the feature's `.continuum/` files (from
 * git's index, else MERGE_MSG) is listed with `outsideFeature: true`, and `plan` is the abort
 * plan: a merge-finish plan would fail on it (N1). Else conflict markers left in the feature's
 * files are listed, with the abort plan; once they are clean, `plan` is a merge-finish plan.
 * A file name outside the argv class gives `plan/unsafe-argument` and no plan.
 */
export async function refuseMerge(
  root: string,
  feature: string,
  output: Output,
): Promise<number | undefined> {
  if (!(await isMergeInProgress(root))) return undefined;
  const files = await featureFiles(root, feature);
  const { outside, marked } = await conflictsOf(root, files);
  const abortPlan = buildMergeAbortPlan(feature);
  if (outside.length > 0) {
    const conflicts = [...outside, ...marked].sort(compareText);
    return reportMerge(output, {
      feature,
      conflicts,
      outsideFeature: true,
      plan: abortPlan,
      abortPlan,
    });
  }
  if (marked.length > 0) {
    return reportMerge(output, { feature, conflicts: marked, plan: abortPlan, abortPlan });
  }
  const plan = buildMergeFinishPlan(feature, files);
  if ("unsafe" in plan) {
    const names = plan.unsafe.map((value) => JSON.stringify(value)).join(", ");
    const message = `a file name cannot go into a git plan: ${names}; rename it, then finish the merge`;
    writeUsageError(output.context, output.isJson, "plan/unsafe-argument", message);
    return EXIT_USAGE;
  }
  return reportMerge(output, { feature, conflicts: [], plan, abortPlan });
}

/**
 * Creates `.continuum/.work/` (D36) before a command hands out a work path or a plan, or exits
 * 3 with `plan/unsafe-path` (nothing written) when the folder is a symlink or not a folder.
 */
export async function refuseUnsafeWorkDir(
  root: string,
  output: Output,
  what: string,
): Promise<number | undefined> {
  const work = await ensureWorkDir(root);
  if (work.kind === "ready") return undefined;
  const message = `${work.message}; nothing was ${what}`;
  writeUsageError(output.context, output.isJson, "plan/unsafe-path", message);
  return EXIT_USAGE;
}

/** Whether a sync is pointless because the repo has no `origin` remote (C1). */
export async function isSyncSkipped(root: string): Promise<boolean> {
  return !(await hasOriginRemote(root));
}
