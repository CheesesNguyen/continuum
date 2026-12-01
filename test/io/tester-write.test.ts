import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { UnsafePathError } from "../../src/io/atomic-write.ts";
import {
  testerStateFile,
  writeDefect,
  writeTesterState,
  writeTestSpec,
} from "../../src/io/tester-write.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Defect } from "../../src/schemas/defect.ts";
import { TestSpec } from "../../src/schemas/test-spec.ts";
import { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { FEATURE, FEATURE_DIR, fileOf } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `src/io/tester-write.ts`: the writers of `tester start|step|spec`. Each writes atomically, only
// inside the repo, and never through a symlink at any level of the path (the file included).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const STATE_FILE = `${FEATURE_DIR}/state/tester.yaml`;
const SPEC_FILE = `${FEATURE_DIR}/test-spec.yaml`;
const DEFECT_FILE = `${FEATURE_DIR}/defects/DEF-20261201-a1b2.yaml`;

const STATE_TEXT = `schemaVersion: 1
role: Tester
feature: ${FEATURE}
workflow: tester
currentStep: design
contractVersion: v1
gateResults: []
`;
const SPEC_TEXT = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
cases:
  - id: TC-001
    acs: [REQ-001.AC-01]
    kind: happy
    title: A known email receives the link
    steps: [Submit the email]
    expected: [The link arrives]
    provenance: stated
`;
const DEFECT_TEXT = `schemaVersion: 1
id: DEF-20261201-a1b2
feature: ${FEATURE}
contractVersion: v1
acId: REQ-001.AC-01
testCaseId: TC-001
classification: wrong-test
summary: The case asks for the wrong thing.
observed: The link arrived.
expected: The link arrives.
status: open
createdAt: 2026-12-01T08:00:00Z
`;

function parsed<T>(text: string, schema: Parameters<typeof loadYaml<T>>[1]): T {
  const loaded = loadYaml(text, schema, "test");
  if (!loaded.ok) throw new Error("fixture does not load");
  return loaded.value;
}

const state = () => parsed(STATE_TEXT, WorkflowState);
const spec = () => parsed(SPEC_TEXT, TestSpec);
const defect = () => parsed(DEFECT_TEXT, Defect);

describe("tester-write", () => {
  test("testerStateFile names state/tester.yaml of the feature", () => {
    expect(testerStateFile(FEATURE)).toBe(STATE_FILE);
  });

  test("the three writers write their files and return them", async () => {
    const root = await repos.create();

    const files = [
      await writeTesterState(root, FEATURE, state()),
      await writeTestSpec(root, FEATURE, spec()),
      await writeDefect(root, FEATURE, defect()),
    ];

    expect(files).toEqual([STATE_FILE, SPEC_FILE, DEFECT_FILE]);
    expect(await readFile(fileOf(root, STATE_FILE), "utf8")).toContain("currentStep: design");
    expect(await readFile(fileOf(root, SPEC_FILE), "utf8")).toContain("TC-001");
    expect(await readFile(fileOf(root, DEFECT_FILE), "utf8")).toContain("status: open");
  });

  test("replaces an existing plain file", async () => {
    const root = await repos.create({ [SPEC_FILE]: "old\n" });

    await writeTestSpec(root, FEATURE, spec());

    expect(await readFile(fileOf(root, SPEC_FILE), "utf8")).not.toContain("old");
  });

  test.each([
    ["state", (root: string) => writeTesterState(root, FEATURE, state())],
    ["defects", (root: string) => writeDefect(root, FEATURE, defect())],
  ])("refuses a symlinked %s folder and writes nothing outside", async (folder, write) => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    await mkdir(fileOf(root, FEATURE_DIR), { recursive: true });
    await symlink(elsewhere, fileOf(root, `${FEATURE_DIR}/${folder}`));

    await expect(write(root)).rejects.toBeInstanceOf(UnsafePathError);

    await expect(readFile(join(elsewhere, "tester.yaml"), "utf8")).rejects.toThrow();
  });

  test("refuses a symlink at test-spec.yaml and leaves its target alone", async () => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    const target = join(elsewhere, "target.yaml");
    await writeFile(target, "keep\n");
    await mkdir(fileOf(root, FEATURE_DIR), { recursive: true });
    await symlink(target, fileOf(root, SPEC_FILE));

    await expect(writeTestSpec(root, FEATURE, spec())).rejects.toMatchObject({
      reason: "symlink",
    });

    expect(await readFile(target, "utf8")).toBe("keep\n");
  });

  test("refuses a symlinked feature folder above the files", async () => {
    const root = await repos.create();
    const elsewhere = await repos.create();
    await mkdir(fileOf(root, ".continuum/features"), { recursive: true });
    await symlink(elsewhere, fileOf(root, FEATURE_DIR));

    await expect(writeTestSpec(root, FEATURE, spec())).rejects.toBeInstanceOf(UnsafePathError);
  });
});
