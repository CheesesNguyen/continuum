import { constants } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ensureDirInside, findSymlinkBelow, UnsafePathError } from "./atomic-write.ts";
import { trackedPathsUnder } from "./git-index.ts";
import { repoRelative, workDir } from "./layout.ts";
import { errorCode } from "./listing.ts";

// `.continuum/.work/` (D36): Continuum's working files, because Claude Code refuses every write
// under `.git/`. The folder ignores itself through a `.gitignore` of `*` that the CLI always
// owns. A repo may still commit files there (`git add -f`) or plant symlinks, for example a
// `pr-body.md` linked to a private key that `gh pr create --body-file` would publish. So before
// any plan or work path is handed out, every work file must be a plain file and nothing under
// the folder may be tracked by git; and the CLI writes the message files itself, never through
// a link. Only inside the repo root, never through a symlink.

const GITIGNORE = ".gitignore";
/** Ignore everything in the folder, the `.gitignore` itself included. */
export const WORK_GITIGNORE_TEXT = "*\n";
/** Every name the CLI or a skill reads or writes in the folder; each must be a plain file. */
const WORK_FILES = [GITIGNORE, "commit-message.txt", "decision-draft.yaml", "pr-body.md"] as const;
/** Create only, write only, and never follow a symlink at the last path component. */
const CREATE_FLAGS =
  constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW;
const FILE_MODE = 0o644;
const NOT_PLAIN = "(a symlink, folder or special file); working files must be plain files";

export type WorkDirResult =
  | { readonly kind: "ready"; readonly created: readonly string[] }
  | { readonly kind: "unsafe"; readonly message: string };

async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

const symlinkMessage = (name: string) => `${name} is a symlink; working files never go through one`;

/** The folder itself: inside the repo, reached through no symlink, and a folder if it exists. */
async function folderProblem(root: string, dir: string): Promise<string | undefined> {
  const link = await findSymlinkBelow(root, dir);
  if (link !== undefined) return symlinkMessage(repoRelative(root, link));
  const entry = await lstatOrUndefined(dir);
  if (entry !== undefined && !entry.isDirectory()) {
    return `${repoRelative(root, dir)} is not a folder; working files need a folder there`;
  }
  return undefined;
}

/** Each known work file that exists but is not a plain file (symlink, folder, FIFO, …). */
async function filesProblem(root: string, dir: string): Promise<string | undefined> {
  const entries = await Promise.all(WORK_FILES.map((name) => lstatOrUndefined(join(dir, name))));
  const isNotPlain = (i: number) => {
    const entry = entries[i];
    return entry !== undefined && !entry.isFile();
  };
  const bad = WORK_FILES.filter((_, i) => isNotPlain(i))
    .map((name) => repoRelative(root, join(dir, name)))
    .sort();
  if (bad.length === 0) return undefined;
  const verb = bad.length === 1 ? "is not a plain file" : "are not plain files";
  return `${bad.join(", ")} ${verb} ${NOT_PLAIN}`;
}

/** Any path under the folder that git tracks: a DEV must remove it from git. */
async function trackedProblem(root: string, dir: string): Promise<string | undefined> {
  const tracked = await trackedPathsUnder(root, `${repoRelative(root, dir)}/`);
  if (tracked.length === 0) return undefined;
  const [verb, pronoun] = tracked.length === 1 ? ["is", "it"] : ["are", "them"];
  return `${tracked.join(", ")} ${verb} tracked by git; a DEV must remove ${pronoun} from git (the folder must stay untracked)`;
}

/** Why the work folder cannot be used, or undefined: the first of the three checks that fails. */
export async function workDirProblem(root: string): Promise<string | undefined> {
  const dir = workDir(root);
  return (
    (await folderProblem(root, dir)) ??
    (await filesProblem(root, dir)) ??
    (await trackedProblem(root, dir))
  );
}

/**
 * Writes `text` to the plain file `path` (absolute, inside the work folder): an old plain file
 * is removed first, then the file is created exclusively with O_NOFOLLOW, so a symlink planted
 * at that name is never followed. Throws `UnsafePathError` when a link appears meanwhile.
 */
