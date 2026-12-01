import { mkdir } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";
import { UnsafePathError } from "./atomic-write.ts";
import { errorCode } from "./listing.ts";
import { createPlain, lstatOrUndefined } from "./plain-file.ts";

// The publish plan's message files (D36, amended): `<gitdir>/continuum/commit-message.txt` and
// `pr-body.md`. A checkout writes only the work tree, never inside the git dir, so the plan's
// `git switch ba/<feature>` cannot replace them with a link tracked on that branch. The agent
// never writes here (a Host Agent's sandbox refuses agent writes under `.git/`); the CLI, an ordinary
// process, writes them itself before it emits the plan.

const MESSAGE_DIR = "continuum";
const NOT_PLAIN = "(a symlink, folder or special file); message files must be plain files";

const toPosix = (path: string): string => path.split(sep).join("/");
const linkMessage = (name: string) => `${name} is a symlink; message files never go through one`;
const folderMessage = (name: string) =>
  `${name} is not a folder; message files need a folder there`;

/**
 * The git dir and its `continuum/` folder, in that order: neither may be a symlink nor
 * anything but a folder. A missing git dir is fine (a folder that is not a git repo yet: the
 * plan's git steps will fail on their own); it is then created. Names as given.
 */
async function folderProblem(gitDir: string, gitDirName: string): Promise<string | undefined> {
  const gitDirEntry = await lstatOrUndefined(gitDir);
  if (gitDirEntry?.isSymbolicLink() === true) return linkMessage(gitDirName);
  if (gitDirEntry !== undefined && !gitDirEntry.isDirectory()) return folderMessage(gitDirName);
  const name = `${gitDirName}/${MESSAGE_DIR}`;
  const entry = await lstatOrUndefined(join(gitDir, MESSAGE_DIR));
  if (entry?.isSymbolicLink() === true) return linkMessage(name);
  if (entry !== undefined && !entry.isDirectory()) return folderMessage(name);
  return undefined;
}

/**
 * Creates `<gitdir>/continuum/` (and a missing git dir, never more); an existing folder is
 * fine. Its parents were checked just before; `createPlain` refuses a link swapped in after.
 */
async function ensureFolder(dir: string): Promise<void> {
  for (const folder of [dirname(dir), dir]) {
    try {
      await mkdir(folder);
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error;
    }
  }
}

/**
 * Writes one message file. `relative` is the plan's path, relative to `root` with `/`
 * separators: `<gitdir>/continuum/<name>`. Returns why it was refused, or undefined when
 * written: never through a link, never into something that is not a folder.
 */
export async function writeMessageFile(
  root: string,
  relative: string,
  text: string,
): Promise<string | undefined> {
  const path = resolve(root, ...relative.split("/"));
  const messageDir = dirname(path);
  const gitDirName = toPosix(dirname(dirname(relative)));
  const problem = await folderProblem(dirname(messageDir), gitDirName);
  if (problem !== undefined) return problem;
  const entry = await lstatOrUndefined(path);
  if (entry !== undefined && !entry.isFile()) return `${relative} is not a plain file ${NOT_PLAIN}`;
  try {
    await ensureFolder(messageDir);
    await createPlain(path, text);
    return undefined;
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    return linkMessage(relative);
  }
}
