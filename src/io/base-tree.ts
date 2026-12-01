import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { Config } from "../schemas/config.ts";
import { continuumDir, repoRelative } from "./layout.ts";
import type { RepoError } from "./listing.ts";
import { classify, errorCode, fileError, SYMLINK_MESSAGE, unreadable } from "./listing.ts";
import type { LoadedFeature, LoadedFile, ReadText } from "./repo.ts";
import { loadRepo } from "./repo.ts";

// Reading a tree for `continuum verify` (P5-11): the base checkout (`--base-dir`, trusted) or the
// pull request head (data). Each file is read once, with O_NOFOLLOW, and the bytes that were
// parsed are the bytes compared, so nothing can change between the check and the use. A symlink
// at the tree root or anywhere under `.continuum/` refuses the whole tree.

export interface Tree {
  readonly root: string;
  readonly config: LoadedFile<Config> | undefined;
  /** The feature folder asked for; undefined when the tree has none. */
  readonly feature: LoadedFeature | undefined;
  /** Version name → the exact text of the feature's `versions/<name>.yaml` that was parsed. */
  readonly versionBytes: ReadonlyMap<string, string>;
  /** Symlinks and every file that did not load; any entry makes the tree unusable. */
  readonly errors: readonly RepoError[];
}

/** No feature folder has an empty name, so `loadRepo` then loads config only. */
const NO_FEATURE = "";
const READ_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW;

async function readNoFollow(path: string): Promise<string> {
  const handle = await open(path, READ_FLAGS);
  try {
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

const linkError = (where: string): RepoError =>
  fileError(where, "file-ignored", `${where} is a symlink; ${SYMLINK_MESSAGE}`);

/** Every symlink at or under `dir`, as errors; a missing folder has none. */
async function symlinksUnder(root: string, dir: string): Promise<RepoError[]> {
  const where = repoRelative(root, dir);
  try {
    if ((await lstat(dir)).isSymbolicLink()) return [linkError(where)];
    const entries = await readdir(dir, { withFileTypes: true });
    const nested = await Promise.all(
      entries
        .filter((entry) => entry.isSymbolicLink() || entry.isDirectory())
        .map((entry) => symlinksUnder(root, join(dir, entry.name))),
    );
    return nested.flat();
  } catch (error) {
    if (classify(error) === "absent") return [];
    return [unreadable(where, error)];
  }
}

/** The tree root must be a folder, not a link to one. */
async function rootProblem(root: string): Promise<RepoError | undefined> {
  try {
    const entry = await lstat(root);
    if (entry.isSymbolicLink()) return linkError(root);
    if (!entry.isDirectory()) return fileError(root, "file-unreadable", `${root} is not a folder`);
    return undefined;
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") {
      return fileError(root, "file-missing", `${root} does not exist`);
    }
    return unreadable(root, error);
  }
}

const EMPTY = { config: undefined, feature: undefined, versionBytes: new Map<string, string>() };

/**
 * Reads `config.yaml` and the feature folder `featureId` (none when undefined) of the tree at
 * `root`, each file once and never through a link. Any symlink at the root or under
 * `.continuum/`, and any file that does not load, is in `errors`.
 */
export async function readTree(root: string, featureId: string | undefined): Promise<Tree> {
  const problem = await rootProblem(root);
  if (problem !== undefined) return { root, ...EMPTY, errors: [problem] };
  const links = await symlinksUnder(root, continuumDir(root));
  if (links.length > 0) return { root, ...EMPTY, errors: links };
  const texts = new Map<string, string>();
  const readText: ReadText = async (path) => {
    const text = await readNoFollow(path);
    texts.set(path, text);
    return text;
  };
  const repo = await loadRepo(root, { feature: featureId ?? NO_FEATURE, readText });
  const feature = repo.features[0];
  const versionBytes = new Map(
    (feature?.versions ?? []).map((v) => [v.value.version, texts.get(join(root, v.file)) ?? ""]),
  );
  return {
    root,
    config: repo.config,
    feature,
    versionBytes,
    errors: [...repo.errors, ...(feature?.errors ?? [])],
  };
}
