import { mkdir, readdir, readFile, symlink } from "node:fs/promises";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { FEATURE, FEATURE_DIR, devRepoFiles, devState, fileOf } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum tester start | step | spec | status` (P6-08): the Tester Workflow's entry, Step
// moves, Test Spec readiness (SC1), the automation link (SC2) and Contract Change flags (SC3).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const TESTER_STATE = `${FEATURE_DIR}/state/tester.yaml`;
const SPEC_FILE = `${FEATURE_DIR}/test-spec.yaml`;
const DEFECT_FILE = `${FEATURE_DIR}/defects/DEF-20261201-a1b2.yaml`;
const NOW = new Date("2026-12-01T10:00:00.000Z");

async function cli(root: string, args: readonly string[], stdin?: string) {
  const io = captureOutput(root);
  const context = {
    ...io.context,
    now: () => NOW,
    ...(stdin === undefined ? {} : { readStdin: () => Promise.resolve(stdin) }),
  };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

interface Envelope {
  ok: boolean;
  data: Record<string, unknown> | null;
  errors: { rule: string; message: string }[];
}

async function json(root: string, args: readonly string[], stdin?: string) {
  const result = await cli(root, [...args, "--json"], stdin);
  return { ...result, envelope: JSON.parse(result.stdout) as Envelope };
}

const read = (root: string, file: string) => readFile(fileOf(root, file), "utf8");
const listAll = async (root: string) => (await readdir(root, { recursive: true })).sort();

function testerState(step: string, version = "v1"): string {
  return devState(step, { version })
    .replace("role: DEV", "role: Tester")
    .replace("workflow: dev", "workflow: tester");
}

function specYaml(
  version: string,
  cases: readonly { id: string; ac: string; automated?: boolean }[],
  body = "",
): string {
  const lines = cases.flatMap((c) => [
    `  - id: ${c.id}`,
    `    acs: [${c.ac}]`,
    "    kind: happy",
    `    title: Case ${c.id}`,
    "    steps: [Do the thing]",
    "    expected: [It works]",
    ...(c.automated === true ? ["    automated: true"] : []),
    "    provenance: stated",
  ]);
  return [
    "schemaVersion: 1",
    `feature: ${FEATURE}`,
    `contractVersion: ${version}`,
    "cases:",
    ...lines,
    body,
    "",
  ].join("\n");
}

const COVERING = [
  { id: "TC-001", ac: "REQ-001.AC-01", automated: true },
  { id: "TC-002", ac: "REQ-001.AC-02" },
  { id: "TC-003", ac: "REQ-002.AC-01" },
];

function defectYaml(status: string, caseId: string): string {
  return [
    "schemaVersion: 1",
    "id: DEF-20261201-a1b2",
    `feature: ${FEATURE}`,
    "contractVersion: v1",
    "acId: REQ-001.AC-02",
    `testCaseId: ${caseId}`,
    "classification: wrong-test",
    "summary: The case is wrong.",
    "observed: Saw this.",
    "expected: Wanted that.",
    `status: ${status}`,
    "createdAt: 2026-12-01T08:00:00Z",
    "",
  ].join("\n");
}

describe("tester start", () => {
  test("without --synced writes nothing and returns the tester sync plan", async () => {
    const root = await repos.create(await devRepoFiles());
    const before = await listAll(root);

    const { exitCode, envelope } = await json(root, ["tester", "start", FEATURE]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({
      feature: FEATURE,
      currentStep: null,
      written: [],
      sync: { kind: "tester-sync", branch: `tester/${FEATURE}` },
    });
    expect(await listAll(root)).toEqual(before);
  });

  test("text output starts with the sync-first line", async () => {
    const root = await repos.create(await devRepoFiles());

    const { stdout } = await cli(root, ["tester", "start", FEATURE]);

    expect(stdout).toContain("sync first: run this plan");
    expect(stdout).toContain(`tester/${FEATURE}`);
  });

  test("with --synced writes state/tester.yaml at design on the latest version", async () => {
    const root = await repos.create(await devRepoFiles({ v2: true }));

    const { exitCode, envelope, stdout } = await json(root, [
      "tester",
      "start",
      FEATURE,
      "--synced",
    ]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({
      currentStep: "design",
      contractVersion: "v2",
      written: [TESTER_STATE],
    });
    expect(stdout).not.toContain("sync");
    const text = await read(root, TESTER_STATE);
    expect(text).toContain("role: Tester");
    expect(text).toContain("workflow: tester");
    expect(text).toContain("contractVersion: v2");
  });

  test("starts on the latest version whatever state/dev.yaml says", async () => {
    const files = await devRepoFiles({ v2: true, state: devState("implement", { version: "v1" }) });
    const root = await repos.create(files);

    const { exitCode } = await json(root, ["tester", "start", FEATURE, "--synced"]);

    expect(exitCode).toBe(0);
    expect(await read(root, TESTER_STATE)).toContain("contractVersion: v2");
    expect(await read(root, `${FEATURE_DIR}/state/dev.yaml`)).toContain("contractVersion: v1");
  });

  test("with an existing Tester state reports it and changes nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("automate") } }),
    );
    const before = await read(root, TESTER_STATE);

    const { exitCode, stdout } = await cli(root, ["tester", "start", FEATURE]);

    expect(exitCode).toBe(0);
    expect(stdout).toBe("Tester Step: automate on Contract Version v1\n");
    expect(await read(root, TESTER_STATE)).toBe(before);
  });

  test("with no origin remote writes at once and says so", async () => {
    const root = await repos.create(await devRepoFiles({ origin: false }));

    const { exitCode, envelope } = await json(root, ["tester", "start", FEATURE]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({ syncSkipped: "no-remote", currentStep: "design" });
    expect(await read(root, TESTER_STATE)).toContain("currentStep: design");
  });

  test("a feature with no published version is tester/no-version, exit 3", async () => {
    const root = await repos.create(await devRepoFiles({ noVersion: true }));

    const { exitCode, envelope } = await json(root, ["tester", "start", FEATURE, "--synced"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["tester/no-version"]);
    expect(await listAll(root)).not.toContain("tester.yaml");
  });

  test("an invalid feature ID is exit 3", async () => {
    const root = await repos.create(await devRepoFiles());

    const { exitCode, envelope } = await json(root, ["tester", "start", "Bad Feature"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/invalid-arguments");
  });

  test("refuses a symlinked state folder and writes nothing outside", async () => {
    const root = await repos.create(await devRepoFiles());
    const elsewhere = await repos.create();
    await mkdir(fileOf(root, FEATURE_DIR), { recursive: true });
    await symlink(elsewhere, fileOf(root, `${FEATURE_DIR}/state`));

    const { exitCode } = await json(root, ["tester", "start", FEATURE, "--synced"]);

    // The loader refuses the symlink first (invalid files), so nothing is written.
    expect(exitCode).toBe(2);
    expect(await readdir(elsewhere)).toEqual([]);
  });
});

describe("tester step", () => {
  test("moves along a legal move and writes the state", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("automate") } }),
    );

    const { exitCode, envelope } = await json(root, ["tester", "step", FEATURE, "verify"]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({
      from: "automate",
      to: "verify",
      written: [TESTER_STATE],
    });
    expect(await read(root, TESTER_STATE)).toContain("currentStep: verify");
  });

  test("moving to the current Step changes nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );
    const before = await read(root, TESTER_STATE);

    const { exitCode, stdout } = await cli(root, ["tester", "step", FEATURE, "design"]);

    expect(exitCode).toBe(0);
    expect(stdout).toBe("Tester Step: design (unchanged)\n");
    expect(await read(root, TESTER_STATE)).toBe(before);
  });

  test("an illegal move is tester/illegal-transition, exit 3, nothing written", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );
    const before = await read(root, TESTER_STATE);

    const { exitCode, envelope } = await json(root, ["tester", "step", FEATURE, "done"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("tester/illegal-transition");
    expect(await read(root, TESTER_STATE)).toBe(before);
  });

  test("an unknown Step is exit 3", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode, envelope } = await json(root, ["tester", "step", FEATURE, "ship"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/invalid-arguments");
  });

  test("without a Tester state is tester/no-state, exit 3", async () => {
    const root = await repos.create(await devRepoFiles());

    const { exitCode, envelope } = await json(root, ["tester", "step", FEATURE, "automate"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("tester/no-state");
  });

  test("verify to design without --synced returns the sync plan and writes nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ v2: true, extra: { [TESTER_STATE]: testerState("verify") } }),
    );
    const before = await read(root, TESTER_STATE);

    const { exitCode, envelope } = await json(root, ["tester", "step", FEATURE, "design"]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({ sync: { kind: "tester-sync" }, written: [] });
    expect(await read(root, TESTER_STATE)).toBe(before);
  });

  test("verify to design with --synced moves to the latest Contract Version", async () => {
    const root = await repos.create(
      await devRepoFiles({ v2: true, extra: { [TESTER_STATE]: testerState("verify") } }),
    );

    const { exitCode } = await json(root, ["tester", "step", FEATURE, "design", "--synced"]);

    expect(exitCode).toBe(0);
    const text = await read(root, TESTER_STATE);
    expect(text).toContain("currentStep: design");
    expect(text).toContain("contractVersion: v2");
  });

  test("verify to design with no origin remote skips the sync and says so", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        origin: false,
        extra: { [TESTER_STATE]: testerState("verify") },
      }),
    );

    const { envelope } = await json(root, ["tester", "step", FEATURE, "design"]);

    expect(envelope.data).toMatchObject({ syncSkipped: "no-remote" });
    expect(await read(root, TESTER_STATE)).toContain("currentStep: design");
  });

  test("verify to done needs no sync", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("verify") } }),
    );

    const { exitCode } = await json(root, ["tester", "step", FEATURE, "done"]);

    expect(exitCode).toBe(0);
    expect(await read(root, TESTER_STATE)).toContain("currentStep: done");
  });
});

describe("tester spec", () => {
  const withState = (extra: Record<string, string> = {}, step = "design") =>
    devRepoFiles({ v2: true, extra: { [TESTER_STATE]: testerState(step), ...extra } });

  test("records a covering spec, moves design to automate and returns the PR plan", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({
      contractVersion: "v1",
      currentStep: "automate",
      cases: 3,
      written: [SPEC_FILE, TESTER_STATE],
      plan: { kind: "tester-pr", branch: `tester/${FEATURE}` },
    });
    expect(await read(root, SPEC_FILE)).toContain("TC-003");
    expect(await read(root, TESTER_STATE)).toContain("currentStep: automate");
  });

  test("an uncovered AC fails with test-spec/ac-uncovered and writes nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );
    const before = await listAll(root);

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING.slice(0, 2)),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["test-spec/ac-uncovered"]);
    expect(await listAll(root)).toEqual(before);
  });

  test("an unknown AC fails with test-spec/unknown-ac", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", [...COVERING, { id: "TC-004", ac: "REQ-009.AC-01" }]),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["test-spec/unknown-ac"]);
  });

  test("a draft on a version other than the Tester's fails test-spec/wrong-version", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v2", COVERING),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors[0]?.rule).toBe("test-spec/wrong-version");
  });

  test("an unparseable draft is exit 2 and writes nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      "cases: 7\n",
    );

    expect(exitCode).toBe(2);
  });

  test("a missing input file is exit 2", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode } = await json(root, ["tester", "spec", FEATURE, "--input", "nope.yaml"]);

    expect(exitCode).toBe(2);
  });

  test("a draft for another feature is exit 3", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING).replace(`feature: ${FEATURE}`, "feature: other"),
    );

    expect(exitCode).toBe(3);
  });

  test("neither --input nor --check-tests is exit 3", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { exitCode } = await json(root, ["tester", "spec", FEATURE]);

    expect(exitCode).toBe(3);
  });

  test("without a Tester state is tester/no-state", async () => {
    const root = await repos.create(await devRepoFiles());

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("tester/no-state");
  });

  test("at verify refuses with tester/illegal-transition", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("verify") } }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("tester/illegal-transition");
  });

  test("--check-tests fails automated-missing, test-unknown-case and model-judged", async () => {
    const root = await repos.create(
      await devRepoFiles({
        extra: {
          [TESTER_STATE]: testerState("design"),
          "tests/continuum/a.test.ts":
            'import OpenAI from "openai";\ntest("TC-099: x", () => {});\n',
        },
      }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-", "--check-tests"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors.map((e) => e.rule).sort()).toEqual([
      "test-spec/automated-missing",
      "test-spec/model-judged",
      "test-spec/test-unknown-case",
    ]);
    expect(await listAll(root)).not.toContain("test-spec.yaml");
  });

  test("--check-tests passes when the automated case is named, and stages the test file", async () => {
    const root = await repos.create(
      await devRepoFiles({
        extra: {
          [TESTER_STATE]: testerState("design"),
          "tests/continuum/a.test.ts": 'test("TC-001: sends the link", () => {});\n',
        },
      }),
    );

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-", "--check-tests"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(0);
    expect((envelope.data?.plan as { files: string[] }).files).toContain(
      "tests/continuum/a.test.ts",
    );
  });

  test("--check-tests refuses a symlink in the Tester folder as tests-unreadable", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );
    const elsewhere = await repos.create({ "x.ts": "TC-001\n" });
    await mkdir(fileOf(root, "tests"), { recursive: true });
    await symlink(elsewhere, fileOf(root, "tests/continuum"));

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-", "--check-tests"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors.map((e) => e.rule)).toContain("test-spec/tests-unreadable");
  });

  test("--check-tests alone checks the recorded spec", async () => {
    const root = await repos.create(
      await withState(
        { [SPEC_FILE]: specYaml("v1", COVERING), "tests/continuum/a.test.ts": "TC-001\n" },
        "automate",
      ),
    );

    const { exitCode, envelope } = await json(root, ["tester", "spec", FEATURE, "--check-tests"]);

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({ written: [], cases: 3 });
  });

  test("--check-tests alone with no recorded spec is exit 3", async () => {
    const root = await repos.create(await withState());

    const { exitCode } = await json(root, ["tester", "spec", FEATURE, "--check-tests"]);

    expect(exitCode).toBe(3);
  });

  test("--check-tests alone reports an unlinked automated case", async () => {
    const root = await repos.create(
      await withState({ [SPEC_FILE]: specYaml("v1", COVERING) }, "automate"),
    );

    const { exitCode, envelope } = await json(root, ["tester", "spec", FEATURE, "--check-tests"]);

    expect(exitCode).toBe(1);
    expect(envelope.errors[0]?.rule).toBe("test-spec/automated-missing");
  });

  test("a draft on a newer version without --reviewed fails unreviewed-change", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        extra: {
          [TESTER_STATE]: testerState("verify", "v1"),
          [SPEC_FILE]: specYaml("v1", COVERING),
        },
      }),
    );
    // Go back to design on v2 first.
    await cli(root, ["tester", "step", FEATURE, "design", "--synced"]);

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v2", COVERING),
    );

    expect(exitCode).toBe(1);
    expect(envelope.errors.map((e) => e.rule)).toEqual(["test-spec/unreviewed-change"]);
    expect(await read(root, SPEC_FILE)).toContain("contractVersion: v1");
  });

  test("naming the flagged case in --reviewed moves the spec to the new version", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        extra: {
          [TESTER_STATE]: testerState("verify", "v1"),
          [SPEC_FILE]: specYaml("v1", COVERING),
        },
      }),
    );
    await cli(root, ["tester", "step", FEATURE, "design", "--synced"]);

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-", "--reviewed", "TC-002"],
      specYaml("v2", COVERING),
    );

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({ contractVersion: "v2", currentStep: "automate" });
    expect(await read(root, SPEC_FILE)).toContain("contractVersion: v2");
    expect(await read(root, TESTER_STATE)).toContain("contractVersion: v2");
  });

  test("closes an open wrong-test Defect whose case was changed", async () => {
    const root = await repos.create(
      await withState(
        {
          [SPEC_FILE]: specYaml("v1", COVERING),
          [DEFECT_FILE]: defectYaml("open", "TC-002"),
        },
        "automate",
      ),
    );
    const edited = specYaml("v1", COVERING).replace("Case TC-002", "Case TC-002 fixed");
    await cli(root, ["tester", "step", FEATURE, "design"]);

    const { exitCode, envelope } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      edited,
    );

    expect(exitCode).toBe(0);
    expect(envelope.data).toMatchObject({ closedDefects: ["DEF-20261201-a1b2"] });
    expect(await read(root, DEFECT_FILE)).toContain("status: closed");
    expect((envelope.data?.plan as { files: string[] }).files).toContain(DEFECT_FILE);
  });

  test("leaves a wrong-test Defect open when its case is unchanged", async () => {
    const root = await repos.create(
      await withState(
        {
          [SPEC_FILE]: specYaml("v1", COVERING),
          [DEFECT_FILE]: defectYaml("open", "TC-002"),
        },
        "automate",
      ),
    );
    await cli(root, ["tester", "step", FEATURE, "design"]);

    const { exitCode } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(0);
    expect(await read(root, DEFECT_FILE)).toContain("status: open");
  });

  test("refuses a symlinked test-spec.yaml and writes nothing outside", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );
    const elsewhere = await repos.create();
    await symlink(`${elsewhere}/t.yaml`, fileOf(root, SPEC_FILE));

    const { exitCode } = await json(
      root,
      ["tester", "spec", FEATURE, "--input", "-"],
      specYaml("v1", COVERING),
    );

    expect(exitCode).toBe(2);
    expect(await readdir(elsewhere)).toEqual([]);
  });
});

describe("tester status", () => {
  test("lists exactly the flagged cases and the uncovered ACs, read-only", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        extra: { [TESTER_STATE]: testerState("automate"), [SPEC_FILE]: specYaml("v1", COVERING) },
      }),
    );
    const before = await listAll(root);

    const { exitCode, stdout } = await cli(root, ["tester", "status", FEATURE]);

    expect(exitCode).toBe(0);
    expect(stdout).toBe(
      [
        "Tester Step: automate on Contract Version v1",
        "Test Spec: v1 (latest Contract Version: v2)",
        "Flagged cases (1):",
        "  TC-002: REQ-001.AC-02 (modified)",
        "Uncovered ACs: none",
        "Open Defects: none",
        "",
      ].join("\n"),
    );
    expect(await listAll(root)).toEqual(before);
  });

  test("JSON output carries the same data, including open Defects", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        extra: {
          [TESTER_STATE]: testerState("automate"),
          [SPEC_FILE]: specYaml("v1", COVERING),
          [DEFECT_FILE]: defectYaml("open", "TC-002"),
        },
      }),
    );

    const { envelope } = await json(root, ["tester", "status", FEATURE]);

    expect(envelope.data).toMatchObject({
      currentStep: "automate",
      testSpecVersion: "v1",
      latestVersion: "v2",
      flagged: [{ id: "TC-002", acs: [{ ac: "REQ-001.AC-02", change: "modified" }] }],
      uncovered: [],
      openDefects: [
        {
          id: "DEF-20261201-a1b2",
          classification: "wrong-test",
          testCaseId: "TC-002",
          acId: "REQ-001.AC-02",
        },
      ],
    });
  });

  test("with no Test Spec every AC is uncovered", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { [TESTER_STATE]: testerState("design") } }),
    );

    const { stdout } = await cli(root, ["tester", "status", FEATURE]);

    expect(stdout).toContain("Test Spec: none (latest Contract Version: v1)");
    expect(stdout).toContain("Uncovered ACs (3): REQ-001.AC-01, REQ-001.AC-02, REQ-002.AC-01");
  });

  test("with no Tester state and no spec reports none", async () => {
    const root = await repos.create(await devRepoFiles({ noVersion: true }));

    const { exitCode, stdout } = await cli(root, ["tester", "status", FEATURE]);

    expect(exitCode).toBe(0);
    expect(stdout).toBe(
      [
        "Tester Step: none",
        "Test Spec: none",
        "Flagged cases: none",
        "Uncovered ACs: none",
        "Open Defects: none",
        "",
      ].join("\n"),
    );
  });

  test("an unknown feature is exit 3", async () => {
    const root = await repos.create(await devRepoFiles());

    const { exitCode } = await cli(root, ["tester", "status", "nope"]);

    expect(exitCode).toBe(3);
  });
});

describe("tester start work folder", () => {
  const WORK_IGNORE = ".continuum/.work/.gitignore";

  test("creates .continuum/.work/ with its .gitignore", async () => {
    const root = await repos.create(await devRepoFiles());

    await cli(root, ["tester", "start", FEATURE, "--synced"]);

    expect(await read(root, WORK_IGNORE)).toBe("*\n");
  });

  test("creates it when the Tester state already exists (a fresh clone)", async () => {
    const extra = { [TESTER_STATE]: testerState("automate") };
    const root = await repos.create(await devRepoFiles({ extra }));

    const { exitCode } = await cli(root, ["tester", "start", FEATURE]);

    expect(exitCode).toBe(0);
    expect(await read(root, WORK_IGNORE)).toBe("*\n");
  });

  test("a symlinked work folder is plan/unsafe-path and writes no state", async () => {
    const root = await repos.create(await devRepoFiles());
    const elsewhere = await repos.create();
    await symlink(elsewhere, fileOf(root, ".continuum/.work"));
    const before = await listAll(root);

    const { exitCode, envelope } = await json(root, ["tester", "start", FEATURE, "--synced"]);

    expect(exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("plan/unsafe-path");
    expect(await listAll(root)).toEqual(before);
    expect(await readdir(elsewhere)).toEqual([]);
  });

  test("a symlinked work folder is refused when the state exists too", async () => {
    const extra = { [TESTER_STATE]: testerState("automate") };
    const root = await repos.create(await devRepoFiles({ extra }));
    const elsewhere = await repos.create();
    await symlink(elsewhere, fileOf(root, ".continuum/.work"));

    const { envelope } = await json(root, ["tester", "start", FEATURE]);

    expect(envelope.errors[0]?.rule).toBe("plan/unsafe-path");
    expect(await readdir(elsewhere)).toEqual([]);
  });
});
