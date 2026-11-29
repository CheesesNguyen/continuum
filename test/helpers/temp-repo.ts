import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { z } from "zod";
import { loadYaml, stringifyYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import { Decision } from "../../src/schemas/decision.ts";
import { buildVersion } from "../../src/version/publish.ts";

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

const SYNTHETIC_PUBLISHED_AT = new Date("2026-11-29T15:00:00Z");
const SIGNOFF_FILE = "signoffs/business-owner--v2.yaml";

async function readSynthetic<T>(file: string, schema: z.ZodType<T>): Promise<T> {
  const loaded = loadYaml(await readFile(join(SYNTHETIC_DIR, file), "utf8"), schema, file);
  if (!loaded.ok) throw new Error(`synthetic fixture ${file} does not load`);
  return loaded.value;
}

function published(
  input: Omit<Parameters<typeof buildVersion>[0], "readiness" | "now">,
): ContractVersion {
  const built = buildVersion({
    ...input,
    readiness: { passed: false, findings: 0 },
    now: SYNTHETIC_PUBLISHED_AT,
  });
  if ("refused" in built) throw new Error("synthetic versions must differ");
  return built;
}

const CLASSIFIED_AC = "REQ-002.AC-01";
const RESPONSE_BEFORE_DECISION = "reject a reset link older than 60 minutes";

/** The synthetic Contract as it read before its Decision: REQ-002.AC-01 had another response. */
function beforeDecision(contract: Contract): Contract {
  return {
    ...contract,
    requirements: contract.requirements.map((requirement) => ({
      ...requirement,
      acceptanceCriteria: requirement.acceptanceCriteria.map((ac) =>
        ac.id === CLASSIFIED_AC ? { ...ac, response: RESPONSE_BEFORE_DECISION } : ac,
      ),
    })),
  };
}

/**
 * The published history the synthetic Sign-off record refers to, computed rather than copied
 * so the hashes are real: v1 is the draft before its Decision, v2 the draft with it (so the
 * draft equals v2). v1's REQ-002.AC-01 has another response, so v1 → v2 really modifies the
 * item the Decision classifies (`classification/item-not-in-diff` stays quiet). Returns both
 * versions as file name → YAML text.
 */
async function syntheticVersions(): Promise<Readonly<Record<string, string>>> {
  const contract = await readSynthetic("minimal-valid.yaml", Contract);
  const decision = await readSynthetic("decisions/DEC-20261129-7f3a.yaml", Decision);
  const v1 = published({ contract: beforeDecision(contract), decisions: [], history: [] });
  const v2 = published({ contract, decisions: [decision], history: [v1] });
  return { "versions/v1.yaml": stringifyYaml(v1), "versions/v2.yaml": stringifyYaml(v2) };
}

/** Lays the valid synthetic fixtures out as `.continuum/features/password-reset/`, with v1, v2. */
export async function copySyntheticFeature(root: string): Promise<void> {
  const target = join(root, ".continuum", "features", SYNTHETIC_FEATURE);
  for (const [to, from] of Object.entries(SYNTHETIC_FILES)) {
    const path = join(target, ...to.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await cp(join(SYNTHETIC_DIR, ...from.split("/")), path);
  }
  const versions = await syntheticVersions();
  await writeRepoFiles(target, versions);
  // Bind the Sign-off record to the computed v2: its fixture hash is only a placeholder.
  const v2Hash = /^contentHash: (\S+)$/m.exec(versions["versions/v2.yaml"] ?? "")?.[1] ?? "";
  const signoff = await readFile(join(target, SIGNOFF_FILE), "utf8");
  await writeFile(
    join(target, SIGNOFF_FILE),
    signoff.replace(/^contentHash: \S+$/m, `contentHash: ${v2Hash}`),
    "utf8",
  );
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
