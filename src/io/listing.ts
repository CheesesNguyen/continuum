import type { Dirent } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { LocatedError } from "./errors.ts";
import { findSymlinkBelow } from "./atomic-write.ts";
import { repoRelative } from "./layout.ts";

// Listing folders under `.continuum/` and the shared error vocabulary of the loader: which read
// errors are the user's problem, how a file that is not read is reported, and a bounded map so a
// large repo never runs out of file handles. Symlinks are reported, never followed.

/** A load problem: a `LocatedError`, a file that cannot be read, or one that is not read. */
export type RepoError = Omit<LocatedError, "code"> & {
  readonly code: LocatedError["code"] | "file-unreadable" | "file-ignored";
};

const YAML_EXTENSION = ".yaml";
const YAML_LIKE = /\.ya?ml$/i;
/** Read errors that describe the user's file rather than the machine. */
const USER_FILE_ERRORS: ReadonlySet<string> = new Set(["EACCES", "EPERM", "EISDIR", "ENOTDIR"]);
export const SYMLINK_MESSAGE = "symlinks are not followed";

export function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function errorCode(error: unknown): string | undefined {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  return typeof code === "string" ? code : undefined;
}

/** `absent` for ENOENT, `user` for a problem with the file itself; anything else is rethrown. */
export function classify(error: unknown): "absent" | "user" {
  const code = errorCode(error);
  if (code === "ENOENT") return "absent";
  if (code !== undefined && USER_FILE_ERRORS.has(code)) return "user";
  throw error;
}

export function fileError(file: string, code: RepoError["code"], message: string): RepoError {
  return { file, line: 1, column: 1, path: "", message, code };
}

export function unreadable(file: string, error: unknown): RepoError {
  return fileError(file, "file-unreadable", `cannot read (${errorCode(error) ?? "unknown"})`);
}

/** Runs `fn` over `items` with at most `limit` calls pending; results keep the input order. */
export async function mapLimited<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await fn(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export interface Listing {
  readonly files: readonly string[];
  readonly dirs: readonly string[];
  readonly errors: readonly RepoError[];
}

const EMPTY_LISTING: Listing = { files: [], dirs: [], errors: [] };

function listingOf(root: string, dir: string, entries: readonly Dirent[]): Listing {
  const sorted = [...entries].sort((a, b) => compareText(a.name, b.name));
  const at = (entry: Dirent) => repoRelative(root, join(dir, entry.name));
  return {
    files: sorted.filter((entry) => entry.isFile()).map((entry) => entry.name),
    dirs: sorted.filter((entry) => entry.isDirectory()).map((entry) => entry.name),
    errors: sorted
      .filter((entry) => entry.isSymbolicLink())
      .map((entry) => fileError(at(entry), "file-ignored", SYMLINK_MESSAGE)),
  };
}

/** Files and folders directly in `dir`, sorted; a missing folder is empty; symlinks reported. */
export async function listDir(root: string, dir: string): Promise<Listing> {
  const where = repoRelative(root, dir);
  try {
    // A folder above `dir` (`.continuum/`, `review/`) may be a symlink too; report it once, here.
    const link = await findSymlinkBelow(root, dir);
    if (link !== undefined) {
      const message =
        link === dir
          ? SYMLINK_MESSAGE
          : `${repoRelative(root, link)} is a symlink; ${SYMLINK_MESSAGE}`;
      return { ...EMPTY_LISTING, errors: [fileError(where, "file-ignored", message)] };
    }
    return listingOf(root, dir, await readdir(dir, { withFileTypes: true }));
  } catch (error) {
    if (classify(error) === "absent") return EMPTY_LISTING;
    return { ...EMPTY_LISTING, errors: [unreadable(where, error)] };
  }
}

/** `.yaml` files are read; `.yml` and other-case extensions are reported; the rest is ignored. */
export function yamlFilesOf(root: string, dir: string, listing: Listing) {
  const misnamed = listing.files.filter(
    (name) => YAML_LIKE.test(name) && !name.endsWith(YAML_EXTENSION),
  );
  const ignored = misnamed.map((name) => {
    const message = `only files ending in .yaml are read; rename it to ${name.replace(YAML_LIKE, YAML_EXTENSION)}`;
    return fileError(repoRelative(root, join(dir, name)), "file-ignored", message);
  });
  return {
    paths: listing.files
      .filter((name) => name.endsWith(YAML_EXTENSION))
      .map((name) => join(dir, name)),
    errors: [...listing.errors, ...ignored],
  };
}
