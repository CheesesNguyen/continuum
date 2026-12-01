import { constants } from "node:fs";
import type { Stats } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { compareText, errorCode, mapLimited, SYMLINK_MESSAGE } from "./listing.ts";

// Reading the Tester folder (`dev.testerTests.dir`) for the automation link (P6-03). The files
// are agent-written data: never followed through a symlink at any level (the folder, its
// parents below the repo root, any subfolder or file), at most 500 files of at most 1 MiB, UTF-8
// text only. Each file is opened once with O_NOFOLLOW and checked against the inode seen while
// listing, so a file or parent folder swapped after listing is refused instead of read.

export const MAX_TESTER_TEST_FILES = 500;
export const MAX_TESTER_TEST_BYTES = 1024 * 1024;
const PARALLEL_READS = 16;
const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW;

export interface TesterTestText {
  readonly path: string;
  readonly text: string;
}

/** A path that was not read, and why. */
export interface RefusedPath {
  readonly path: string;
  readonly message: string;
}

export interface TesterTests {
  /** Sorted by path. */
  readonly files: readonly TesterTestText[];
  readonly refused: readonly RefusedPath[];
}

const LINK = `is a symlink; ${SYMLINK_MESSAGE}`;
const MOVED = "moved while being read; not read";
const NOT_TEXT = "is not UTF-8 text";
const TOO_LARGE = `is larger than ${String(MAX_TESTER_TEST_BYTES)} bytes`;
const TOO_MANY = `holds more than ${String(MAX_TESTER_TEST_FILES)} files`;

const refusedOnly = (path: string, message: string): TesterTests => ({
  files: [],
  refused: [{ path, message }],
});

async function lstatOrAbsent(path: string): Promise<Stats | undefined> {
  try {
    return await lstat(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return undefined;
    throw error;
  }
}

/** Checks the folder and each parent below `root`: `absent`, a refusal, or `ok`. */
async function checkFolder(
  root: string,
  segments: readonly string[],
): Promise<"absent" | "ok" | RefusedPath> {
  for (let i = 1; i <= segments.length; i += 1) {
    const path = segments.slice(0, i).join("/");
    const entry = await lstatOrAbsent(join(root, path));
    if (entry === undefined) return "absent";
    if (entry.isSymbolicLink()) return { path, message: LINK };
    if (!entry.isDirectory()) return { path, message: "is not a folder" };
  }
  return "ok";
}

interface Listed {
  readonly path: string;
  readonly dev: number;
  readonly ino: number;
}

interface Walk {
  readonly files: Listed[];
  readonly refused: RefusedPath[];
  isOver: boolean;
}

/** Lists files under `dir` into `walk`; stops as soon as the file limit is passed. */
async function list(root: string, dir: string, walk: Walk): Promise<void> {
  const entries = (await readdir(join(root, dir), { withFileTypes: true })).sort((a, b) =>
    compareText(a.name, b.name),
  );
  for (const entry of entries) {
    if (walk.isOver) return;
    const path = `${dir}/${entry.name}`;
    if (entry.isSymbolicLink()) walk.refused.push({ path, message: LINK });
    else if (entry.isDirectory()) await list(root, path, walk);
    else if (entry.isFile()) {
      const stats = await lstat(join(root, path));
      walk.files.push({ path, dev: stats.dev, ino: stats.ino });
      walk.isOver = walk.files.length > MAX_TESTER_TEST_FILES;
    } else walk.refused.push({ path, message: "is not a plain file" });
  }
}

const DECODER = new TextDecoder("utf-8", { fatal: true });

function textOf(bytes: Uint8Array): string | undefined {
  if (bytes.includes(0)) return undefined;
  try {
    return DECODER.decode(bytes);
  } catch {
    return undefined;
  }
}

/** Reads one listed file: at most the limit plus one byte, from the inode that was listed. */
async function readOne(root: string, file: Listed): Promise<TesterTestText | RefusedPath> {
  let handle;
  try {
    handle = await open(join(root, file.path), READ_FLAGS);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ELOOP") return { path: file.path, message: LINK };
    if (code === "ENOENT" || code === "ENOTDIR") return { path: file.path, message: MOVED };
    throw error;
  }
  try {
    const stats = await handle.stat();
    if (stats.dev !== file.dev || stats.ino !== file.ino)
      return { path: file.path, message: MOVED };
    const buffer = Buffer.alloc(MAX_TESTER_TEST_BYTES + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    if (bytesRead > MAX_TESTER_TEST_BYTES) return { path: file.path, message: TOO_LARGE };
    const text = textOf(buffer.subarray(0, bytesRead));
    return text === undefined ? { path: file.path, message: NOT_TEXT } : { path: file.path, text };
  } finally {
    await handle.close();
  }
}

/**
 * Every file under the repo-relative folder `dir` of `root`, each read once. A missing folder
 * has no files. A symlink at the folder or a parent, or more than 500 files, refuses the whole
 * read; a symlinked entry, an over-size or non-text file is refused alone.
 */
export async function readTesterTests(root: string, dir: string): Promise<TesterTests> {
  const segments = dir.split("/").filter((s) => s !== "" && s !== ".");
  const folder = segments.join("/");
  const state = await checkFolder(root, segments);
  if (state === "absent") return { files: [], refused: [] };
  if (state !== "ok") return { files: [], refused: [state] };

  const walk: Walk = { files: [], refused: [], isOver: false };
  await list(root, folder, walk);
  if (walk.isOver) return refusedOnly(folder, TOO_MANY);

  const read = await mapLimited(walk.files, PARALLEL_READS, (file) => readOne(root, file));
  const files = read.filter((r): r is TesterTestText => "text" in r);
  const refused = [...walk.refused, ...read.filter((r): r is RefusedPath => "message" in r)];
  return {
    files,
    refused: refused.sort((a, b) => compareText(a.path, b.path)),
  };
}
