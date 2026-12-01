import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { CommentLedger } from "../schemas/comment-ledger.ts";
import { Config } from "../schemas/config.ts";
import { Contract } from "../schemas/contract.ts";
import { ContractVersion } from "../schemas/contract-version.ts";
import { Decision } from "../schemas/decision.ts";
import { Defect } from "../schemas/defect.ts";
import { DevPlan } from "../schemas/dev-plan.ts";
import { Escalation } from "../schemas/escalation.ts";
import { ReviewState } from "../schemas/review-state.ts";
import { SignoffRecord } from "../schemas/signoff.ts";
import { TestRun } from "../schemas/test-run.ts";
import { TestSpec } from "../schemas/test-spec.ts";
import { WorkflowState } from "../schemas/workflow-state.ts";
import {
  commentLedgerPath,
  configPath,
  contractPath,
  decisionsDir,
  defectsDir,
  devPlanPath,
  escalationsDir,
  featureDir,
  featuresDir,
  repoRelative,
  REVIEW_STATE_FILE,
  reviewStatePath,
  signoffsDir,
  stateDir,
  testRunsDir,
  testSpecPath,
  versionsDir,
} from "./layout.ts";
import type { Listing, RepoError } from "./listing.ts";
import {
  classify,
  compareText,
  fileError,
  listDir,
  mapLimited,
  SYMLINK_MESSAGE,
  unreadable,
  yamlFilesOf,
} from "./listing.ts";
import type { LocateTarget, SourcePosition, ValuePath } from "./locate.ts";
import { locatePath } from "./locate.ts";
import { findSymlinkBelow } from "./atomic-write.ts";
import { loadYaml } from "./yaml.ts";

// Reads `.continuum/` into parsed values plus every problem found. A problem in a user file is
// returned, never thrown; an unexpected I/O failure (EMFILE, EIO, …) is thrown, because it says
// nothing about the files. Symlinks are never followed. Each loaded file carries a `locate`
// lookup so pure checks (gate/) can point at the offending node without importing io/.

export type Locate = (path: ValuePath, target?: LocateTarget) => SourcePosition;

export interface LoadedFile<T> {
  /** Repo-relative path with `/` separators. */
  readonly file: string;
  readonly value: T;
  readonly locate: Locate;
}

type FeaturePath = (root: string, id: string) => string;

/**
 * Folders of one-item-per-file YAML. Adding one is one entry: its key becomes a typed list.
 * `skip` names a file in the folder that is loaded as a single file instead.
 */
const FEATURE_FOLDERS = {
  decisions: { dir: decisionsDir, schema: Decision },
  escalations: { dir: escalationsDir, schema: Escalation },
  defects: { dir: defectsDir, schema: Defect },
  signoffs: { dir: signoffsDir, schema: SignoffRecord },
  states: { dir: stateDir, schema: WorkflowState, skip: REVIEW_STATE_FILE },
  /** Published Contract Versions; that each file is named after its `version` is a `check` rule. */
  versions: { dir: versionsDir, schema: ContractVersion },
  /** TestRuns, written only by `tester results` (Phase 6). */
  testRuns: { dir: testRunsDir, schema: TestRun },
} as const satisfies Record<string, { dir: FeaturePath; schema: z.ZodType; skip?: string }>;

/** Optional single files. Adding one is one entry: its key becomes an optional typed file. */
const FEATURE_FILES = {
  testSpec: { path: testSpecPath, schema: TestSpec },
  /** `state/review.yaml`, written only by the CLI (Phase 4). */
  reviewState: { path: reviewStatePath, schema: ReviewState },
  /** `review/comments.yaml`, the comment ledger, written only by the CLI (Phase 4). */
  commentLedger: { path: commentLedgerPath, schema: CommentLedger },
  /** `dev/plan.yaml`, the DEV plan, written only by the CLI (Phase 5). */
  devPlan: { path: devPlanPath, schema: DevPlan },
} as const satisfies Record<string, { path: FeaturePath; schema: z.ZodType }>;

/** The listing of a folder without the file it hands over to a single-file loader. */
function withoutSkipped(listing: Listing, dir: string, root: string, skip: string | undefined) {
  if (skip === undefined) return listing;
  const skipped = repoRelative(root, join(dir, skip));
  return {
    files: listing.files.filter((name) => name !== skip),
    dirs: listing.dirs,
    errors: listing.errors.filter((error) => error.file !== skipped),
  };
}

