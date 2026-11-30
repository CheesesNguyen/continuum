import { constants } from "node:fs";
import { lstat, open, unlink } from "node:fs/promises";
import { UnsafePathError } from "./atomic-write.ts";
import { errorCode } from "./listing.ts";

// Writing a file that a plan step or `decision add` will read, never through a link (security:
// a planted symlink must never receive our text nor hand a secret to `gh pr create`). Shared by
// the work folder (`.continuum/.work/`) and the message files (`<gitdir>/continuum/`).

/** Create only, write only, and never follow a symlink at the last path component. */
const CREATE_FLAGS =
  constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW;
const FILE_MODE = 0o644;

export async function lstatOrUndefined(path: string) {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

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
 * Writes `text` to the plain file `path` (absolute): an old plain file is removed, then the
 * file is created exclusively with O_NOFOLLOW, so a symlink is never followed. A concurrent run
 * may create the file in between; one retry covers that. Anything but a plain file in the way
 * is `UnsafePathError`. The caller has checked the folders on the way.
 */
export async function createPlain(path: string, text: string): Promise<void> {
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

/** The text of `path`, read without following a link; undefined when absent. */
export async function readPlain(path: string): Promise<string | undefined> {
  if ((await lstatOrUndefined(path)) === undefined) return undefined;
  const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}
