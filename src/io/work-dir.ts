import { lstat } from "node:fs/promises";
import { join } from "node:path";
import {
  createFileExclusive,
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
} from "./atomic-write.ts";
import { repoRelative, workDir } from "./layout.ts";
import { errorCode } from "./listing.ts";

// `.continuum/.work/` (D36): where the BA Workflow Skill writes its working files, because Claude
// Code refuses every write under `.git/`. The CLI creates the folder when it hands out a plan or
// a work path, with a `.gitignore` of `*`, so the folder ignores itself and the user's own
// `.gitignore` is never touched. Only inside the repo root, never through a symlink.

const GITIGNORE = ".gitignore";
/** Ignore everything in the folder, the `.gitignore` itself included. */
export const WORK_GITIGNORE_TEXT = "*\n";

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

/** Why the work folder or its `.gitignore` cannot be used, or undefined. */
async function problemOf(root: string, dir: string): Promise<string | undefined> {
  const link = await findSymlinkBelow(root, join(dir, GITIGNORE));
  if (link !== undefined) return symlinkMessage(repoRelative(root, link));
  const entry = await lstatOrUndefined(dir);
  if (entry !== undefined && !entry.isDirectory()) {
    return `${repoRelative(root, dir)} is not a folder; working files need a folder there`;
  }
  return undefined;
}

/**
 * Creates `.continuum/.work/` and its `.gitignore` when missing; an existing `.gitignore` is
 * kept as it is. Returns the repo-relative files created, or why the folder is unsafe.
 */
export async function ensureWorkDir(root: string): Promise<WorkDirResult> {
  const dir = workDir(root);
  const problem = await problemOf(root, dir);
  if (problem !== undefined) return { kind: "unsafe", message: problem };
  const path = join(dir, GITIGNORE);
  if ((await lstatOrUndefined(path)) !== undefined) return { kind: "ready", created: [] };
  try {
    await ensureDirInside(root, dir);
    const isCreated = await createFileExclusive(root, path, WORK_GITIGNORE_TEXT);
    return { kind: "ready", created: isCreated ? [repoRelative(root, path)] : [] };
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return { kind: "unsafe", message: symlinkMessage(repoRelative(root, error.path)) };
  }
}