/** Opens `path` for an exclusive create with O_NOFOLLOW; undefined when it already exists. */
async function openNew(path: string) {
  try {
    return await open(path, CREATE_FLAGS, FILE_MODE);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ELOOP") throw new UnsafePathError("symlink", path);
    if (code === "EEXIST") return undefined;
    throw error;
  }
}

/** Removes an old plain file at `path`; throws `UnsafePathError` for anything else there. */
async function clearPlain(path: string): Promise<void> {
  const entry = await lstatOrUndefined(path);
  if (entry === undefined) return;
  if (!entry.isFile()) throw new UnsafePathError("symlink", path);
  try {
    await unlink(path);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
}

/**
 * Writes `text` to the plain file `path` (absolute, inside the work folder): an old plain file
 * is removed, then the file is created exclusively with O_NOFOLLOW, so a symlink is never
 * followed. A concurrent run may create the file in between; one retry covers that. Anything
 * but a plain file in the way is `UnsafePathError`.
 */
async function createPlain(path: string, text: string): Promise<void> {
  await clearPlain(path);
  let handle = await openNew(path);
  if (handle === undefined) {
    await clearPlain(path);
    handle = await openNew(path);
  }
  if (handle === undefined) throw new UnsafePathError("symlink", path);
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/** The text of the folder's `.gitignore`, read without following a link; undefined if absent. */
async function readGitignore(path: string): Promise<string | undefined> {
  if ((await lstatOrUndefined(path)) === undefined) return undefined;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Makes `.continuum/.work/` safe to use: refuses (writing nothing) when the folder is or sits
 * behind a symlink, when a known work file is not a plain file, or when git tracks anything in
 * it; then creates the folder and (re)writes its `.gitignore` to exactly `*`. Returns the
 * repo-relative files created or rewritten.
 */
export async function ensureWorkDir(root: string): Promise<WorkDirResult> {
  const problem = await workDirProblem(root);
  if (problem !== undefined) return { kind: "unsafe", message: problem };
  const dir = workDir(root);
  const path = join(dir, GITIGNORE);
  try {
    await ensureDirInside(root, dir);
    if ((await readGitignore(path)) === WORK_GITIGNORE_TEXT) return { kind: "ready", created: [] };
    await createPlain(path, WORK_GITIGNORE_TEXT);
    return { kind: "ready", created: [repoRelative(root, path)] };
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return { kind: "unsafe", message: symlinkMessage(repoRelative(root, error.path)) };
  }
}

/**
 * Writes one working file (`relative` is repo-relative, inside `.continuum/.work/`) after the
 * same checks as `ensureWorkDir`. Returns why it was refused, or undefined when written.
 */
export async function writeWorkFile(
  root: string,
  relative: string,
  text: string,
): Promise<string | undefined> {
  const ready = await ensureWorkDir(root);
  if (ready.kind === "unsafe") return ready.message;
  const path = join(root, ...relative.split("/"));
  const entry = await lstatOrUndefined(path);
  if (entry !== undefined && !entry.isFile()) return `${relative} is not a plain file ${NOT_PLAIN}`;
  try {
    await createPlain(path, text);
    return undefined;
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return symlinkMessage(relative);
  }
}

/**
 * Why an input file the CLI is asked to read (`decision add --input`) may not be read, or
 * undefined. Only a path inside `.continuum/.work/` is checked: the folder must pass
 * `workDirProblem`, and the file must be a plain file, never a link. Other paths are the
 * user's own files and are read as given.
 */
export async function workInputProblem(root: string, path: string): Promise<string | undefined> {
  const dir = workDir(root);
  const rel = relative(dir, resolve(path));
  const isInside = rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  if (!isInside) return undefined;
  const problem = await workDirProblem(root);
  if (problem !== undefined) return problem;
  const name = repoRelative(root, resolve(path));
  const link = await findSymlinkBelow(root, resolve(path));
  if (link !== undefined) return symlinkMessage(repoRelative(root, link));
  const entry = await lstatOrUndefined(resolve(path));
  if (entry !== undefined && !entry.isFile()) return `${name} is not a plain file ${NOT_PLAIN}`;
  return undefined;
}
