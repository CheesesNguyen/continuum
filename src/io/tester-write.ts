import { join } from "node:path";
import type { Defect } from "../schemas/defect.ts";
import type { TestSpec } from "../schemas/test-spec.ts";
import type { WorkflowState } from "../schemas/workflow-state.ts";
import {
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
  writeFileAtomic,
} from "./atomic-write.ts";
import { defectsDir, featureDir, repoRelative, stateDir, testSpecPath } from "./layout.ts";
import { serialiseState } from "./state.ts";
import { stringifyYaml } from "./yaml.ts";

// What the Tester Workflow commands (`tester start`, `tester step`, `tester spec`) write:
// `state/tester.yaml`, `test-spec.yaml` and closed `wrong-test` Defects. Every write goes only
// inside the repo root and never through a symlink at any level of the path, the file itself
// included (`UnsafePathError`); the file is replaced atomically.

const TESTER_STATE_FILE = "tester.yaml";

/** Where the Tester state of `feature` lives, relative to the repo root with `/` separators. */
export const testerStateFile = (feature: string): string =>
  `.continuum/features/${feature}/state/${TESTER_STATE_FILE}`;

async function writeInside(root: string, path: string, dir: string, text: string): Promise<string> {
  await ensureDirInside(root, dir);
  const link = await findSymlinkBelow(root, path);
  if (link !== undefined) throw new UnsafePathError("symlink", link);
  await writeFileAtomic(path, text);
  return repoRelative(root, path);
}

/** Writes `state/tester.yaml` of `feature`; returns the repo-relative file. */
export function writeTesterState(
  root: string,
  feature: string,
  state: WorkflowState,
): Promise<string> {
  const dir = stateDir(root, feature);
  return writeInside(root, join(dir, TESTER_STATE_FILE), dir, serialiseState(state));
}

/** Writes `test-spec.yaml` of `feature`; returns the repo-relative file. */
export function writeTestSpec(root: string, feature: string, spec: TestSpec): Promise<string> {
  const dir = featureDir(root, feature);
  return writeInside(root, testSpecPath(root, feature), dir, stringifyYaml(spec));
}

/** Rewrites `defects/<id>.yaml` of `feature` (e.g. closing a `wrong-test` Defect); returns repo-relative path. */
export function writeDefect(root: string, feature: string, defect: Defect): Promise<string> {
  const dir = defectsDir(root, feature);
  return writeInside(root, join(dir, `${defect.id}.yaml`), dir, stringifyYaml(defect));
}
