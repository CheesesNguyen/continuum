import { mkdir, readdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  COVERING_PLAN,
  DEC_FILE,
  DEC_ID,
  DEV_PLAN,
  DEV_STATE,
  ESC_FILE,
  ESC_ID,
  FEATURE,
  FEATURE_DIR,
  decisionYaml,
  devRepoFiles,
  devState,
  escalationYaml,
  fileOf,
} from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum dev start | plan | resume` (P5-09): the DEV Workflow's entry, plan coverage (SC7)
// and the Escalation round trip's last leg (SC3).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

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

describe("dev start", () => {
  test("without --synced writes nothing and returns the dev sync plan", async () => {
    const root = await repos.create(await devRepoFiles());
    const before = await listAll(root);

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({
      feature: FEATURE,
      currentStep: null,
      written: [],
      sync: { kind: "dev-sync", branch: `dev/${FEATURE}` },
    });
    expect(await listAll(root)).toEqual(before);
  });

  test("text output starts with the sync-first line", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(root, ["dev", "start", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^sync first: run this plan/);
  });

  test("with --synced writes state/dev.yaml at plan on the latest version", async () => {
    const root = await repos.create(await devRepoFiles({ v2: true }));

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ currentStep: "plan", contractVersion: "v2" });
    const state = await read(root, DEV_STATE);
    expect(state).toContain("role: DEV");
    expect(state).toContain("workflow: dev");
    expect(state).toContain("currentStep: plan");
    expect(state).toContain("contractVersion: v2");
  });

  test("text output after --synced names the file and the version", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.stdout).toContain(`created ${DEV_STATE}`);
    expect(result.stdout).toContain("DEV Step: plan on Contract Version v1");
  });

  test("with no origin remote writes at once and says syncSkipped", async () => {
    const root = await repos.create(await devRepoFiles({ origin: false }));

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.envelope.data).toMatchObject({ syncSkipped: "no-remote", currentStep: "plan" });
    expect(await read(root, DEV_STATE)).toContain("currentStep: plan");
  });

  test("with no origin remote the text output says there was nothing to sync", async () => {
    const root = await repos.create(await devRepoFiles({ origin: false }));

    const result = await cli(root, ["dev", "start", FEATURE]);

    expect(result.stdout).toContain("no origin remote");
  });

  test("refuses with dev/no-version when no Contract Version is published", async () => {
    const root = await repos.create(await devRepoFiles({ noVersion: true }));

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/no-version");
    expect((await listAll(root)).some((f) => f.endsWith("dev.yaml"))).toBe(false);
  });

  test("an existing DEV state is reported and left alone", async () => {
    const state = devState("implement", { phase: "P2" });
    const root = await repos.create(await devRepoFiles({ state }));

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ currentStep: "implement", written: [] });
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test("an existing DEV state without a version is reported with a null version", async () => {
    const state = devState("plan").replace("contractVersion: v1\n", "");
    const root = await repos.create(await devRepoFiles({ state }));

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.envelope.data).toMatchObject({ currentStep: "plan", contractVersion: null });
  });

  test("an existing DEV state prints its Step in text", async () => {
    const root = await repos.create(await devRepoFiles({ state: devState("plan") }));

    const result = await cli(root, ["dev", "start", FEATURE]);

    expect(result.stdout).toBe("DEV Step: plan on Contract Version v1\n");
  });

  test("an invalid feature ID is a usage error", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(root, ["dev", "start", "Bad Feature"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/invalid-arguments");
  });

  test("outside a repo with .continuum is a usage error", async () => {
    const root = await repos.create();

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/no-repo");
  });

  test("refuses with exit 2 while a feature file is invalid", async () => {
    const bad = { [`${FEATURE_DIR}/decisions/DEC-20261201-0bad.yaml`]: "what: [" };
    const root = await repos.create(await devRepoFiles({ extra: bad }));

    const result = await cli(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("nothing started");
  });

  test("never writes through a symlinked state folder", async () => {
    const root = await repos.create(await devRepoFiles());
    const elsewhere = await repos.create();
    await symlink(elsewhere, fileOf(root, `${FEATURE_DIR}/state`));

    const result = await cli(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).not.toBe(0);
    expect(await readdir(elsewhere)).toEqual([]);
  });
});

describe("dev plan", () => {
  const withPlan = async (text: string, state = devState("plan")) =>
    repos.create(await devRepoFiles({ state, extra: { "plan.yaml": text } }));
  const plan = ["dev", "plan", FEATURE, "--input", "plan.yaml"];
  const UNCOVERED_PLAN = COVERING_PLAN.replace("[REQ-001.AC-01, REQ-001.AC-02]", "[REQ-001.AC-01]");

  test("records a covering plan and moves to implement at the first phase", async () => {
    const root = await withPlan(COVERING_PLAN);

    const result = await json(root, plan);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ currentPhase: "P1", phases: 2 });
    expect(await read(root, DEV_PLAN)).toContain("contractVersion: v1");
    const state = await read(root, DEV_STATE);
    expect(state).toContain("currentStep: implement");
    expect(state).toContain("currentPhase: P1");
    expect(state).toContain("gate: plan-coverage");
    expect(state).toContain("at: 2026-12-01T10:00:00Z");
  });

  test("text output says what was recorded", async () => {
    const root = await withPlan(COVERING_PLAN);

    const result = await cli(root, plan);

    expect(result.stdout).toBe(`recorded ${DEV_PLAN}\nDEV Step: implement, phase P1 of 2\n`);
  });

  test("reads the plan from stdin with --input -", async () => {
    const root = await withPlan("");

    const result = await json(root, ["dev", "plan", FEATURE, "--input", "-"], COVERING_PLAN);

    expect(result.exitCode).toBe(0);
  });

  test("refuses an uncovered AC with dev/ac-uncovered, writing nothing", async () => {
    const root = await withPlan(UNCOVERED_PLAN);

    const result = await json(root, plan);

    expect(result.exitCode).toBe(1);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["dev/ac-uncovered"]);
    expect((await listAll(root)).some((f) => f.includes("dev/plan.yaml"))).toBe(false);
    expect(await read(root, DEV_STATE)).toContain("currentStep: plan");
  });

  test.each([
    ["dev/ac-unknown", COVERING_PLAN.replace("REQ-002.AC-01]", "REQ-002.AC-01, REQ-009.AC-01]")],
    ["dev/phase-empty", `${COVERING_PLAN}  - id: P3\n    title: Empty\n    acs: []\n`],
    ["dev/phase-duplicate", `${COVERING_PLAN}  - id: P2\n    title: Again\n    acs: []\n`],
  ])("refuses with %s", async (rule, text) => {
    const root = await withPlan(text);

    const result = await json(root, plan);

    expect(result.exitCode).toBe(1);
    expect(result.envelope.errors.map((e) => e.rule)).toContain(rule);
  });

  test("text output lists each problem and says nothing was recorded", async () => {
    const root = await withPlan(UNCOVERED_PLAN);

    const result = await cli(root, plan);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("dev/ac-uncovered: REQ-001.AC-02: no phase completes it");
    expect(result.stdout).toContain("nothing recorded");
  });

  test("an empty plan is refused", async () => {
    const empty = `schemaVersion: 1\nfeature: ${FEATURE}\ncontractVersion: v1\nphases: []\n`;
    const root = await withPlan(empty);

    const result = await json(root, plan);

    expect(result.exitCode).toBe(1);
    expect(result.envelope.errors.map((e) => e.rule)).toContain("dev/ac-uncovered");
  });

  test("a plan that does not parse is exit 2", async () => {
    const root = await withPlan("phases: [");

    const result = await cli(root, plan);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("nothing recorded");
  });

  test("a missing input file is exit 2", async () => {
    const root = await withPlan(COVERING_PLAN);

    const result = await json(root, ["dev", "plan", FEATURE, "--input", "nope.yaml"]);

    expect(result.exitCode).toBe(2);
    expect(result.envelope.errors[0]?.rule).toBe("file/missing");
  });

  test("a plan for another Contract Version is refused", async () => {
    const root = await withPlan(
      COVERING_PLAN.replace("contractVersion: v1", "contractVersion: v2"),
    );

    const result = await json(root, plan);

    expect(result.exitCode).toBe(3);
  });

  test("a plan for another feature is refused", async () => {
    const root = await withPlan(COVERING_PLAN.replace(`feature: ${FEATURE}`, "feature: other"));

    const result = await json(root, plan);

    expect(result.exitCode).toBe(3);
  });

  test("refuses without a DEV state", async () => {
    const root = await repos.create(await devRepoFiles({ extra: { "plan.yaml": COVERING_PLAN } }));

    const result = await json(root, plan);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/no-state");
  });

  test("refuses when the Workflow is not at plan", async () => {
    const root = await withPlan(COVERING_PLAN, devState("implement", { phase: "P1" }));

    const result = await json(root, plan);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/wrong-step");
  });

  test("refuses when the state names a version that is not in versions/", async () => {
    const root = await withPlan(COVERING_PLAN, devState("plan", { version: "v9" }));

    const result = await json(root, plan);

    expect(result.exitCode).toBe(3);
  });

  test("refuses an input that is a symlink in the work folder", async () => {
    const root = await withPlan(COVERING_PLAN);
    const elsewhere = await repos.create({ "plan.yaml": COVERING_PLAN });
    await mkdir(join(root, ".continuum", ".work"), { recursive: true });
    await symlink(join(elsewhere, "plan.yaml"), join(root, ".continuum", ".work", "plan.yaml"));

    const result = await json(root, [
      "dev",
      "plan",
      FEATURE,
      "--input",
      ".continuum/.work/plan.yaml",
    ]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("plan/unsafe-path");
  });
});

describe("dev resume", () => {
  const escalated = async (extra: Record<string, string>, options = {}) =>
    repos.create(
      await devRepoFiles({
        state: devState("escalated", { phase: "P2" }),
        extra: { [ESC_FILE]: escalationYaml("open"), ...extra },
        ...options,
      }),
    );

  test("without --synced writes nothing and returns the sync plan", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() });
    const before = await listAll(root);

    const result = await json(root, ["dev", "resume", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ sync: { kind: "dev-sync" }, answered: [] });
    expect(await listAll(root)).toEqual(before);
    expect(await read(root, ESC_FILE)).toContain("status: open");
  });

  test("text output without --synced starts with the sync-first line", async () => {
    const root = await escalated({});

    const result = await cli(root, ["dev", "resume", FEATURE]);

    expect(result.stdout).toMatch(/^sync first:/);
  });

  test("an answering Decision marks the Escalation and returns to the stopped phase", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({
      currentStep: "implement",
      currentPhase: "P2",
      answered: [ESC_ID],
    });
    const escalation = await read(root, ESC_FILE);
    expect(escalation).toContain("status: answered");
    expect(escalation).toContain(`resolvedBy: ${DEC_ID}`);
    expect(escalation).toContain("answer: A used reset link stops working at once.");
    const state = await read(root, DEV_STATE);
    expect(state).toContain("currentStep: implement");
    expect(state).toContain("currentPhase: P2");
  });

  test("text output names the answered Escalation and the phase", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() });

    const result = await cli(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.stdout).toBe(`answered ${ESC_ID}\nDEV Step: implement, phase P2\n`);
  });

  test("an Escalation raised at plan returns to plan with no phase", async () => {
    const root = await escalated({
      [ESC_FILE]: escalationYaml("open", { step: "plan" }),
      [DEC_FILE]: decisionYaml(),
    });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.envelope.data).toMatchObject({ currentStep: "plan" });
    expect(await read(root, DEV_STATE)).not.toContain("currentPhase");
  });

  test("with no answering Decision exits 1 with dev/escalation-unanswered, writing nothing", async () => {
    const root = await escalated({});
    const stateBefore = await read(root, DEV_STATE);

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
    expect(result.envelope.errors[0]?.rule).toBe("dev/escalation-unanswered");
    expect(await read(root, ESC_FILE)).toContain("status: open");
    expect(await read(root, DEV_STATE)).toBe(stateBefore);
  });

  test("text output for an unanswered Escalation names it", async () => {
    const root = await escalated({});

    const result = await cli(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      `dev/escalation-unanswered: no Decision on this branch answers ${ESC_ID}`,
    );
  });

  test("one unanswered of two Escalations writes nothing at all", async () => {
    const other = "ESC-20261201-ffff";
    const root = await escalated({
      [DEC_FILE]: decisionYaml(),
      [`${FEATURE_DIR}/escalations/${other}.yaml`]: escalationYaml("open", { id: other }),
    });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
    expect(await read(root, ESC_FILE)).toContain("status: open");
  });

  test("a Decision that answers a different Escalation does not count", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml(["ESC-20261201-ffff"]) });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
  });

  test("an already answered Escalation is left alone", async () => {
    const root = await escalated({
      [ESC_FILE]: escalationYaml("answered"),
      [DEC_FILE]: decisionYaml(),
    });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ answered: [], currentStep: "implement" });
  });

  test("a Change answer moves to the newer version and back to plan", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() }, { v2: true });

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({
      currentStep: "plan",
      contractVersion: "v2",
      movedToVersion: "v2",
    });
    const state = await read(root, DEV_STATE);
    expect(state).toContain("currentStep: plan");
    expect(state).toContain("contractVersion: v2");
    expect(state).not.toContain("currentPhase");
    expect(await read(root, ESC_FILE)).toContain("status: answered");
  });

  test("text output for a move to a newer version says so", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() }, { v2: true });

    const result = await cli(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.stdout).toContain("DEV Step: plan (moved to v2)");
  });

  test("with no origin remote applies the answers at once and says syncSkipped", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() }, { origin: false });

    const result = await json(root, ["dev", "resume", FEATURE]);

    expect(result.envelope.data).toMatchObject({
      syncSkipped: "no-remote",
      currentStep: "implement",
    });
  });

  test("with no origin remote the text output says there was nothing to sync", async () => {
    const root = await escalated({ [DEC_FILE]: decisionYaml() }, { origin: false });

    const result = await cli(root, ["dev", "resume", FEATURE]);

    expect(result.stdout).toContain("no origin remote");
  });

  test("refuses without a DEV state", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.envelope.errors[0]?.rule).toBe("dev/no-state");
  });

  test("refuses when the Workflow is not escalated", async () => {
    const root = await repos.create(await devRepoFiles({ state: devState("plan") }));

    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/wrong-step");
  });
});
