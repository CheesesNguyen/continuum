import { join } from "node:path";
import { ensureDirInside, findSymlinkBelow, UnsafePathError } from "./atomic-write.ts";
import { createPlain, lstatOrUndefined, readPlain } from "./plain-file.ts";

// Writes the derived Kiro spec `.kiro/specs/<feature>/requirements.md` (Phase 3, P3-06). It reads
// only the file it is about to replace, and never `design.md` or `tasks.md`. Nothing is created
// through a symlink or outside the repo; anything but a plain file on the path is refused.

const SPECS_DIR = [".kiro", "specs"] as const;
const SPEC_FILE = "requirements.md";

/** Repo-relative path of a feature's spec file, with `/` separators. */
export const specRelativePath = (feature: string): string =>
  [...SPECS_DIR, feature, SPEC_FILE].join("/");

/** Something other than a plain file (a folder, a FIFO, …) where the spec file belongs. */
class NotAFileError extends UnsafePathError {
  constructor(path: string) {
    super("symlink", path);
    this.message = `${path} is not a plain file`;
  }
}

/**
 * The existing spec text, or undefined when absent. Throws `UnsafePathError` when `.kiro`,
 * `specs`, `<feature>` or the file itself is a symlink (checked before anything is opened, so
 * nothing outside the repo is read), and when the file is not a plain file.
 */
export async function readSpec(root: string, feature: string): Promise<string | undefined> {
  const path = join(root, ...specRelativePath(feature).split("/"));
  const link = await findSymlinkBelow(root, path);
  if (link !== undefined) throw new UnsafePathError("symlink", link);
  const entry = await lstatOrUndefined(path);
  if (entry === undefined) return undefined;
  if (!entry.isFile()) throw new NotAFileError(path);
  return readPlain(path);
}

/** Writes `text` as the feature's spec file, replacing a plain file. Throws `UnsafePathError`. */
export async function writeSpec(root: string, feature: string, text: string): Promise<void> {
  const path = join(root, ...specRelativePath(feature).split("/"));
  await ensureDirInside(root, join(path, ".."));
  await createPlain(path, text);
}