type FolderKind = keyof typeof FEATURE_FOLDERS;
type FileKind = keyof typeof FEATURE_FILES;
type FolderFiles = {
  readonly [K in FolderKind]: readonly LoadedFile<z.infer<(typeof FEATURE_FOLDERS)[K]["schema"]>>[];
};
type SingleFiles = {
  readonly [K in FileKind]: LoadedFile<z.infer<(typeof FEATURE_FILES)[K]["schema"]>> | undefined;
};

export interface LoadedFeature extends FolderFiles, SingleFiles {
  /** The folder name under `.continuum/features/`. */
  readonly id: string;
  /** The folder, repo-relative. */
  readonly dir: string;
  readonly contract: LoadedFile<Contract> | undefined;
  /** Problems in this feature's files, sorted by file. */
  readonly errors: readonly RepoError[];
  /** Sources (`contract`, a folder key, a file key) with at least one file that did not load. */
  readonly failed: ReadonlySet<string>;
}

export interface LoadedRepo {
  readonly root: string;
  readonly config: LoadedFile<Config> | undefined;
  /** Problems outside any feature (config.yaml, the features folder itself). */
  readonly errors: readonly RepoError[];
  /** Sorted by folder name. */
  readonly features: readonly LoadedFeature[];
}

export type ReadText = (path: string) => Promise<string>;

export interface LoadRepoOptions {
  /** Load only this feature; `features` is empty when no such folder exists. */
  readonly feature?: string;
  /** Reads a file as UTF-8; injectable for tests. */
  readonly readText?: ReadText;
}

/** Files read at the same time at most, so a large repo never runs out of file handles. */
export const MAX_READS_IN_FLIGHT = 32;
const defaultReadText: ReadText = (path) => readFile(path, "utf8");

/** Parses positions lazily: only files that get a finding pay for the second parse. */
function locatorFor(text: string): Locate {
  let cached: { doc: ReturnType<typeof parseDocument>; lineCounter: LineCounter } | undefined;
  return (path, target) => {
    if (cached === undefined) {
      const lineCounter = new LineCounter();
      const doc = parseDocument(text, { lineCounter, version: "1.2", merge: false });
      cached = { doc, lineCounter };
    }
    return locatePath(cached.doc, cached.lineCounter, path, target);
  };
}

type FileResult<T> =
  | { readonly status: "loaded"; readonly file: LoadedFile<T> }
  | { readonly status: "failed"; readonly errors: readonly RepoError[] }
  | { readonly status: "absent" };

type TextResult = { readonly text: string } | FileResult<never>;

async function readUserFile(root: string, path: string, readText: ReadText): Promise<TextResult> {
  const file = repoRelative(root, path);
  try {
    // A folder on the way (`state/`, `review/`, the feature folder) may be a symlink too.
    const link = await findSymlinkBelow(root, path);
    if (link !== undefined) {
      const message =
        link === path
          ? SYMLINK_MESSAGE
          : `${repoRelative(root, link)} is a symlink; ${SYMLINK_MESSAGE}`;
      return { status: "failed", errors: [fileError(file, "file-ignored", message)] };
    }
    return { text: await readText(path) };
  } catch (error) {
    if (classify(error) === "absent") return { status: "absent" };
    return { status: "failed", errors: [unreadable(file, error)] };
  }
}

async function loadFile<T>(
  root: string,
  path: string,
  schema: z.ZodType<T>,
  readText: ReadText,
): Promise<FileResult<T>> {
  const read = await readUserFile(root, path, readText);
  if (!("text" in read)) return read;
  const file = repoRelative(root, path);
  const loaded = loadYaml(read.text, schema, file);
  if (!loaded.ok) return { status: "failed", errors: loaded.errors };
  return { status: "loaded", file: { file, value: loaded.value, locate: locatorFor(read.text) } };
}

/** A required file: absent becomes `file-missing`. */
async function loadRequired<T>(
  root: string,
  path: string,
  schema: z.ZodType<T>,
  readText: ReadText,
) {
  const result = await loadFile(root, path, schema, readText);
  if (result.status !== "absent") return result;
  const missing = fileError(repoRelative(root, path), "file-missing", "file not found");
  return { status: "failed", errors: [missing] } satisfies FileResult<T>;
}

interface Job {
  readonly source: string;
  readonly path: string;
  readonly schema: z.ZodType;
  readonly isRequired: boolean;
}

