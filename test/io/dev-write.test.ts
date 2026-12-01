import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { UnsafePathError } from "../../src/io/atomic-write.ts";
import {
  devStateFile,
  writeDevPlan,
  writeDevState,
  writeEscalation,
} from "../../src/io/dev-write.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { DevPlan } from "../../src/schemas/dev-plan.ts";
import { Escalation } from "../../src/schemas/escalation.ts";
import { WorkflowState } from "../../src/schemas/workflow-state.ts";
import {
  COVERING_PLAN,
  DEV_PLAN,
  DEV_STATE,
  ESC_FILE,
  FEATURE,
  FEATURE_DIR,
  devState,
  escalationYaml,
  fileOf,
} from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `src/io/dev-write.ts`: the writers of `dev start|plan|resume`. Each writes atomically, only
// inside the repo, and never through a symlink at any level of the path (the file included).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

function parsed<T>(text: string, schema: Parameters<typeof loadYaml<T>>[1]): T {
  const loaded = loadYaml(text, schema, "test");
  if (!loaded.ok) throw new Error("fixture does not load");
  return loaded.value;
}

const state = () => parsed(devState("plan"), WorkflowState);
const plan = () => parsed(COVERING_PLAN, DevPlan);
const escalation = () => parsed(escalationYaml("open"), Escalation);

describe("dev-write", () => {
  test("devStateFile names state/dev.yaml of the feature", () => {
    expect(devStateFile(FEATURE)).toBe(DEV_STATE);
  });

  test("the three writers write their files and return them", async () => {
    const root = await repos.create();

    const files = [
      await writeDevState(root, FEATURE, state()),
      await writeDevPlan(root, FEATURE, plan()),
      await writeEscalation(root, FEATURE, escalation()),
    ];

    expect(files).toEqual([DEV_STATE, DEV_PLAN, ESC_FILE]);
    expect(await readFile(fileOf(root, DEV_STATE), "utf8")).toContain("currentStep: plan");
    expect(await readFile(fileOf(root, DEV_PLAN), "utf8")).toContain("phases:");
    expect(await readFile(fileOf(root, ESC_FILE), "utf8")).toContain("status: open");
  });

  test("replaces an existing plain file", async () => {
    const root = await repos.create({ [DEV_STATE]: "old\n" });

    await writeDevState(root, FEATURE, state());

    expect(await readFile(fileOf(root, DEV_STATE), "utf8")).not.toContain("old");
  });

  test.each([
    ["state", (root: string) => writeDevState(root, FEATURE, state())],
    ["dev", (root: string) => writeDevPlan(root, FEATURE, plan())],
    ["escalations", (root: string) => writeEscalation(root, FEATURE, escalation())],
  ])("refuses a symlinked %s folder and writes nothing outside", async (folder, write) => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    await mkdir(fileOf(root, FEATURE_DIR), { recursive: true });
    await symlink(elsewhere, fileOf(root, `${FEATURE_DIR}/${folder}`));

    await expect(write(root)).rejects.toBeInstanceOf(UnsafePathError);

    await expect(readFile(join(elsewhere, "dev.yaml"), "utf8")).rejects.toThrow();
  });

  test("refuses a symlink at the file itself and leaves its target alone", async () => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    const target = join(elsewhere, "target.yaml");
    await writeFile(target, "keep\n");
    await mkdir(fileOf(root, `${FEATURE_DIR}/state`), { recursive: true });
    await symlink(target, fileOf(root, DEV_STATE));

    await expect(writeDevState(root, FEATURE, state())).rejects.toMatchObject({
      reason: "symlink",
    });

    expect(await readFile(target, "utf8")).toBe("keep\n");
  });

  test("refuses a symlinked feature folder above the state folder", async () => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    await mkdir(fileOf(root, ".continuum/features"), { recursive: true });
    await symlink(elsewhere, fileOf(root, FEATURE_DIR));

    await expect(writeDevPlan(root, FEATURE, plan())).rejects.toBeInstanceOf(UnsafePathError);
  });
});
