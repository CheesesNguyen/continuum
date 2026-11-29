import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SYNTHETIC_DIR = fileURLToPath(new URL("../fixtures/synthetic/", import.meta.url));

/** The feature of the synthetic fixtures, which have one valid file of every format. */
export const SYNTHETIC_FEATURE = "password-reset";

/** Path inside the feature folder → synthetic fixture it is copied from. */
const SYNTHETIC_FILES: Readonly<Record<string, string>> = {
  "contract.yaml": "minimal-valid.yaml",
  "decisions/DEC-20261129-7f3a.yaml": "decisions/DEC-20261129-7f3a.yaml",
  "escalations/ESC-20261129-a1b2.yaml": "escalations/ESC-20261129-a1b2.yaml",
  "defects/DEF-20261129-c3d4.yaml": "defects/DEF-20261129-c3d4.yaml",
  "signoffs/business-owner--v2.yaml": "signoffs/business-owner--v2.yaml",
  "state/dev.yaml": "state/dev.yaml",
  "test-spec.yaml": "test-specs/test-spec.yaml",
};

/** Lays the valid synthetic fixtures out as `.continuum/features/password-reset/`. */
export async function copySyntheticFeature(root: string): Promise<void> {
  const target = join(root, ".continuum", "features", SYNTHETIC_FEATURE);
  for (const [to, from] of Object.entries(SYNTHETIC_FILES)) {
    const path = join(target, ...to.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await cp(join(SYNTHETIC_DIR, ...from.split("/")), path);
  }
}

/** Repo-relative path (with `/`) → file content. */
export type RepoFiles = Readonly<Record<string, string>>;

export const CONFIG_YAML = "schemaVersion: 1\nlanguage: vi\n";

/** The smallest Contract that parses, for feature `id`. */
export function minimalContractYaml(id: string): string {
  return [
    "schemaVersion: 1",
    "feature:",
    `  id: ${id}`,
    `  title: ${id}`,
    "requirements: []",
    "messages: []",
    "supportingMaterial: []",
    "openQuestions: []",
    "",
  ].join("\n");
}

export async function writeRepoFiles(root: string, files: RepoFiles): Promise<void> {
  for (const [relative, text] of Object.entries(files)) {
    const path = join(root, ...relative.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, text, "utf8");
  }
}

/** Copies a fixture's contract (as `contract.yaml`) and its `decisions/` into a feature folder. */
export async function copyFixtureFeature(
  root: string,
  fixtureDir: string,
  featureId: string,
  contractFile = "contract.yaml",
): Promise<void> {
  const target = join(root, ".continuum", "features", featureId);
  await mkdir(target, { recursive: true });
  await cp(join(fixtureDir, contractFile), join(target, "contract.yaml"));
  const decisions = join(fixtureDir, "decisions");
  if (existsSync(decisions)) {
    await cp(decisions, join(target, "decisions"), { recursive: true });
  }
}

export interface TempRepos {
  /** Creates an empty temp directory holding `files`; removed by `cleanup`. */
  readonly create: (files?: RepoFiles) => Promise<string>;
  readonly cleanup: () => Promise<void>;
}

/** Temp-repo builder for one test file: call `cleanup` in `afterEach`. */
export function tempRepos(): TempRepos {
  const created: string[] = [];
  return {
    create: async (files = {}) => {
      const root = await mkdtemp(join(tmpdir(), "continuum-repo-"));
      created.push(root);
      await writeRepoFiles(root, files);
      return root;
    },
    cleanup: async () => {
      const roots = created.splice(0);
      await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
    },
  };
}
