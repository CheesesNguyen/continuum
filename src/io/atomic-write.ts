import { randomBytes } from "node:crypto";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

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
