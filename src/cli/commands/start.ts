import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createFileExclusive, UnsafePathError } from "../../io/atomic-write.ts";
import { configPath, contractPath, repoRelative, stateDir } from "../../io/layout.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { loadRepo } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { baStateFile, newBaState, serialiseState } from "../../io/state.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import { buildSyncPlan, planText } from "../../plan/git-plan.ts";
import type { Language } from "../../schemas/common.ts";
import { FeatureId, SUPPORTED_SCHEMA_VERSION } from "../../schemas/common.ts";
import type { SyncPlan } from "../../schemas/git-plan.ts";
import { START_STEP } from "../../workflow/ba-steps.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { refuseInvalid } from "../load-feature.ts";
import {
  isSyncSkipped,
  NO_REMOTE_TEXT,
  refuseMerge,
  refuseUnsafeWorkDir,
  SYNC_SKIPPED_NO_REMOTE,
} from "../sync-guard.ts";
import { escapeControls, jsonEnvelope, repoProblem, writeUsageError } from "../output.ts";

// `continuum start <feature> [--language vi|en] [--synced] [--json]` (F1, F6, D1, D25): the BA
// Workflow's entry. With a BA state present it reports the Step and changes nothing. Without
// one, it first returns the sync plan and writes nothing; repeated with `--synced`, it creates
// `config.yaml` and the Contract skeleton when missing (never overwriting, as `init` does) and
// `state/ba.yaml` at elicit. With no `origin` remote there is nothing to sync, so it writes at
// once and says so (`syncSkipped`, C1). While a merge is in progress it refuses with a plan
// that finishes or aborts the merge (`sync/merge-in-progress`, H6).

export interface StartOptions {
  readonly language?: Language;
  readonly synced?: boolean;
  readonly json?: boolean;
}

const DEFAULT_LANGUAGE: Language = "vi";
const STATE_FILE = "ba.yaml";
const NOT_STARTED = "nothing started: fix the problems above first";
/** The line before a sync plan in text output (`start`, `step … update`). */
export const SYNC_FIRST = "sync first: run this plan, then repeat the command with --synced";

interface PlannedFile {
  readonly path: string;
  readonly text: string;
}

type Output = { readonly context: CliContext; readonly isJson: boolean };

