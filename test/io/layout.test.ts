import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  commentLedgerPath,
  configPath,
  continuumDir,
  contractPath,
  decisionsDir,
  defectsDir,
  devDir,
  devPlanPath,
  testRunsDir,
  escalationsDir,
  featureDir,
  featuresDir,
  repoRelative,
  reviewDir,
  reviewStatePath,
  signoffsDir,
  stateDir,
  testSpecPath,
  versionsDir,
} from "../../src/io/layout.ts";

const ROOT = join("work", "repo");
const FEATURE = join(ROOT, ".continuum", "features", "password-reset");

describe("layout", () => {
  test("places config.yaml and features/ directly under .continuum/", () => {
    // Act
    const paths = [continuumDir(ROOT), configPath(ROOT), featuresDir(ROOT)];

    // Assert
    expect(paths).toEqual([
      join(ROOT, ".continuum"),
      join(ROOT, ".continuum", "config.yaml"),
      join(ROOT, ".continuum", "features"),
    ]);
  });

  test("keeps everything for a feature in .continuum/features/<id>/", () => {
    const id = "password-reset";

    const paths = [
      featureDir(ROOT, id),
      contractPath(ROOT, id),
      versionsDir(ROOT, id),
      decisionsDir(ROOT, id),
      escalationsDir(ROOT, id),
      defectsDir(ROOT, id),
      signoffsDir(ROOT, id),
      stateDir(ROOT, id),
      testSpecPath(ROOT, id),
      reviewStatePath(ROOT, id),
      reviewDir(ROOT, id),
      commentLedgerPath(ROOT, id),
      devDir(ROOT, id),
      devPlanPath(ROOT, id),
      testRunsDir(ROOT, id),
    ];

    expect(paths).toEqual([
      FEATURE,
      join(FEATURE, "contract.yaml"),
      join(FEATURE, "versions"),
      join(FEATURE, "decisions"),
      join(FEATURE, "escalations"),
      join(FEATURE, "defects"),
      join(FEATURE, "signoffs"),
      join(FEATURE, "state"),
      join(FEATURE, "test-spec.yaml"),
      join(FEATURE, "state", "review.yaml"),
      join(FEATURE, "review"),
      join(FEATURE, "review", "comments.yaml"),
      join(FEATURE, "dev"),
      join(FEATURE, "dev", "plan.yaml"),
      join(FEATURE, "test-runs"),
    ]);
  });

  test("repoRelative returns a path relative to the root with / separators", () => {
    const relative = repoRelative(ROOT, contractPath(ROOT, "password-reset"));

    expect(relative).toBe(".continuum/features/password-reset/contract.yaml");
  });
});
