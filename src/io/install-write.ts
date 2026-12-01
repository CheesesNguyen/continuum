import { lstat, readFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  BLOCK_BEGIN,
  BLOCK_END,
  hashContent,
  MANIFEST_FILE,
} from "../adapters/shared/skill-install.ts";
import {
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
  writeFileAtomic,
} from "./atomic-write.ts";

// Writes what a host's `install` planned (P2-12, D18; host-neutral since P3-01). Two passes: first every target is
// checked (no symlink on the way, nothing of the user's would be replaced), then, only if all
// checks pass, the files are written. A refusal therefore writes nothing at all.

const AGENTS_FILE = "AGENTS.md";
const NEWLINE = "\n";
const REFUSAL_REASON = "changed by hand, not written by Continuum, or malformed markers";
const SETTINGS_REASON = "or a settings file that is not a valid JSON object";
/** Invalid UTF-8 in a file we would rewrite is a refusal, not a silent U+FFFD. */
const DECODER = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export interface InstallFile {
  /** Repo-relative path with `/` separators. */
  readonly path: string;
  readonly text: string;
}

export interface InstallSkill {
  readonly files: readonly InstallFile[];
  readonly manifest: InstallFile;
}

/** A line added to a file that already exists; the file is never created (Claude Code only). */
export interface InstallPointer {
  readonly path: string;
  readonly line: string;
}

/** An edit of a file Continuum shares with the user (`""` when absent); undefined refuses it. */
export interface InstallEdit {
  readonly path: string;
  readonly edit: (text: string) => string | undefined;
}

export interface InstallWrites {
  readonly skills: readonly InstallSkill[];
  readonly agentsBlock: string;
  /** Absent: no pointer file is read, checked or written. */
  readonly pointer?: InstallPointer;
  /** Whole files with no manifest: written when absent, refused when a different file is there. */
  readonly files?: readonly InstallFile[];
  /** Absent: no settings file is read, checked or written (`--role dev` or `tester`). */
  readonly settings?: InstallEdit;
}

export type InstallOutcome =
  | { readonly kind: "done"; readonly written: string[]; readonly unchanged: string[] }
  | { readonly kind: "user-content"; readonly files: string[]; readonly reason: string }
  | { readonly kind: "unsafe"; readonly message: string };

interface Action {
  readonly path: string;
  readonly text: string;
  readonly isWrite: boolean;
}

type Current =
  | { readonly kind: "absent" }
  | { readonly kind: "blocked" }
  | { readonly kind: "file"; readonly bytes: Buffer };

interface Checked {
  readonly actions: readonly Action[];
  readonly blocked: readonly string[];
}

const NOTHING: Checked = { actions: [], blocked: [] };
const absolute = (root: string, path: string): string => join(root, ...path.split("/"));

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function isAbsentError(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return code === "ENOENT" || code === "ENOTDIR";
}

async function readCurrent(abs: string): Promise<Current> {
  try {
    if (!(await lstat(abs)).isFile()) return { kind: "blocked" };
    return { kind: "file", bytes: await readFile(abs) };
  } catch (error) {
    if (isAbsentError(error)) return { kind: "absent" };
    throw error;
  }
}

function decode(bytes: Buffer): string | undefined {
  try {
    return DECODER.decode(bytes);
  } catch {
    return undefined;
  }
}

/** The hashes a skill's manifest holds; undefined when it is missing or not valid JSON. */
async function readManifest(abs: string): Promise<Readonly<Record<string, string>> | undefined> {
  const current = await readCurrent(abs);
  if (current.kind !== "file") return undefined;
  try {
    const parsed = JSON.parse(current.bytes.toString("utf8")) as { files?: Record<string, string> };
    return parsed.files;
  } catch {
    return undefined;
  }
}

