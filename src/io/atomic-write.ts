import { randomBytes } from "node:crypto";
import { link, lstat, mkdir, open, realpath, rename, rm } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const TEMP_SUFFIX_BYTES = 6;
/** Waits between rename attempts: 5 retries, 10 → 160 ms (310 ms worst case). */
const DEFAULT_RETRY_DELAYS_MS: readonly number[] = [10, 20, 40, 80, 160];
/** Rename errors Windows raises while another process (editor, antivirus) holds the target. */
const TRANSIENT_RENAME_CODES: ReadonlySet<string> = new Set(["EPERM", "EACCES", "EBUSY"]);
/** Errors from platforms that refuse to open or fsync a directory; durability is best-effort. */
const DIR_SYNC_UNSUPPORTED_CODES: ReadonlySet<string> = new Set(["EISDIR", "EPERM", "EINVAL"]);

/** Overrides for tests; production callers pass nothing. */
export interface AtomicWriteOptions {
  readonly retryDelaysMs?: readonly number[];
  readonly sleep?: (ms: number) => Promise<void>;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function hasCode(error: unknown, codes: ReadonlySet<string>): boolean {
  const code = errorCode(error);
  return typeof code === "string" && codes.has(code);
}

function tempPathFor(path: string): string {
  const suffix = randomBytes(TEMP_SUFFIX_BYTES).toString("hex");
  return join(dirname(path), `.${basename(path)}.${suffix}.tmp`);
}

async function writeAndSync(path: string, text: string): Promise<void> {
  const handle = await open(path, "wx");
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function renameWithRetry(from: string, to: string, options: AtomicWriteOptions) {
  const delays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const sleep = options.sleep ?? defaultSleep;
  for (const delay of delays) {
    try {
      await rename(from, to);
      return;
    } catch (error) {
      if (!hasCode(error, TRANSIENT_RENAME_CODES)) throw error;
      await sleep(delay);
    }
  }
  await rename(from, to);
}

/** Makes the rename itself durable on POSIX; skipped where directories cannot be fsynced. */
async function syncDirectory(dir: string): Promise<void> {
  try {
    const handle = await open(dir, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (!hasCode(error, DIR_SYNC_UNSUPPORTED_CODES)) throw error;
  }
}

/**
 * Writes `text` (UTF-8) to `path` so readers see either the old file or the whole new one:
 * write a sibling temp file, fsync it, rename it over the target (retrying briefly while another
 * process holds the target on Windows), then fsync the directory. Parent directories are created.
 * On failure the temp file is removed and the error is rethrown.
 */
export async function writeFileAtomic(
  path: string,
  text: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tempPath = tempPathFor(path);
  try {
    await writeAndSync(tempPath, text);
    await renameWithRetry(tempPath, path, options);
  } catch (error) {
    await rm(tempPath, { force: true });
    throw error;
  }
  await syncDirectory(dir);
}

// --- Writing only inside the repo ---------------------------------------------------------------

/** `symlink`: a folder on the way is a symlink. `outside-root`: the folder is not under root. */
export type UnsafePathReason = "symlink" | "outside-root";

/** Thrown instead of writing anywhere a symlink (or a bad path) could redirect the write. */
export class UnsafePathError extends Error {
  readonly reason: UnsafePathReason;
  readonly path: string;

  constructor(reason: UnsafePathReason, path: string) {
    super(reason === "symlink" ? `${path} is a symlink` : `${path} is outside the repository`);
    this.name = "UnsafePathError";
    this.reason = reason;
    this.path = path;
  }
}

/** Absent path components end the walk: nothing below them can be a symlink yet. */
const ABSENT_CODES: ReadonlySet<string> = new Set(["ENOENT", "ENOTDIR"]);

function isInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

/**
 * The first existing component strictly below `root` on the way to `target` that is a
 * symlink, or undefined. `root` itself may be reached through symlinks; the walk stops at the
 * first component that does not exist yet.
 */
export async function findSymlinkBelow(root: string, target: string): Promise<string | undefined> {
  const base = resolve(root);
  const rel = relative(base, resolve(target));
  let current = base;
  for (const part of rel === "" ? [] : rel.split(sep)) {
    current = join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) return current;
    } catch (error) {
      if (hasCode(error, ABSENT_CODES)) return undefined;
      throw error;
    }
  }
  return undefined;
}

/**
 * Creates folder `dir` (and its parents) only when it is under `root` and no existing folder
 * on the way is a symlink; afterwards checks that the real path of `dir` is still under the
 * real path of `root`, in case a symlink was swapped in between. Throws `UnsafePathError`.
 */
export async function ensureDirInside(root: string, dir: string): Promise<void> {
  if (!isInside(resolve(root), resolve(dir))) throw new UnsafePathError("outside-root", dir);
  const link = await findSymlinkBelow(root, dir);
  if (link !== undefined) throw new UnsafePathError("symlink", link);
  await mkdir(dir, { recursive: true });
  const [realRoot, realDir] = await Promise.all([realpath(root), realpath(dir)]);
  if (!isInside(realRoot, realDir)) throw new UnsafePathError("outside-root", dir);
}

/**
 * Creates `path` holding `text`, never replacing a file: the text goes to a sibling temp file
 * (written and fsynced), which is then hard-linked to `path` (fails if `path` exists) and
 * removed. Returns false when `path` already existed, so of two racing writers exactly one
 * wins. Parent folders are created only inside `root` and never through a symlink
 * (`UnsafePathError`).
 */
export async function createFileExclusive(
  root: string,
  path: string,
  text: string,
): Promise<boolean> {
  const dir = dirname(path);
  await ensureDirInside(root, dir);
  const temp = tempPathFor(path);
  try {
    await writeAndSync(temp, text);
    await link(temp, path);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  } finally {
    await rm(temp, { force: true });
  }
}
