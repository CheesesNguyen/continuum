import { join } from "node:path";
import { SUPPORTED_SCHEMA_VERSION } from "../schemas/common.ts";
import type { GateResult } from "../schemas/workflow-state.ts";
import { WorkflowState } from "../schemas/workflow-state.ts";
import { ensureDirInside, writeFileAtomic } from "./atomic-write.ts";
import { repoRelative, stateDir } from "./layout.ts";
import type { LoadResult } from "./yaml.ts";
import { loadYaml, stringifyYaml } from "./yaml.ts";

// Reading and writing Workflow state (`state/<role>.yaml`). State is plain repo data, so a
// Host Switch loses nothing (CTRT-09). Only the BA Workflow writes state: `start` and `step`
// set its Step, `publish` moves it to publish and appends the Readiness result (F1).

const BA_STATE_FILE = "ba.yaml";
const BA_ROLE = "BA";
const BA_WORKFLOW = "ba";
const PUBLISH_STEP = "publish";

/** Where the BA state of `feature` lives, relative to the repo root with `/` separators. */
export const baStateFile = (feature: string): string =>
  `.continuum/features/${feature}/state/${BA_STATE_FILE}`;

/** The BA state of a feature that has none yet, at `step` (publish by default): no Gate has run. */
export function newBaState(feature: string, step: string = PUBLISH_STEP): WorkflowState {
  return {
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    role: BA_ROLE,
    feature,
    workflow: BA_WORKFLOW,
    currentStep: step,
    gateResults: [],
  };
}

export function parseState(text: string, file: string): LoadResult<WorkflowState> {
  return loadYaml(text, WorkflowState, file);
}

export const serialiseState = (state: WorkflowState): string => stringifyYaml(state);

/** A copy of `state` with `result` after every earlier entry; `state` is not changed. */
export function appendGateResult(state: WorkflowState, result: GateResult): WorkflowState {
  return { ...state, gateResults: [...state.gateResults, result] };
}

/** A copy of `state` at Step `to`, with `result` appended when there is one. */
export function moveStep(state: WorkflowState, to: string, result?: GateResult): WorkflowState {
  const moved = { ...state, currentStep: to };
  return result === undefined ? moved : appendGateResult(moved, result);
}

/**
 * Creates the state folder of `feature` only inside `root` and never through a symlink
 * (`UnsafePathError`). `publish` calls it before writing a version, so a later state write can
 * only fail on I/O and a Gate result is never lost.
 */
export async function ensureStateDir(root: string, feature: string): Promise<void> {
  await ensureDirInside(root, stateDir(root, feature));
}

/**
 * Writes `state` as `state/ba.yaml` of `feature` atomically, only inside `root` and never
 * through a symlink (`UnsafePathError`). Returns the repo-relative file written.
 */
export async function writeBaState(
  root: string,
  feature: string,
  state: WorkflowState,
): Promise<string> {
  await ensureStateDir(root, feature);
  const path = join(stateDir(root, feature), BA_STATE_FILE);
  await writeFileAtomic(path, serialiseState(state));
  return repoRelative(root, path);
}

/**
 * Moves the BA state (`existing`, or a new one) to publish, appends `result` and writes
 * `state/ba.yaml` (`writeBaState`). Returns the repo-relative file written.
 */
export async function recordGateResult(
  root: string,
  feature: string,
  existing: WorkflowState | undefined,
  result: GateResult,
): Promise<string> {
  const next = moveStep(existing ?? newBaState(feature), PUBLISH_STEP, result);
  return writeBaState(root, feature, next);
}
