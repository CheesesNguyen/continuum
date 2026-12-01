import { join, sep } from "node:path";
import type { ReviewState } from "../schemas/review-state.ts";
import {
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
  writeFileAtomic,
} from "./atomic-write.ts";
import { repoRelative, reviewStatePath, stateDir, workDir } from "./layout.ts";
import { createPlain, lstatOrUndefined } from "./plain-file.ts";
import { ensureWorkDir } from "./work-dir.ts";
import { stringifyYaml } from "./yaml.ts";

// The files `review publish` and `review record` write (P4-11).
// - The page body at `.continuum/.work/review/page-body.xhtml` (W0-3, SPIKES F2): inside the
//   working tree, because mcp-atlassian confines `content_file` to its files root and the git
//   dir of a linked worktree lies outside it. The D36 refusals hold: the work folder's checks
//   (no symlink, no non-plain known file, nothing tracked) run first, then the review folder
//   and the file itself must not be links or non-plain files; the file is created with
//   O_NOFOLLOW. The path handed to the agent is absolute, with `/` separators.
// - `state/review.yaml`, atomically, only inside the repo and never through a symlink.

const REVIEW_DIR = "review";
const BODY_FILE = "page-body.xhtml";

export type PageBodyResult =
  | { readonly kind: "written"; readonly path: string }
  | { readonly kind: "unsafe"; readonly message: string };

const unsafe = (message: string): PageBodyResult => ({ kind: "unsafe", message });
const linkMessage = (name: string): string =>
  `${name} is a symlink; the page body never goes through one`;

const toSlashes = (path: string): string => path.split(sep).join("/");

/** Why the review folder or the body file cannot be written, or undefined. */
async function pathProblem(root: string, dir: string, path: string): Promise<string | undefined> {
  const link = await findSymlinkBelow(root, path);
  if (link !== undefined) return linkMessage(repoRelative(root, link));
  const folder = await lstatOrUndefined(dir);
  if (folder !== undefined && !folder.isDirectory()) {
    return `${repoRelative(root, dir)} is not a folder; the page body needs a folder there`;
  }
  const file = await lstatOrUndefined(path);
  if (file !== undefined && !file.isFile()) {
    return `${repoRelative(root, path)} is not a plain file (a symlink, folder or special file)`;
  }
  return undefined;
}

/**
 * Writes the page body for the review plan's `content_file`, replacing an earlier plain file.
 * Returns its absolute path with `/` separators, or why nothing was written.
 */
export async function writePageBody(root: string, body: string): Promise<PageBodyResult> {
  const work = await ensureWorkDir(root);
  if (work.kind === "unsafe") return unsafe(work.message);
  const dir = join(workDir(root), REVIEW_DIR);
  const path = join(dir, BODY_FILE);
  const problem = await pathProblem(root, dir, path);
  if (problem !== undefined) return unsafe(problem);
  try {
    await ensureDirInside(root, dir);
    await createPlain(path, body);
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return unsafe(linkMessage(repoRelative(root, error.path)));
  }
  return { kind: "written", path: toSlashes(path) };
}

/**
 * Writes `state/review.yaml` of the state's feature atomically, only inside `root` and never
 * through a symlink (`UnsafePathError`). Returns the repo-relative file written.
 */
export async function writeReviewState(root: string, state: ReviewState): Promise<string> {
  await ensureDirInside(root, stateDir(root, state.feature));
  const path = reviewStatePath(root, state.feature);
  await writeFileAtomic(path, stringifyYaml(state));
  return repoRelative(root, path);
}
