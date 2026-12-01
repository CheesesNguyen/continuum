import { join, relative, sep } from "node:path";

// The one place that knows the folder and file names under `.continuum/` (GATE 1 layout):
// everything for a feature lives in `.continuum/features/<feature-id>/`. Pure path functions.

export const CONTINUUM_DIR = ".continuum";
const CONFIG_FILE = "config.yaml";
const FEATURES_DIR = "features";
const CONTRACT_FILE = "contract.yaml";
const TEST_SPEC_FILE = "test-spec.yaml";

export const continuumDir = (root: string): string => join(root, CONTINUUM_DIR);
export const configPath = (root: string): string => join(continuumDir(root), CONFIG_FILE);
export const featuresDir = (root: string): string => join(continuumDir(root), FEATURES_DIR);
/**
 * `.continuum/.work/`: Continuum's working files (decision drafts, commit and PR message files),
 * never stored as Contract content (D36). Self-ignored by git; the loader never reads it.
 */
export const WORK_DIR_NAME = ".work";
export const workDir = (root: string): string => join(continuumDir(root), WORK_DIR_NAME);
export const featureDir = (root: string, id: string): string => join(featuresDir(root), id);

export const contractPath = (root: string, id: string): string =>
  join(featureDir(root, id), CONTRACT_FILE);
export const testSpecPath = (root: string, id: string): string =>
  join(featureDir(root, id), TEST_SPEC_FILE);

export const versionsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "versions");
export const decisionsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "decisions");
export const escalationsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "escalations");
export const defectsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "defects");
export const signoffsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "signoffs");
export const stateDir = (root: string, id: string): string => join(featureDir(root, id), "state");
/** `state/review.yaml`: the review state, in the state folder but not a Workflow state. */
export const REVIEW_STATE_FILE = "review.yaml";
export const reviewStatePath = (root: string, id: string): string =>
  join(stateDir(root, id), REVIEW_STATE_FILE);
export const reviewDir = (root: string, id: string): string => join(featureDir(root, id), "review");
/** `review/comments.yaml`: the comment ledger. */
export const commentLedgerPath = (root: string, id: string): string =>
  join(reviewDir(root, id), "comments.yaml");

export const devDir = (root: string, id: string): string => join(featureDir(root, id), "dev");
/** `dev/plan.yaml`: the DEV plan, written only by `continuum dev plan`. */
export const devPlanPath = (root: string, id: string): string =>
  join(devDir(root, id), "plan.yaml");

/** `test-runs/`: one TestRun per file, written only by `continuum tester results` (Phase 6). */
export const testRunsDir = (root: string, id: string): string =>
  join(featureDir(root, id), "test-runs");

/** `path` relative to the repo root, with `/` separators on every OS (for output). */
export function repoRelative(root: string, path: string): string {
  return relative(root, path).split(sep).join("/");
}
