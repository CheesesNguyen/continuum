import { lstat } from "node:fs/promises";
import { dirname } from "node:path";
import { createFileExclusive, findSymlinkBelow, UnsafePathError } from "../../io/atomic-write.ts";
import { configPath, contractPath, repoRelative } from "../../io/layout.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import { SUPPORTED_SCHEMA_VERSION } from "../../schemas/common.ts";
import type { Language } from "../../schemas/common.ts";
import { FeatureId } from "../../schemas/common.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { escapeControls, repoProblem } from "../output.ts";

// `continuum init [--language vi|en] [--feature <id>]`: creates `.continuum/config.yaml` and,
// with `--feature`, a Contract skeleton. Never overwrites a file and creates no empty folders.
// Inside an initialised repo, `--feature` alone adds a feature and leaves config.yaml as it is.
// The repo root is the nearest `.continuum/` inside the current git repository, else the git
// root, else the current folder.

export interface InitOptions {
  readonly language?: Language;
  readonly feature?: string;
}

const DEFAULT_LANGUAGE: Language = "vi";

interface PlannedFile {
  readonly path: string;
  readonly text: string;
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (errorCode(error) === "ENOENT") return false;
    throw error;
  }
}

function errorCode(error: unknown): unknown {
  return error instanceof Error && "code" in error ? error.code : undefined;
}

function configText(language: Language): string {
  return stringifyYaml({ schemaVersion: SUPPORTED_SCHEMA_VERSION, language });
}

function contractSkeleton(id: string): string {
  return stringifyYaml({
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    feature: { id, title: id },
    requirements: [],
    messages: [],
    supportingMaterial: [],
    openQuestions: [],
  });
}

/** The files to create; config.yaml is skipped only when adding a feature to an existing repo. */
async function planFiles(root: string, options: InitOptions): Promise<PlannedFile[]> {
  const config = configPath(root);
  const isAddingFeature = options.feature !== undefined && options.language === undefined;
  const keepConfig = isAddingFeature && (await exists(config));
  const files: PlannedFile[] = keepConfig
    ? []
    : [{ path: config, text: configText(options.language ?? DEFAULT_LANGUAGE) }];
  if (options.feature === undefined) return files;
  const contract = {
    path: contractPath(root, options.feature),
    text: contractSkeleton(options.feature),
  };
  return [...files, contract];
}

async function firstExisting(files: readonly PlannedFile[]): Promise<PlannedFile | undefined> {
  for (const file of files) {
    if (await exists(file.path)) return file;
  }
  return undefined;
}

function invalidFeature(feature: string | undefined): string | undefined {
  if (feature === undefined) return undefined;
  const parsed = FeatureId.safeParse(feature);
  if (parsed.success) return undefined;
  return `invalid feature ID "${feature}": ${parsed.error.issues[0]?.message ?? "invalid"}`;
}

/** The first symlink below `root` on the way to any planned file's folder. */
async function firstSymlink(root: string, files: readonly PlannedFile[]) {
  for (const file of files) {
    const link = await findSymlinkBelow(root, dirname(file.path));
    if (link !== undefined) return link;
  }
  return undefined;
}

function symlinkRefusal(root: string, path: string, context: CliContext): number {
  const name = repoRelative(root, path);
  const message = `${name} is a symlink; init never writes through symlinks`;
  context.writeErr(`continuum: ${escapeControls(message)}\n`);
  return EXIT_USAGE;
}

async function writeOne(root: string, file: PlannedFile): Promise<boolean | UnsafePathError> {
  try {
    return await createFileExclusive(root, file.path, file.text);
  } catch (error) {
    if (error instanceof UnsafePathError) return error;
    throw error;
  }
}

async function writeAll(root: string, files: readonly PlannedFile[], context: CliContext) {
  for (const file of files) {
    const name = repoRelative(root, file.path);
    const written = await writeOne(root, file);
    if (written instanceof UnsafePathError) {
      context.writeErr(`continuum: ${escapeControls(written.message)}; init never writes there\n`);
      return EXIT_USAGE;
    }
    if (!written) {
      context.writeErr(`continuum: ${name} already exists; init never overwrites files\n`);
      return EXIT_USAGE;
    }
    context.writeOut(`created ${name}\n`);
  }
  return EXIT_OK;
}

export async function runInit(options: InitOptions, context: CliContext): Promise<number> {
  const invalid = invalidFeature(options.feature);
  if (invalid !== undefined) {
    context.writeErr(`continuum: ${escapeControls(invalid)}\n`);
    return EXIT_USAGE;
  }
  const search = await findRepoRoot(context.cwd);
  if (search.kind === "not-a-directory") {
    context.writeErr(`continuum: ${escapeControls(repoProblem(search).message)}\n`);
    return EXIT_USAGE;
  }
  const root = search.kind === "found" ? search.root : (search.gitRoot ?? context.cwd);
  const files = await planFiles(root, options);
  const link = await firstSymlink(root, files);
  if (link !== undefined) return symlinkRefusal(root, link, context);
  const taken = await firstExisting(files);
  if (taken !== undefined) {
    const name = repoRelative(root, taken.path);
    context.writeErr(`continuum: ${name} already exists; init never overwrites files\n`);
    return EXIT_USAGE;
  }
  return writeAll(root, files, context);
}