interface StartData {
  readonly feature: string;
  readonly currentStep: string | null;
  readonly written: readonly string[];
  readonly sync?: SyncPlan;
  readonly syncSkipped?: typeof SYNC_SKIPPED_NO_REMOTE;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

function contractSkeleton(id: string): string {
  return stringifyYaml({
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    feature: { id, title: id },
    requirements: [],
    messages: [],
    supportingMaterial: [],
    openQuestions: [],
  });
}

/** The files `--synced` creates, in write order; an existing config.yaml or Contract is kept. */
async function plannedFiles(root: string, feature: string, language: Language) {
  const config = {
    path: configPath(root),
    text: stringifyYaml({ schemaVersion: SUPPORTED_SCHEMA_VERSION, language }),
  };
  const contract = { path: contractPath(root, feature), text: contractSkeleton(feature) };
  const state = {
    path: join(stateDir(root, feature), STATE_FILE),
    text: serialiseState(newBaState(feature, START_STEP)),
  };
  const kept = await Promise.all([config, contract].map((file) => exists(file.path)));
  return [...[config, contract].filter((_, i) => kept[i] !== true), state];
}

function refuseUnsafe(root: string, path: string, output: Output): number {
  const message = `${repoRelative(root, path)} is a symlink; start never writes there`;
  writeUsageError(output.context, output.isJson, "usage/unsafe-path", message);
  return EXIT_USAGE;
}

/**
 * Creates each file exclusively, never through a symlink (`createFileExclusive`); a file
 * created meanwhile is kept as it is and not listed. The loader already refused symlinked
 * folders under `.continuum/` (`file/ignored`), so an unsafe path here means a race.
 */
async function writeFiles(
  root: string,
  files: readonly PlannedFile[],
  output: Output,
): Promise<string[] | number> {
  const written: string[] = [];
  for (const file of files) {
    try {
      if (await createFileExclusive(root, file.path, file.text)) {
        written.push(repoRelative(root, file.path));
      }
    } catch (error) {
      if (!(error instanceof UnsafePathError)) throw error;
      return refuseUnsafe(root, error.path, output);
    }
  }
  return written;
}

function report(output: Output, data: StartData): void {
  const { context, isJson } = output;
  if (isJson) {
    context.writeOut(jsonEnvelope(true, data, []));
    return;
  }
  if (data.sync !== undefined) {
    context.writeOut(`${SYNC_FIRST}\n${planText(data.sync)}`);
    return;
  }
  const skipped = data.syncSkipped === undefined ? "" : `${NO_REMOTE_TEXT}\n`;
  const created = data.written.map((file) => `created ${file}\n`).join("");
  context.writeOut(`${skipped}${created}BA Step: ${escapeControls(data.currentStep ?? "")}\n`);
}

function invalidId(feature: string, output: Output): number | undefined {
  const parsed = FeatureId.safeParse(feature);
  if (parsed.success) return undefined;
  const reason = parsed.error.issues[0]?.message ?? "invalid";
  const message = `invalid feature ID ${JSON.stringify(feature)}: ${reason}`;
  writeUsageError(output.context, output.isJson, "usage/invalid-arguments", message);
  return EXIT_USAGE;
}

interface Located {
  readonly root: string;
  readonly feature: LoadedFeature | undefined;
}

/** The repo root (as `init` finds it) and the loaded feature, if any; or an exit code. */
async function locate(feature: string, output: Output): Promise<Located | number> {
  const { context, isJson } = output;
  const search = await findRepoRoot(context.cwd);
  if (search.kind === "not-a-directory") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  const root = search.kind === "found" ? search.root : (search.gitRoot ?? context.cwd);
  // Before the files load: conflict markers make them invalid (H6).
  const merging = await refuseMerge(root, feature, output);
  if (merging !== undefined) return merging;
  if (search.kind === "none") return { root, feature: undefined };
  const { readText } = context;
  const loadOptions = readText === undefined ? { feature } : { feature, readText };
  const repo = await loadRepo(search.root, loadOptions);
  const refused = refuseInvalid(repo, isJson, context, NOT_STARTED);
  if (refused !== undefined) return refused;
  return { root: search.root, feature: repo.features[0] };
}

async function create(
  root: string,
  feature: string,
  options: StartOptions & { readonly syncSkipped: boolean },
  output: Output,
) {
  const unsafe = await refuseUnsafeWorkDir(root, output, "started");
  if (unsafe !== undefined) return unsafe;
  const files = await plannedFiles(root, feature, options.language ?? DEFAULT_LANGUAGE);
  const written = await writeFiles(root, files, output);
  if (typeof written === "number") return written;
  const skipped = options.syncSkipped ? { syncSkipped: SYNC_SKIPPED_NO_REMOTE } : {};
  report(output, { feature, currentStep: START_STEP, written, ...skipped });
  return EXIT_OK;
}

export async function runStart(
  feature: string,
  options: StartOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const invalid = invalidId(feature, output);
  if (invalid !== undefined) return invalid;
  const located = await locate(feature, output);
  if (typeof located === "number") return located;
  const state = located.feature?.states.find((source) => source.file === baStateFile(feature));
  if (state !== undefined) {
    report(output, { feature, currentStep: state.value.currentStep, written: [] });
    return EXIT_OK;
  }
  const syncSkipped = options.synced !== true && (await isSyncSkipped(located.root));
  if (options.synced !== true && !syncSkipped) {
    report(output, { feature, currentStep: null, written: [], sync: buildSyncPlan(feature) });
    return EXIT_OK;
  }
  return create(located.root, feature, { ...options, syncSkipped }, output);
}