async function featureJobs(root: string, id: string) {
  const kinds = Object.keys(FEATURE_FOLDERS) as FolderKind[];
  const folders = await mapLimited(kinds, 1, async (kind) => {
    const folder: { dir: FeaturePath; schema: z.ZodType; skip?: string } = FEATURE_FOLDERS[kind];
    const { dir, schema } = folder;
    const listing = withoutSkipped(
      await listDir(root, dir(root, id)),
      dir(root, id),
      root,
      folder.skip,
    );
    const found = yamlFilesOf(root, dir(root, id), listing);
    const jobs = found.paths.map((path) => ({ source: kind, path, schema, isRequired: false }));
    return { kind, jobs, errors: found.errors };
  });
  const files = (Object.keys(FEATURE_FILES) as FileKind[]).map((kind) => {
    const { path, schema } = FEATURE_FILES[kind];
    return { source: kind, path: path(root, id), schema, isRequired: false };
  });
  const contract = {
    source: "contract",
    path: contractPath(root, id),
    schema: Contract,
    isRequired: true,
  };
  const jobs: Job[] = [contract, ...files, ...folders.flatMap((folder) => folder.jobs)];
  const listingErrors = folders.flatMap(({ kind, errors }) =>
    errors.map((error) => ({ kind, error })),
  );
  return { jobs, listingErrors };
}

interface Outcome {
  readonly source: string;
  readonly result: FileResult<unknown>;
}

interface Problem {
  readonly kind: string;
  readonly error: RepoError;
}

function loadedFrom(outcomes: readonly Outcome[], source: string): LoadedFile<unknown>[] {
  return outcomes.flatMap((o) =>
    o.source === source && o.result.status === "loaded" ? [o.result.file] : [],
  );
}

function assemble(
  root: string,
  id: string,
  outcomes: readonly Outcome[],
  listingErrors: readonly Problem[],
): LoadedFeature {
  const fileErrors = outcomes.flatMap((o) =>
    o.result.status === "failed" ? o.result.errors.map((error) => ({ kind: o.source, error })) : [],
  );
  const problems = [...listingErrors, ...fileErrors];
  const byKey = (keys: readonly string[], pick: (files: LoadedFile<unknown>[]) => unknown) =>
    Object.fromEntries(keys.map((key) => [key, pick(loadedFrom(outcomes, key))]));
  // Each source was loaded with its own schema, so the per-key value types hold.
  const folders = byKey(Object.keys(FEATURE_FOLDERS), (files) => files) as unknown as FolderFiles;
  const singles = byKey(Object.keys(FEATURE_FILES), (files) => files[0]) as unknown as SingleFiles;
  return {
    id,
    dir: repoRelative(root, featureDir(root, id)),
    contract: loadedFrom(outcomes, "contract")[0] as LoadedFile<Contract> | undefined,
    ...folders,
    ...singles,
    // Stable sort: errors inside one file keep the position order loadYaml gave them.
    errors: problems.map((p) => p.error).sort((a, b) => compareText(a.file, b.file)),
    failed: new Set(problems.map((p) => p.kind)),
  };
}

async function loadFeature(root: string, id: string, readText: ReadText): Promise<LoadedFeature> {
  const { jobs, listingErrors } = await featureJobs(root, id);
  const results = await mapLimited(jobs, MAX_READS_IN_FLIGHT, (job) =>
    job.isRequired
      ? loadRequired(root, job.path, job.schema, readText)
      : loadFile(root, job.path, job.schema, readText),
  );
  const outcomes = jobs.flatMap((job, index) => {
    const result = results[index];
    return result === undefined ? [] : [{ source: job.source, result }];
  });
  return assemble(root, id, outcomes, listingErrors);
}

/**
 * Loads `config.yaml` and, for each feature folder (or only `options.feature`), its Contract
 * and every registered per-feature file. Features load one at a time; files at most
 * `MAX_READS_IN_FLIGHT` at a time.
 */
export async function loadRepo(root: string, options: LoadRepoOptions = {}): Promise<LoadedRepo> {
  const readText = options.readText ?? defaultReadText;
  const config = await loadRequired(root, configPath(root), Config, readText);
  const listing = await listDir(root, featuresDir(root));
  const ids = listing.dirs.filter((id) => options.feature === undefined || id === options.feature);
  const features = await mapLimited(ids, 1, (id) => loadFeature(root, id, readText));
  return {
    root,
    config: config.status === "loaded" ? config.file : undefined,
    errors: [...(config.status === "failed" ? config.errors : []), ...listing.errors],
    features,
  };
}
