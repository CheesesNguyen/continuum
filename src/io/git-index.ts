import { lstat, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { absoluteGitDir, commonGitDir } from "./git-dir.ts";
import { compareText, errorCode } from "./listing.ts";

// Which paths a merge left unmerged (W2 recheck N1), read from git's own files, never from a
// git process (ADR-0007): the index (`<gitdir>/index`, format versions 2–4) lists an unmerged
// path as stage 1–3 entries; when the index cannot be parsed, the `# Conflicts:` lines git
// writes into `MERGE_MSG` are used instead. Paths are repo-relative with `/`, as git stores them.

const INDEX_FILE = "index";
const MERGE_MSG_FILE = "MERGE_MSG";
const SIGNATURE = "DIRC";
const HEADER_BYTES = 12;
/** ctime, mtime, dev, ino, mode, uid, gid, size: ten 32-bit fields. */
const STAT_BYTES = 40;
const FLAGS_BYTES = 2;
const STAGE_SHIFT = 12;
const STAGE_MASK = 0x3;
const NAME_LENGTH_MASK = 0xfff;
const EXTENDED_FLAG = 0x4000;
const ENTRY_ALIGN = 8;
const VERSION_PREFIX_COMPRESSED = 4;
const SUPPORTED_VERSIONS: ReadonlySet<number> = new Set([2, 3, 4]);
const SHA1_BYTES = 20;
const SHA256_BYTES = 32;
const OBJECT_FORMAT = /^\s*objectformat\s*=\s*sha256\s*$/im;
const CONFLICTS_HEADER = /^#\s*Conflicts:\s*$/;
const CONFLICT_LINE = /^#\t(.+)$/;
const VARINT_MORE = 0x80;
const VARINT_BITS = 0x7f;
const VARINT_SHIFT = 7;

interface Cursor {
  readonly bytes: Buffer;
  offset: number;
}

/** Git's offset varint (v4 name prefix lengths); undefined past the end. */
function readVarint(cursor: Cursor): number | undefined {
  let byte = cursor.bytes[cursor.offset++];
  if (byte === undefined) return undefined;
  let value = byte & VARINT_BITS;
  while ((byte & VARINT_MORE) !== 0) {
    byte = cursor.bytes[cursor.offset++];
    if (byte === undefined) return undefined;
    value = ((value + 1) << VARINT_SHIFT) | (byte & VARINT_BITS);
  }
  return value;
}

/** A v4 name: strip N bytes from the previous name, then append the NUL-terminated rest. */
function readCompressedName(cursor: Cursor, previous: string): string | undefined {
  const strip = readVarint(cursor);
  const end = cursor.bytes.indexOf(0, cursor.offset);
  if (strip === undefined || end === -1 || strip > previous.length) return undefined;
  const rest = cursor.bytes.toString("utf8", cursor.offset, end);
  cursor.offset = end + 1;
  return previous.slice(0, previous.length - strip) + rest;
}

/** A v2/v3 name: NUL-terminated, then padded so the entry is a multiple of 8 bytes. */
function readPaddedName(cursor: Cursor, start: number): string | undefined {
  const end = cursor.bytes.indexOf(0, cursor.offset);
  if (end === -1) return undefined;
  const name = cursor.bytes.toString("utf8", cursor.offset, end);
  cursor.offset = start + Math.ceil((end + 1 - start) / ENTRY_ALIGN) * ENTRY_ALIGN;
  return name;
}

interface Entry {
  readonly name: string;
  readonly stage: number;
}

function readEntry(
  cursor: Cursor,
  version: number,
  hashBytes: number,
  previous: string,
): Entry | undefined {
  const start = cursor.offset;
  const flagsAt = start + STAT_BYTES + hashBytes;
  if (flagsAt + FLAGS_BYTES > cursor.bytes.length) return undefined;
  const flags = cursor.bytes.readUInt16BE(flagsAt);
  const extended = version >= 3 && (flags & EXTENDED_FLAG) !== 0 ? FLAGS_BYTES : 0;
  cursor.offset = flagsAt + FLAGS_BYTES + extended;
  if ((flags & NAME_LENGTH_MASK) === 0 || cursor.offset > cursor.bytes.length) return undefined;
  const name =
    version === VERSION_PREFIX_COMPRESSED
      ? readCompressedName(cursor, previous)
      : readPaddedName(cursor, start);
  return name === undefined ? undefined : { name, stage: (flags >> STAGE_SHIFT) & STAGE_MASK };
}

/**
 * Every entry of index file `bytes`, in index order; undefined when the bytes are not an index
 * this reader understands (signature, version, size, truncation). `hashBytes` is 20 (SHA-1) or
 * 32 (SHA-256). Pure.
 */
function parseEntries(bytes: Buffer, hashBytes: number): Entry[] | undefined {
  if (bytes.length < HEADER_BYTES || bytes.toString("latin1", 0, 4) !== SIGNATURE) {
    return undefined;
  }
  const version = bytes.readUInt32BE(4);
  const count = bytes.readUInt32BE(8);
  const smallestEntry = STAT_BYTES + hashBytes + FLAGS_BYTES + 1;
  if (!SUPPORTED_VERSIONS.has(version) || count * smallestEntry > bytes.length) return undefined;
  const cursor: Cursor = { bytes, offset: HEADER_BYTES };
  const entries: Entry[] = [];
  let previous = "";
  for (let i = 0; i < count; i += 1) {
    const entry = readEntry(cursor, version, hashBytes, previous);
    if (entry === undefined) return undefined;
    entries.push(entry);
    previous = entry.name;
  }
  return entries;
}

/** The paths with a stage 1–3 entry in index file `bytes`, each once and sorted. Pure. */
export function parseUnmergedPaths(bytes: Buffer, hashBytes: number): string[] | undefined {
  const entries = parseEntries(bytes, hashBytes);
  if (entries === undefined) return undefined;
  const unmerged = entries.filter((entry) => entry.stage !== 0).map((entry) => entry.name);
  return [...new Set(unmerged)].sort(compareText);
}

/** The `#\t<path>` lines under `# Conflicts:` in a MERGE_MSG text, sorted. Pure. */
export function parseMergeMessage(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => CONFLICTS_HEADER.test(line));
  if (start === -1) return [];
  const paths: string[] = [];
  for (const line of lines.slice(start + 1)) {
    const path = CONFLICT_LINE.exec(line)?.[1];
    if (path === undefined) break;
    paths.push(path);
  }
  return [...new Set(paths)].sort(compareText);
}