/** A skill file is ours to touch when absent, identical, or still equal to its manifest hash. */
async function checkOwned(
  root: string,
  file: InstallFile,
  recorded: string | undefined,
): Promise<Checked> {
  const current = await readCurrent(absolute(root, file.path));
  if (current.kind === "blocked") return { actions: [], blocked: [file.path] };
  const isWrite = current.kind === "absent" || !current.bytes.equals(Buffer.from(file.text));
  if (!isWrite) return { actions: [{ ...file, isWrite: false }], blocked: [] };
  const isOurs =
    current.kind === "absent" ||
    (recorded !== undefined && hashContent(current.bytes) === recorded);
  if (!isOurs) return { actions: [], blocked: [file.path] };
  return { actions: [{ ...file, isWrite: true }], blocked: [] };
}

function merge(parts: readonly Checked[]): Checked {
  return {
    actions: parts.flatMap((part) => part.actions),
    blocked: parts.flatMap((part) => part.blocked),
  };
}

async function checkSkill(root: string, skill: InstallSkill): Promise<Checked> {
  const dir = dirname(skill.manifest.path);
  const hashes = await readManifest(absolute(root, skill.manifest.path));
  const files = await Promise.all(
    skill.files.map((file) => checkOwned(root, file, hashes?.[file.path.slice(dir.length + 1)])),
  );
  // The manifest itself is Continuum's: replaced whenever it differs, refused only if not a file.
  const manifest = await readCurrent(absolute(root, skill.manifest.path));
  if (manifest.kind === "blocked")
    return merge([...files, { actions: [], blocked: [skill.manifest.path] }]);
  const isSame =
    manifest.kind === "file" && manifest.bytes.equals(Buffer.from(skill.manifest.text));
  return merge([...files, { actions: [{ ...skill.manifest, isWrite: !isSame }], blocked: [] }]);
}

const CRLF = "\r\n";

/** CRLF when most of the file's line breaks are CRLF, else LF (an empty file gets LF). */
function lineEndingOf(text: string): string {
  const crlf = text.split(CRLF).length - 1;
  const lf = text.split(NEWLINE).length - 1 - crlf;
  return crlf > lf ? CRLF : NEWLINE;
}

const withEnding = (text: string, ending: string): string =>
  ending === NEWLINE ? text : text.replaceAll(NEWLINE, ending);

/** The AGENTS.md text with the block in place; undefined when the markers are malformed. */
export function withBlock(current: string, block: string): string | undefined {
  const ending = lineEndingOf(current);
  const text = withEnding(block, ending);
  if (current === "") return `${text}${ending}`;
  const begin = current.indexOf(BLOCK_BEGIN);
  const end = current.indexOf(BLOCK_END);
  if (begin === -1 && end === -1) {
    const gap = current.endsWith(NEWLINE) ? ending : `${ending}${ending}`;
    return `${current}${gap}${text}${ending}`;
  }
  const isMalformed =
    begin === -1 ||
    end < begin ||
    current.indexOf(BLOCK_BEGIN, begin + 1) !== -1 ||
    current.indexOf(BLOCK_END, end + 1) !== -1;
  if (isMalformed) return undefined;
  return `${current.slice(0, begin)}${text}${current.slice(end + BLOCK_END.length)}`;
}

/** The pointer file with its line (e.g. `@AGENTS.md`); unchanged when it already has one. */
export function withImport(current: string, importLine: string): string {
  const hasImport = current.split(/\r?\n/).some((line) => line.trim() === importLine);
  if (hasImport) return current;
  const ending = lineEndingOf(current);
  const gap = current === "" || current.endsWith(NEWLINE) ? "" : ending;
  return `${current}${gap}${importLine}${ending}`;
}

async function checkText(
  root: string,
  path: string,
  edit: (text: string) => string | undefined,
  isCreated: boolean,
): Promise<Checked> {
  const current = await readCurrent(absolute(root, path));
  if (current.kind === "blocked") return { actions: [], blocked: [path] };
  if (current.kind === "absent" && !isCreated) return NOTHING;
  const text = current.kind === "absent" ? "" : decode(current.bytes);
  const next = text === undefined ? undefined : edit(text);
  if (next === undefined) return { actions: [], blocked: [path] };
  return { actions: [{ path, text: next, isWrite: next !== text }], blocked: [] };
}

