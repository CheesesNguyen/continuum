import type { Dirent } from "node:fs";
import { lstat, readdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import { Config } from "../schemas/config.ts";
import { Contract } from "../schemas/contract.ts";
import { Decision } from "../schemas/decision.ts";
import { Defect } from "../schemas/defect.ts";
import { Escalation } from "../schemas/escalation.ts";
import { SignoffRecord } from "../schemas/signoff.ts";
import { TestSpec } from "../schemas/test-spec.ts";
import { WorkflowState } from "../schemas/workflow-state.ts";
import type { LocatedError } from "./errors.ts";
import {
  configPath,
  continuumDir,
  contractPath,
  decisionsDir,
  defectsDir,
  escalationsDir,
  featureDir,
  featuresDir,
  repoRelative,
  signoffsDir,
  stateDir,
  testSpecPath,
} from "./layout.ts";
import type { LocateTarget, SourcePosition, ValuePath } from "./locate.ts";
import { locatePath } from "./locate.ts";
import { loadYaml } from "./yaml.ts";

// Reads `.continuum/` into parsed values plus every problem found. A problem in a user file is
// returned, never thrown; an unexpected I/O failure (EMFILE, EIO, …) is thrown, because it says
// nothing about the files. Symlinks are never followed. Each loaded file carries a `locate`
// lookup so pure checks (gate/) can point at the offending node without importing io/.

/** A load problem: a `LocatedError`, a file that cannot be read, or one that is not read. */
export type RepoError = Omit<LocatedError, "code"> & {
  readonly code: LocatedError["code"] | "file-unreadable" | "file-ignored";
};

export type Locate = (path: ValuePath, target?: LocateTarget) => SourcePosition;

export interface LoadedFile<T> {
  /** Repo-relative path with `/` separators. */
  readonly file: string;
  readonly value: T;
  readonly locate: Locate;
}

type FeaturePath = (root: string, id: string) => string;

/** Folders of one-item-per-file YAML. Adding one is one entry: its key becomes a typed list. */
const FEATURE_FOLDERS = {
  decisions: { dir: decisionsDir, schema: Decision },
  escalations: { dir: escalationsDir, schema: Escalation },
  defects: { dir: defectsDir, schema: Defect },
  signoffs: { dir: signoffsDir, schema: SignoffRecord },
  states: { dir: stateDir, schema: WorkflowState },
} as const satisfies Record<string, { dir: FeaturePath; schema: z.ZodType }>;

/** Optional single files. Adding one is one entry: its key becomes an optional typed file. */
const FEATURE_FILES = {
  testSpec: { path: testSpecPath, schema: TestSpec },
} as const satisfies Record<string, { path: FeaturePath; schema: z.ZodType }>;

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
const YAML_EXTENSION = ".yaml";
const YAML_LIKE = /\.ya?ml$/i;
/** Read errors that describe the user's file rather than the machine. */
const USER_FILE_ERRORS: ReadonlySet<string> = new Set(["EACCES", "EPERM", "EISDIR", "ENOTDIR"]);
const SYMLINK_MESSAGE = "symlinks are not followed";

const defaultReadText: ReadText = (path) => readFile(path, "utf8");

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function errorCode(error: unknown): string | undefined {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** `absent` for ENOENT, `user` for a problem with the file itself; anything else is rethrown. */
function classify(error: unknown): "absent" | "user" {
  const code = errorCode(error);
  if (code === "ENOENT") return "absent";
  if (code !== undefined && USER_FILE_ERRORS.has(code)) return "user";
  throw error;
}

function fileError(file: string, code: RepoError["code"], message: string): RepoError {
  return { file, line: 1, column: 1, path: "", message, code };
}

function unreadable(file: string, error: unknown): RepoError {
  return fileError(file, "file-unreadable", `cannot read (${errorCode(error) ?? "unknown"})`);
}

/** Runs `fn` over `items` with at most `limit` calls pending; results keep the input order. */
async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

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
    const info = await lstat(path);
    if (info.isSymbolicLink()) {
      return { status: "failed", errors: [fileError(file, "file-ignored", SYMLINK_MESSAGE)] };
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

interface Listing {
  readonly files: readonly string[];
  readonly dirs: readonly string[];
  readonly errors: readonly RepoError[];
}

const EMPTY_LISTING: Listing = { files: [], dirs: [], errors: [] };

function listingOf(root: string, dir: string, entries: readonly Dirent[]): Listing {
  const sorted = [...entries].sort((a, b) => compareText(a.name, b.name));
  const at = (entry: Dirent) => repoRelative(root, join(dir, entry.name));
  return {
    files: sorted.filter((entry) => entry.isFile()).map((entry) => entry.name),
    dirs: sorted.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    errors: sorted
      .filter((entry) => entry.isSymbolicLink())
      .map((entry) => fileError(at(entry), "file-ignored", SYMLINK_MESSAGE)),
  };
}

/** Files and folders directly in `dir`, sorted; a missing folder is empty; symlinks reported. */
async function listDir(root: string, dir: string): Promise<Listing> {
  const where = repoRelative(root, dir);
  try {
    const info = await lstat(dir);
    if (info.isSymbolicLink()) {
      return { ...EMPTY_LISTING, errors: [fileError(where, "file-ignored", SYMLINK_MESSAGE)] };
    }
    return listingOf(root, dir, await readdir(dir, { withFileTypes: true }));
  } catch (error) {
    if (classify(error) === "absent") return EMPTY_LISTING;
    return { ...EMPTY_LISTING, errors: [unreadable(where, error)] };
  }
}

/** `.yaml` files are read; `.yml` and other-case extensions are reported; the rest is ignored. */
function yamlFilesOf(root: string, dir: string, listing: Listing) {
  const misnamed = listing.files.filter(
    (name) => YAML_LIKE.test(name) && !name.endsWith(YAML_EXTENSION),
  );
  const ignored = misnamed.map((name) => {
    const message = `only files ending in .yaml are read; rename it to ${name.replace(YAML_LIKE, YAML_EXTENSION)}`;
    return fileError(repoRelative(root, join(dir, name)), "file-ignored", message);
  });
  return {
    paths: listing.files
      .filter((name) => name.endsWith(YAML_EXTENSION))
      .map((name) => join(dir, name)),
    errors: [...listing.errors, ...ignored],
  };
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
    const { dir, schema } = FEATURE_FOLDERS[kind];
    const found = yamlFilesOf(root, dir(root, id), await listDir(root, dir(root, id)));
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

/** Where `findRepoRoot` stopped. */
export type RepoSearch =
  | { readonly kind: "found"; readonly root: string }
  | { readonly kind: "not-a-directory"; readonly root: string }
  /** `gitRoot`: the git repository the search stopped at, when there is one. */
  | { readonly kind: "none"; readonly gitRoot?: string };

async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    if (errorCode(error) === "ENOENT" || errorCode(error) === "ENOTDIR") return undefined;
    throw error;
  }
}

/**
 * Walks up from `cwd` to the nearest directory holding `.continuum/`, never past the nearest
 * directory holding `.git` (file or folder): an outer repository's `.continuum/` is not ours.
 */
export async function findRepoRoot(cwd: string): Promise<RepoSearch> {
  let dir = resolve(cwd);
  for (;;) {
    const continuum = await lstatOrUndefined(continuumDir(dir));
    if (continuum?.isDirectory() === true) return { kind: "found", root: dir };
    if (continuum !== undefined) return { kind: "not-a-directory", root: dir };
    if ((await lstatOrUndefined(join(dir, ".git"))) !== undefined)
      return { kind: "none", gitRoot: dir };
    const parent = dirname(dir);
    if (parent === dir) return { kind: "none" };
    dir = parent;
  }
}
