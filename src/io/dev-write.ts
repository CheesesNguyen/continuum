import { join } from "node:path";
import type { DevPlan } from "../schemas/dev-plan.ts";
import type { Escalation } from "../schemas/escalation.ts";
import type { WorkflowState } from "../schemas/workflow-state.ts";
import {
  ensureDirInside,
  findSymlinkBelow,
  UnsafePathError,
  writeFileAtomic,
} from "./atomic-write.ts";
import { devDir, escalationsDir, repoRelative, stateDir } from "./layout.ts";
import { serialiseState } from "./state.ts";
import { stringifyYaml } from "./yaml.ts";

// What the DEV Workflow commands (`dev start`, `dev plan`, `dev resume`) write: `state/dev.yaml`,
// `dev/plan.yaml` and an answered Escalation. Every write goes only inside the repo root and
// never through a symlink at any level of the path, the file itself included
// (`UnsafePathError`); the file is replaced atomically.

const DEV_STATE_FILE = "dev.yaml";
const PLAN_FILE = "plan.yaml";

/** Where the DEV state of `feature` lives, relative to the repo root with `/` separators. */
export const devStateFile = (feature: string): string =>
  `.continuum/features/${feature}/state/${DEV_STATE_FILE}`;

async function writeInside(root: string, path: string, dir: string, text: string): Promise<string> {
  await ensureDirInside(root, dir);
  const link = await findSymlinkBelow(root, path);
  if (link !== undefined) throw new UnsafePathError("symlink", link);
  await writeFileAtomic(path, text);
  return repoRelative(root, path);
}

/** Writes `state/dev.yaml` of `feature`; returns the repo-relative file. */
export function writeDevState(
  root: string,
  feature: string,
  state: WorkflowState,
): Promise<string> {
  const dir = stateDir(root, feature);
  return writeInside(root, join(dir, DEV_STATE_FILE), dir, serialiseState(state));
}

/** Writes `dev/plan.yaml` of `feature`; returns the repo-relative file. */
export function writeDevPlan(root: string, feature: string, plan: DevPlan): Promise<string> {
  const dir = devDir(root, feature);
  return writeInside(root, join(dir, PLAN_FILE), dir, stringifyYaml(plan));
}

/** Rewrites `escalations/<id>.yaml` with `escalation` (`dev resume` marks it answered). */
export function writeEscalation(
  root: string,
  feature: string,
  escalation: Escalation,
): Promise<string> {
  const dir = escalationsDir(root, feature);
  return writeInside(root, join(dir, `${escalation.id}.yaml`), dir, stringifyYaml(escalation));
}