function targetPaths(input: InstallWrites): string[] {
  const skillPaths = input.skills.flatMap((s) => [...s.files.map((f) => f.path), s.manifest.path]);
  const pointerPaths = input.pointer === undefined ? [] : [input.pointer.path];
  const filePaths = (input.files ?? []).map((file) => file.path);
  const settingsPaths = input.settings === undefined ? [] : [input.settings.path];
  return [...skillPaths, AGENTS_FILE, ...pointerPaths, ...filePaths, ...settingsPaths];
}

/** A repo-relative `/` path that stays under `root`: no absolute, empty, `.` or `..` segment. */
function isInsideRoot(root: string, path: string): boolean {
  const segments = path.split("/");
  const isPlain = segments.every((s) => s !== "" && s !== "." && s !== ".." && !s.includes("\\"));
  if (!isPlain || isAbsolute(path)) return false;
  const rel = relative(resolve(root), resolve(root, ...segments));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function firstSymlink(root: string, paths: readonly string[]): Promise<string | undefined> {
  for (const path of paths) {
    const link = await findSymlinkBelow(root, absolute(root, path));
    if (link !== undefined) return link;
  }
  return undefined;
}

const manifestRank = (path: string): number => (path.endsWith(MANIFEST_FILE) ? 1 : 0);

async function writeAll(root: string, actions: readonly Action[]): Promise<void> {
  // Skill files first, manifests after, so an interrupted run leaves files the old manifest
  // still vouches for.
  const ordered = actions
    .filter((action) => action.isWrite)
    .sort((a, b) => manifestRank(a.path) - manifestRank(b.path) || compareText(a.path, b.path));
  for (const action of ordered) {
    const abs = absolute(root, action.path);
    await ensureDirInside(root, dirname(abs));
    await writeFileAtomic(abs, action.text);
  }
}

async function check(root: string, input: InstallWrites): Promise<Checked> {
  const skills = await Promise.all(input.skills.map((skill) => checkSkill(root, skill)));
  const agents = await checkText(root, AGENTS_FILE, (t) => withBlock(t, input.agentsBlock), true);
  const { pointer, settings } = input;
  const pointed =
    pointer === undefined
      ? NOTHING
      : await checkText(root, pointer.path, (t) => withImport(t, pointer.line), false);
  const files = await Promise.all(
    (input.files ?? []).map((file) => checkOwned(root, file, undefined)),
  );
  const set =
    settings === undefined ? NOTHING : await checkText(root, settings.path, settings.edit, true);
  return merge([...skills, agents, pointed, ...files, set]);
}

function refusalReason(input: InstallWrites, blocked: readonly string[]): string {
  const path = input.settings?.path;
  return path !== undefined && blocked.includes(path)
    ? `${REFUSAL_REASON}, ${SETTINGS_REASON}`
    : REFUSAL_REASON;
}

/**
 * Installs `input` under `root`. Refuses (writing nothing) when a path goes through a symlink,
 * or when a file Continuum did not write, or that was changed by hand, would be replaced.
 */
export async function applyInstall(root: string, input: InstallWrites): Promise<InstallOutcome> {
  const targets = targetPaths(input);
  const outside = targets.find((path) => !isInsideRoot(root, path));
  if (outside !== undefined) {
    return { kind: "unsafe", message: `${JSON.stringify(outside)} is outside the repository` };
  }
  const link = await firstSymlink(root, targets);
  if (link !== undefined) return { kind: "unsafe", message: `${link} is a symlink` };
  const checked = await check(root, input);
  if (checked.blocked.length > 0) {
    const files = [...checked.blocked].sort(compareText);
    return { kind: "user-content", files, reason: refusalReason(input, files) };
  }
  try {
    await writeAll(root, checked.actions);
  } catch (error) {
    if (error instanceof UnsafePathError) return { kind: "unsafe", message: error.message };
    throw error;
  }
  const names = (isWrite: boolean): string[] =>
    checked.actions
      .filter((action) => action.isWrite === isWrite)
      .map((action) => action.path)
      .sort(compareText);
  return { kind: "done", written: names(true), unchanged: names(false) };
}
