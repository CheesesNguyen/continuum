import { randomBytes } from "node:crypto";
import { link, lstat, mkdir, open, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { configPath, contractPath, repoRelative } from "../../io/layout.ts";
import { findRepoRoot } from "../../io/repo.ts";
import { stringifyYaml } from "../../io/yaml.ts";
import { SUPPORTED_SCHEMA_VERSION } from "../../schemas/common.ts";
import type { Language } from "../../schemas/common.ts";
import { FeatureId } from "../../schemas/common.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { repoProblem } from "../output.ts";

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
const TEMP_SUFFIX_BYTES = 6;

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

async function writeTemp(path: string, text: string): Promise<void> {
  const handle = await open(path, "wx");
  try {
    await handle.writeFile(text, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Creates `path` holding `text`, never replacing a file: the text goes to a sibling temp file,
 * which is then hard-linked to `path` (fails if `path` exists) and removed. Returns false when
 * `path` already existed. Parent folders are created.
 */
export async function createFileExclusive(path: string, text: string): Promise<boolean> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const suffix = randomBytes(TEMP_SUFFIX_BYTES).toString("hex");
  const temp = join(dir, `.${basename(path)}.${suffix}.tmp`);
  try {
    await writeTemp(temp, text);
    await link(temp, path);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  } finally {
    await rm(temp, { force: true });
  }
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

async function writeAll(root: string, files: readonly PlannedFile[], context: CliContext) {
  for (const file of files) {
    const name = repoRelative(root, file.path);
    if (!(await createFileExclusive(file.path, file.text))) {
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
    context.writeErr(`continuum: ${invalid}\n`);
    return EXIT_USAGE;
  }
  const search = await findRepoRoot(context.cwd);
  if (search.kind === "not-a-directory") {
    context.writeErr(`continuum: ${repoProblem(search).message}\n`);
    return EXIT_USAGE;
  }
  const root = search.kind === "found" ? search.root : (search.gitRoot ?? context.cwd);
  const files = await planFiles(root, options);
  const taken = await firstExisting(files);
  if (taken !== undefined) {
    const name = repoRelative(root, taken.path);
    context.writeErr(`continuum: ${name} already exists; init never overwrites files\n`);
    return EXIT_USAGE;
  }
  return writeAll(root, files, context);
}
