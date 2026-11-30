import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { absoluteGitDir, commonGitDir } from "./git-dir.ts";
import { configPath, featureDir, repoRelative } from "./layout.ts";
import { compareText, errorCode, listDir } from "./listing.ts";

// What `start` and `step … update` read before they emit a sync plan (W2 review C1, H6). Every
// check is a file read, never a git call (ADR-0007, D3): the remotes come from the git config,
// a merge in progress from `MERGE_HEAD` in the git dir, conflicts from markers in the files.

const CONFIG_FILE = "config";
const MERGE_HEAD_FILE = "MERGE_HEAD";
/** `[remote "origin"]`: git section names are case-insensitive, subsection names are not. */
const ORIGIN_SECTION = /^\s*\[[Rr][Ee][Mm][Oo][Tt][Ee]\s+"origin"\]/m;
/** Git's conflict markers at the start of a line: `<<<<<<<`, `|||||||`, `=======`, `>>>>>>>`. */
const CONFLICT_MARKER = /^(?:<{7}|\|{7}|>{7})(?: |$)|^={7}$/m;

async function readOrUndefined(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR") return undefined;
    throw error;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw error;
  }
}

/** Whether the repo's git config defines the `origin` remote (C1). No config: no remote. */
export async function hasOriginRemote(root: string): Promise<boolean> {
  const common = await commonGitDir(await absoluteGitDir(root));
  const config = await readOrUndefined(join(common, CONFIG_FILE));
  return config !== undefined && ORIGIN_SECTION.test(config);
}

/** Whether a merge is in progress: `MERGE_HEAD` exists in the git dir (H6). */
export async function isMergeInProgress(root: string): Promise<boolean> {
  return exists(join(await absoluteGitDir(root), MERGE_HEAD_FILE));
}

/** Every regular file under `dir`, repo-relative; symlinks and unreadable folders are skipped. */
async function filesBelow(root: string, dir: string): Promise<string[]> {
  const listing = await listDir(root, dir);
  const here = listing.files.map((name) => repoRelative(root, join(dir, name)));
  const nested = await Promise.all(listing.dirs.map((name) => filesBelow(root, join(dir, name))));
  return [...here, ...nested.flat()];
}

/**
 * `config.yaml` and every file in the feature folder, repo-relative and sorted: what a
 * merge-finish plan stages. Symlinks are never followed.
 */
export async function featureFiles(root: string, feature: string): Promise<string[]> {
  const config = (await exists(configPath(root))) ? [repoRelative(root, configPath(root))] : [];
  const files = await filesBelow(root, featureDir(root, feature));
  return [...config, ...files].sort(compareText);
}

/** The files among `files` (repo-relative) that still hold a conflict marker, sorted. */
export async function filesWithConflictMarkers(
  root: string,
  files: readonly string[],
): Promise<string[]> {
  const texts = await Promise.all(files.map((file) => readOrUndefined(join(root, file))));
  return files.filter((_, i) => CONFLICT_MARKER.test(texts[i] ?? "")).sort(compareText);
}
