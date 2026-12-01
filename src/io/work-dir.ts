import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ensureDirInside, findSymlinkBelow, UnsafePathError } from "./atomic-write.ts";
import { trackedPathsUnder } from "./git-index.ts";
import { repoRelative, workDir } from "./layout.ts";
import { createPlain, lstatOrUndefined, readPlain } from "./plain-file.ts";

// `.continuum/.work/` (D36, amended): where the agent writes Decision drafts, because a Host Agent's sandbox
// refuses every agent write under `.git/`. The publish plan's message files are NOT here any
// more: a branch switch overwrites ignored files, so they live under `<gitdir>/continuum/`
// (src/io/message-files.ts). The folder ignores itself through a `.gitignore` of `*` that the
// CLI always owns. A repo may still commit files here (`git add -f`) or plant symlinks; so
// before any plan or work path is handed out, every known work file must be a plain file and
// nothing under the folder may be tracked by git. Only inside the repo root, never through a
// symlink.

const GITIGNORE = ".gitignore";
/** Ignore everything in the folder, the `.gitignore` itself included. */
export const WORK_GITIGNORE_TEXT = "*\n";
/**
 * Every name the CLI or a skill reads or writes in the folder; each must be a plain file. The
 * old message-file names stay listed: a planted link there is still refused.
 */
const WORK_FILES = [GITIGNORE, "commit-message.txt", "decision-draft.yaml", "pr-body.md"] as const;
const NOT_PLAIN = "(a symlink, folder or special file); working files must be plain files";

export type WorkDirResult =
  | { readonly kind: "ready"; readonly created: readonly string[] }
  | { readonly kind: "unsafe"; readonly message: string };

const symlinkMessage = (name: string) => `${name} is a symlink; working files never go through one`;

/** The folder itself: inside the repo, reached through no symlink, and a folder if it exists. */
async function folderProblem(root: string, dir: string): Promise<string | undefined> {
  const link = await findSymlinkBelow(root, dir);
  if (link !== undefined) return symlinkMessage(repoRelative(root, link));
  const entry = await lstatOrUndefined(dir);
  if (entry !== undefined && !entry.isDirectory()) {
    return `${repoRelative(root, dir)} is not a folder; working files need a folder there`;
  }
  return undefined;
}

/** Each known work file that exists but is not a plain file (symlink, folder, FIFO, …). */
async function filesProblem(root: string, dir: string): Promise<string | undefined> {
  const entries = await Promise.all(WORK_FILES.map((name) => lstatOrUndefined(join(dir, name))));
  const isNotPlain = (i: number) => {
    const entry = entries[i];
    return entry !== undefined && !entry.isFile();
  };
  const bad = WORK_FILES.filter((_, i) => isNotPlain(i))
    .map((name) => repoRelative(root, join(dir, name)))
    .sort();
  if (bad.length === 0) return undefined;
  const verb = bad.length === 1 ? "is not a plain file" : "are not plain files";
  return `${bad.join(", ")} ${verb} ${NOT_PLAIN}`;
}

/** Any path under the folder that git tracks: a DEV must remove it from git. */
async function trackedProblem(root: string, dir: string): Promise<string | undefined> {
  const tracked = await trackedPathsUnder(root, `${repoRelative(root, dir)}/`);
  if (tracked.length === 0) return undefined;
  const [verb, pronoun] = tracked.length === 1 ? ["is", "it"] : ["are", "them"];
  return `${tracked.join(", ")} ${verb} tracked by git; a DEV must remove ${pronoun} from git (the folder must stay untracked)`;
}

/** Why the work folder cannot be used, or undefined: the first of the three checks that fails. */
export async function workDirProblem(root: string): Promise<string | undefined> {
  const dir = workDir(root);
  return (
    (await folderProblem(root, dir)) ??
    (await filesProblem(root, dir)) ??
    (await trackedProblem(root, dir))
  );
}

/**
 * Makes `.continuum/.work/` safe to use: refuses (writing nothing) when the folder is or sits
 * behind a symlink, when a known work file is not a plain file, or when git tracks anything in
 * it; then creates the folder and (re)writes its `.gitignore` to exactly `*`. Returns the
 * repo-relative files created or rewritten.
 */
export async function ensureWorkDir(root: string): Promise<WorkDirResult> {
  const problem = await workDirProblem(root);
  if (problem !== undefined) return { kind: "unsafe", message: problem };
  const dir = workDir(root);
  const path = join(dir, GITIGNORE);
  try {
    await ensureDirInside(root, dir);
    if ((await readPlain(path)) === WORK_GITIGNORE_TEXT) return { kind: "ready", created: [] };
    await createPlain(path, WORK_GITIGNORE_TEXT);
    return { kind: "ready", created: [repoRelative(root, path)] };
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return { kind: "unsafe", message: symlinkMessage(repoRelative(root, error.path)) };
  }
}

/**
 * Why an input file the CLI is asked to read (`decision add --input`) may not be read, or
 * undefined. Only a path inside `.continuum/.work/` is checked: the folder must pass
 * `workDirProblem`, and the file must be a plain file, never a link. Other paths are the
 * user's own files and are read as given.
 */
export async function workInputProblem(root: string, path: string): Promise<string | undefined> {
  const dir = workDir(root);
  const rel = relative(dir, resolve(path));
  const isInside = rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
  if (!isInside) return undefined;
  const problem = await workDirProblem(root);
  if (problem !== undefined) return problem;
  const name = repoRelative(root, resolve(path));
  const link = await findSymlinkBelow(root, resolve(path));
  if (link !== undefined) return symlinkMessage(repoRelative(root, link));
  const entry = await lstatOrUndefined(resolve(path));
  if (entry !== undefined && !entry.isFile()) return `${name} is not a plain file ${NOT_PLAIN}`;
  return undefined;
}
