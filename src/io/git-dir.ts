import { lstat, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { errorCode } from "./listing.ts";

// Where the git dir is, for reading MERGE_HEAD, the index and the config (H6, N1, C1). Reading
// `.git` is a file read, never a git call (ADR-0007): a `.git` folder is the git dir; a `.git` file (a linked
// worktree or submodule) names it on its `gitdir:` line. The search walks up from the repo
// root as `findRepoRoot` does. The result is relative to the repo root with `/` separators.

const GIT = ".git";
const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m;

async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

const toPosix = (path: string): string => path.split(sep).join("/");

/** The `gitdir:` target of a `.git` file in `dir`, absolute; undefined when it has none. */
async function gitdirOf(dir: string): Promise<string | undefined> {
  const line = GITDIR_LINE.exec(await readFile(join(dir, GIT), "utf8"))?.[1];
  if (line === undefined) return undefined;
  return isAbsolute(line) ? line : resolve(dir, line);
}

/**
 * The git dir that serves `root`, relative to `root`: `.git`, `../../.git` for a repo root
 * inside a larger repository, or a worktree's `gitdir:`. `.git` when there is none, so the
 * plan still names a path; its git steps then fail and the skill reports that.
 */
export async function findGitDir(root: string): Promise<string> {
  let dir = resolve(root);
  for (;;) {
    const entry = await lstatOrUndefined(join(dir, GIT));
    if (entry?.isFile() === true) {
      const target = await gitdirOf(dir);
      return target === undefined ? GIT : toPosix(relative(root, target));
    }
    if (entry !== undefined) return toPosix(relative(root, join(dir, GIT)));
    const parent = dirname(dir);
    if (parent === dir) return GIT;
    dir = parent;
  }
}

const COMMONDIR_FILE = "commondir";

/** The absolute git dir serving `root` (a linked worktree's own one). */
export async function absoluteGitDir(root: string): Promise<string> {
  return resolve(root, await findGitDir(root));
}

/**
 * The git dir holding the shared files (config, objects): a linked worktree names it in
 * `commondir`; otherwise it is `gitDir` itself.
 */
export async function commonGitDir(gitDir: string): Promise<string> {
  let text: string;
  try {
    text = await readFile(join(gitDir, COMMONDIR_FILE), "utf8");
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR") return gitDir;
    throw error;
  }
  const common = text.trim();
  return common === "" ? gitDir : resolve(gitDir, common);
}
