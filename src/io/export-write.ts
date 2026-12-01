import { constants } from "node:fs";
import { open, unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { ensureDirInside, findSymlinkBelow, UnsafePathError } from "./atomic-write.ts";
import { repoRelative, workDir } from "./layout.ts";
import { errorCode } from "./listing.ts";
import { lstatOrUndefined } from "./plain-file.ts";
import { ensureWorkDir } from "./work-dir.ts";

// Writes an export (`continuum export docx`) to `.continuum/.work/export/<name>`. The folder is
// the work folder's, so it ignores itself and git never sees the file. Never through a symlink,
// never outside the repo: the work folder's checks run first, then the export folder and the
// target are checked, and the file is created with O_NOFOLLOW (REV-07, `export/unsafe-path`).

const EXPORT_DIR = "export";
const FILE_MODE = 0o644;
const CREATE_FLAGS =
  constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY | constants.O_NOFOLLOW;

export type ExportWriteResult =
  | { readonly kind: "written"; readonly file: string }
  | { readonly kind: "unsafe"; readonly message: string };

const unsafe = (message: string): ExportWriteResult => ({ kind: "unsafe", message });

/** Removes an old plain file; anything else at `path` is refused. */
async function clearOld(path: string): Promise<boolean> {
  const entry = await lstatOrUndefined(path);
  if (entry === undefined) return true;
  if (!entry.isFile()) return false;
  try {
    await unlink(path);
  } catch (error) {
    if (errorCode(error) !== "ENOENT") throw error;
  }
  return true;
}

async function createExclusive(path: string, bytes: Uint8Array): Promise<boolean> {
  let handle;
  try {
    handle = await open(path, CREATE_FLAGS, FILE_MODE);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ELOOP" || code === "EEXIST") return false;
    throw error;
  }
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return true;
}

/**
 * Writes `bytes` as `.continuum/.work/export/<name>`, replacing an earlier plain file of that
 * name. `name` is a bare file name. Refuses (nothing written) a name with a path, a work or
 * export folder behind a symlink, and a target that is not a plain file.
 */
export async function writeExportFile(
  root: string,
  name: string,
  bytes: Uint8Array,
): Promise<ExportWriteResult> {
  if (basename(name) !== name || name === "" || name.startsWith(".")) {
    return unsafe(`${JSON.stringify(name)} is not a plain file name`);
  }
  const work = await ensureWorkDir(root);
  if (work.kind === "unsafe") return unsafe(work.message);
  const dir = join(workDir(root), EXPORT_DIR);
  const path = join(dir, name);
  const refusal = (at: string) =>
    unsafe(`${repoRelative(root, at)} is a symlink or not a plain file`);
  try {
    await ensureDirInside(root, dir);
    const link = await findSymlinkBelow(root, path);
    if (link !== undefined) return refusal(link);
    const isClear = await clearOld(path);
    if (!isClear || !(await createExclusive(path, bytes))) return refusal(path);
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return refusal(error.path);
  }
  return { kind: "written", file: repoRelative(root, path) };
}