async function readOrUndefined(path: string): Promise<Buffer | undefined> {
  try {
    return await readFile(path);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR") return undefined;
    throw error;
  }
}

/** 32 for a SHA-256 repository (`extensions.objectformat = sha256`), else 20. */
async function hashBytesOf(gitDir: string): Promise<number> {
  const config = await readOrUndefined(join(await commonGitDir(gitDir), "config"));
  return config !== undefined && OBJECT_FORMAT.test(config.toString("utf8"))
    ? SHA256_BYTES
    : SHA1_BYTES;
}

/** The index entries of the repo serving `root`, or undefined when there is none or it is unreadable. */
async function indexEntries(gitDir: string): Promise<Entry[] | undefined> {
  const index = await readOrUndefined(join(gitDir, INDEX_FILE));
  return index === undefined ? undefined : parseEntries(index, await hashBytesOf(gitDir));
}

/**
 * The tracked paths (any stage) under `prefix` of the Continuum root `root`, relative to `root`
 * and sorted. Index paths are relative to the work tree, which may be above `root` (a
 * Continuum root inside a larger repo). No index, or an unreadable one: none. File reads only.
 */
export async function trackedPathsUnder(root: string, prefix: string): Promise<string[]> {
  const gitDir = await absoluteGitDir(root);
  const entries = await indexEntries(gitDir);
  if (entries === undefined) return [];
  const above = toPosix(relative(await workTreeOf(root, gitDir), resolve(root)));
  const full = above === "" ? prefix : `${above}/${prefix}`;
  const names = entries.map((e) => e.name).filter((name) => name.startsWith(full));
  return [...new Set(names.map((name) => name.slice(full.length - prefix.length)))].sort(
    compareText,
  );
}

/**
 * The work tree a git dir serves: its parent for a plain `.git` folder; for a linked worktree
 * (whose git dir lives elsewhere), the Continuum root's nearest folder holding a `.git` file.
 */
async function workTreeOf(root: string, gitDir: string): Promise<string> {
  let dir = resolve(root);
  for (;;) {
    if (join(dir, ".git") === gitDir || (await isFile(join(dir, ".git")))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return resolve(root);
    dir = parent;
  }
}

async function isFile(path: string): Promise<boolean> {
  try {
    return (await lstat(path)).isFile();
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return false;
    throw error;
  }
}

const toPosix = (path: string): string => path.split(sep).join("/");

/**
 * The paths the current merge left unmerged, repo-relative and sorted: from the index when it
 * parses, else from MERGE_MSG's `# Conflicts:` lines, else none. File reads only.
 */
export async function unmergedPaths(root: string): Promise<string[]> {
  const gitDir = await absoluteGitDir(root);
  const entries = await indexEntries(gitDir);
  if (entries !== undefined) {
    const unmerged = entries.filter((entry) => entry.stage !== 0).map((entry) => entry.name);
    return [...new Set(unmerged)].sort(compareText);
  }
  const message = await readOrUndefined(join(gitDir, MERGE_MSG_FILE));
  return message === undefined ? [] : parseMergeMessage(message.toString("utf8"));
}
