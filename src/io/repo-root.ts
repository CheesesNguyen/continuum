import { lstat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { continuumDir } from "./layout.ts";
import { errorCode } from "./listing.ts";

// Finding the repository a command runs in: the nearest `.continuum/` inside the current git
// repository. Never crosses a git boundary.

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
