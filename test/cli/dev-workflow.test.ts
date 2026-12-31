import { cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { run } from "../../src/cli/main.ts";
import { stringifyYaml } from "../../src/io/yaml.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import { Decision } from "../../src/schemas/decision.ts";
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
  build,
  decisionYaml,
  devRepoFiles,
  devState,
  escalationYaml,
  failingContract,
  fileOf,
  passingContract,
} from "../helpers/dev-fixture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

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

describe("dev start and the Readiness Gate", () => {
  const V1_FILE = `${FEATURE_DIR}/versions/v1.yaml`;

  test("a latest version that fails it is dev/readiness-failed, writing nothing", async () => {
    const root = await repos.create(await devRepoFiles({ failsReadiness: true }));
    // Recorded as passed: the recorded result is never trusted.
    expect(await read(root, V1_FILE)).toMatch(/readiness:\n +passed: true/);
    const before = await listAll(root);

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
    expect(result.envelope).toMatchObject({ ok: false, data: null });
    expect(result.envelope.errors).toEqual([
      {
        rule: "dev/readiness-failed",
        message:
          "v1 fails the Readiness Gate (4 findings); wait until the BA publishes a version that passes it and it is merged to the base branch, then sync and run the command again",
      },
    ]);
    expect(await listAll(root)).toEqual(before);
  });

  test("text output names the rule and the way out", async () => {
    const root = await repos.create(await devRepoFiles({ failsReadiness: true }));

    const result = await cli(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toMatch(/^dev\/readiness-failed: v1 fails the Readiness Gate/);
    expect(result.stdout).toContain("the BA publishes a version that passes it");
  });

  test("with no origin remote it is refused at once", async () => {
    const files = await devRepoFiles({ failsReadiness: true, origin: false });
    const root = await repos.create(files);

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.envelope.errors[0]?.rule).toBe("dev/readiness-failed");
  });

  test("without --synced it still returns the sync plan, which may bring a newer version", async () => {
    const root = await repos.create(await devRepoFiles({ failsReadiness: true }));

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ sync: { kind: "dev-sync" } });
  });

  test("starts when only an older version fails it", async () => {
    const root = await repos.create(await devRepoFiles({ failsReadiness: true, v2: true }));

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ contractVersion: "v2" });
  });

  test("an existing DEV state on such a version is still reported", async () => {
    const state = devState("implement", { phase: "P2" });
    const root = await repos.create(await devRepoFiles({ failsReadiness: true, state }));

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ currentStep: "implement", contractVersion: "v1" });
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test("a reviewer-conflict must be settled by the config's tie-breaker", async () => {
    const decision = Decision.parse({
      ...(parse(decisionYaml()) as object),
      answers: undefined,
      resolves: ["OQ-001"],
    });
    const contract: Contract = {
      ...(await passingContract()),
      openQuestions: [
        { id: "OQ-001", kind: "reviewer-conflict", question: "10 or 30?", resolvedBy: DEC_ID },
      ],
    };
    const extra = {
      [V1_FILE]: stringifyYaml(build(contract, [], [decision])),
      [DEC_FILE]: stringifyYaml(decision),
    };
    const withTieBreaker = `${CONFIG_YAML}requiredReviewers:
  - { id: sam-sa, name: Sam, confluenceUser: sam }
tieBreaker: sam-sa
`;
    const files = await devRepoFiles({ extra });
    const plain = await repos.create(files);
    const strict = await repos.create({ ...files, ".continuum/config.yaml": withTieBreaker });
    const start = ["dev", "start", FEATURE, "--synced"];

    expect((await json(plain, start)).exitCode).toBe(0);
    const refused = await json(strict, start);
    expect(refused.envelope.errors.map((e) => e.rule)).toEqual(["dev/readiness-failed"]);
  });
});

describe("dev start work folder", () => {
  const WORK_IGNORE = ".continuum/.work/.gitignore";

  test("creates .continuum/.work/ with its .gitignore", async () => {
    const root = await repos.create(await devRepoFiles());

    await cli(root, ["dev", "start", FEATURE, "--synced"]);

    expect(await read(root, WORK_IGNORE)).toBe("*\n");
  });

  test("creates it when the DEV state already exists (a fresh clone)", async () => {
    const state = devState("implement", { phase: "P2" });
    const root = await repos.create(await devRepoFiles({ state }));

    const result = await cli(root, ["dev", "start", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(await read(root, WORK_IGNORE)).toBe("*\n");
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test("a symlinked work folder is plan/unsafe-path and writes no state", async () => {
    const root = await repos.create(await devRepoFiles());
    const elsewhere = await repos.create();
    await symlink(elsewhere, fileOf(root, ".continuum/.work"));
    const before = await listAll(root);

    const result = await json(root, ["dev", "start", FEATURE, "--synced"]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("plan/unsafe-path");
    expect(await listAll(root)).toEqual(before);
    expect(await readdir(elsewhere)).toEqual([]);
  });

  test("a symlinked work folder is refused when the state exists too", async () => {
    const root = await repos.create(await devRepoFiles({ state: devState("plan") }));
    const elsewhere = await repos.create();
    await symlink(elsewhere, fileOf(root, ".continuum/.work"));

    const result = await json(root, ["dev", "start", FEATURE]);

    expect(result.envelope.errors[0]?.rule).toBe("plan/unsafe-path");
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

// N1 (F-08): a DEV mid-work moves to a new Contract Version with `dev resume`.
describe("dev resume when a Change reaches the base", () => {
  const V2_FILE = `${FEATURE_DIR}/versions/v2.yaml`;
  const DEF_ID = "DEF-20261201-a1b2";
  const DEF_FILE = `${FEATURE_DIR}/defects/${DEF_ID}.yaml`;
  const CODE_FAULT = `schemaVersion: 1
id: ${DEF_ID}
feature: ${FEATURE}
contractVersion: v1
acId: REQ-002.AC-01
testCaseId: TC-003
classification: code-fault
summary: An expired reset link is still accepted.
observed: It opened the new-password screen.
expected: The link is rejected.
status: open
createdAt: 2026-12-01T09:00:00Z
`;
  const PLAN_V2 = COVERING_PLAN.replace("contractVersion: v1", "contractVersion: v2");
  const passed = (phase: string) =>
    `  - { gate: phase-review, step: implement, contractVersion: v1, outcome: passed, at: "2026-12-01T07:00:00Z", findings: 0, phase: ${phase}, changedFiles: [src/${phase}.ts] }\n`;
  const withPasses = (state: string, ...phases: string[]) =>
    state.replace("gateResults: []\n", `gateResults:\n${phases.map(passed).join("")}`);
  const STATES: [string, string][] = [
    ["plan", devState("plan")],
    ["implement", withPasses(devState("implement", { phase: "P2" }), "P1")],
    ["finish", withPasses(devState("finish"), "P1", "P2")],
  ];
  const resume = ["dev", "resume", FEATURE];
  const synced = [...resume, "--synced"];
  const at = async (state: string, extra: Record<string, string> = {}, options = {}) =>
    repos.create(
      await devRepoFiles({
        state,
        v2: true,
        extra: { [DEV_PLAN]: COVERING_PLAN, ...extra },
        ...options,
      }),
    );
  /** v2 as a Change that fails the Readiness Gate although it records a pass. */
  const failingV2 = async () => {
    const v1 = build(await passingContract(), []);
    return { [V2_FILE]: stringifyYaml(build(await failingContract(), [v1])) };
  };
  /** v2 as a Clarification: only a priority differs from v1. */
  const clarifiedV2 = async () => {
    const contract = await passingContract();
    const requirements = contract.requirements.map((r) => ({ ...r, priority: "P2" as const }));
    const v2 = build({ ...contract, requirements }, [build(contract, [])]);
    return { [V2_FILE]: stringifyYaml(v2) };
  };

  test.each(STATES)("at %s it moves to plan on the new version", async (_step, state) => {
    const root = await at(state);

    const result = await json(root, synced);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toEqual({
      feature: FEATURE,
      currentStep: "plan",
      contractVersion: "v2",
      answered: [],
      movedToVersion: "v2",
    });
    const after = await read(root, DEV_STATE);
    expect(after).toContain("currentStep: plan");
    expect(after).toContain("contractVersion: v2");
    expect(after).not.toContain("currentPhase");
    // Results of the old version stay as history; the old plan waits for `dev plan`.
    expect(after.match(/gate: phase-review/g) ?? []).toHaveLength(
      state.split("phase-review").length - 1,
    );
    expect(await read(root, DEV_PLAN)).toBe(COVERING_PLAN);
  });

  test.each(STATES)("at %s without --synced it only prints the sync plan", async (step, state) => {
    // The Change is not in the local tree yet.
    const root = await at(state, {}, { v2: false });
    const before = await listAll(root);

    const result = await json(root, resume);

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ currentStep: step, sync: { kind: "dev-sync" } });
    expect(await listAll(root)).toEqual(before);
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test.each(STATES)("at %s a Clarification moves nobody (dev/wrong-step)", async (_step, state) => {
    const root = await at(state, await clarifiedV2());

    const result = await json(root, synced);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/wrong-step");
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test.each(STATES)("at %s with no newer version it is dev/wrong-step", async (_step, state) => {
    const root = await at(state, {}, { v2: false });

    const result = await json(root, synced);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/wrong-step");
  });

  test("with no origin remote it moves at once and says syncSkipped", async () => {
    const root = await at(devState("implement", { phase: "P1" }), {}, { origin: false });

    const result = await json(root, resume);

    expect(result.envelope.data).toMatchObject({ syncSkipped: "no-remote", movedToVersion: "v2" });
  });

  test.each([...STATES, ["escalated", devState("escalated", { phase: "P2" })] as [string, string]])(
    "at %s a Change that fails the Readiness Gate writes nothing",
    async (_step, state) => {
      const answered = { [ESC_FILE]: escalationYaml("open"), [DEC_FILE]: decisionYaml() };
      const extra = state.includes("escalated") ? answered : {};
      const root = await at(state, { ...(await failingV2()), ...extra });

      const result = await json(root, synced);

      expect(result.exitCode).toBe(1);
      expect(result.envelope.errors.map((e) => e.rule)).toEqual(["dev/readiness-failed"]);
      expect(result.envelope.errors[0]?.message).toContain("v2 fails the Readiness Gate");
      expect(await read(root, DEV_STATE)).toBe(state);
      if (state.includes("escalated")) {
        expect(await read(root, ESC_FILE)).toBe(escalationYaml("open"));
      }
    },
  );

  test("at escalated an unanswered Escalation refuses before the Readiness Gate", async () => {
    const state = devState("escalated", { phase: "P2" });
    const extra = { ...(await failingV2()), [ESC_FILE]: escalationYaml("open") };
    const root = await at(state, extra);

    const result = await json(root, synced);

    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["dev/escalation-unanswered"]);
    expect(await read(root, DEV_STATE)).toBe(state);
  });

  test("at finish the Change wins over an open code-fault Defect, which stays open", async () => {
    const state = devState("finish");
    const root = await at(state, { [DEF_FILE]: CODE_FAULT });
    const copy = await at(state, { [DEF_FILE]: CODE_FAULT });

    const result = await json(root, synced);
    const text = await cli(copy, synced);

    expect(result.envelope.data).toMatchObject({
      currentStep: "plan",
      movedToVersion: "v2",
      defects: [DEF_ID],
    });
    expect(result.envelope.data).not.toHaveProperty("currentPhase");
    expect(text.stdout).toBe(`code-fault ${DEF_ID} stays open\nDEV Step: plan (moved to v2)\n`);
    expect(await read(root, DEF_FILE)).toBe(CODE_FAULT);
  });

  describe("what the old version's records count for", () => {
    /** `verify` of `head` as the pull request of dev/<feature>, against a base at v2. */
    async function verifyRules(head: string, extra: Record<string, string> = {}) {
      const base = await repos.create(await devRepoFiles({ v2: true, extra }));
      const work = await repos.create({ "changed.txt": "M\tsrc/reset.ts\n" });
      const paths = ["--base-dir", base, "--changed-files", join(work, "changed.txt")];
      const trusted = ["--trusted-config", join(base, ".continuum/config.yaml")];
      const pr = ["--branch", `dev/${FEATURE}`, "--pr-author", "dana-dev"];
      const { envelope } = await json(head, ["verify", ...paths, ...trusted, ...pr]);
      return envelope.errors.map((e) => e.rule);
    }

    test("verify/stale-contract, sync, dev resume, dev plan on v2: no longer stale", async () => {
      const head = await at(STATES[1]?.[1] ?? "", { "p2.yaml": PLAN_V2 }, { v2: false });
      expect(await verifyRules(head)).toContain("verify/stale-contract");
      expect((await json(head, resume)).envelope.data).toHaveProperty("sync");
      const base = await repos.create(await devRepoFiles({ v2: true }));
      await cp(fileOf(base, V2_FILE), fileOf(head, V2_FILE)); // what the sync plan's merge brings

      expect((await json(head, synced)).exitCode).toBe(0);
      const planned = await json(head, ["dev", "plan", FEATURE, "--input", "p2.yaml"]);

      expect(planned.exitCode).toBe(0);
      expect(planned.envelope.data).toMatchObject({ contractVersion: "v2", currentPhase: "P1" });
      expect(await verifyRules(head)).not.toContain("verify/stale-contract");
    });

    const classify = (outcome: string, item: string) => {
      const id = "DEC-20261201-d0d0";
      const classification = `classification: { from: v1, to: v2, outcome: ${outcome}, items: [${item}] }`;
      const text = decisionYaml()
        .replace(DEC_ID, id)
        .replace(/^answers: .*$/m, classification);
      return { [`${FEATURE_DIR}/decisions/${id}.yaml`]: text };
    };
    const MID_WORK: [string, string, Record<string, string>][] = [
      ["implement", STATES[1]?.[1] ?? "", {}],
      [
        "escalated",
        devState("escalated", { phase: "P2" }),
        { [ESC_FILE]: escalationYaml("open"), [DEC_FILE]: decisionYaml() },
      ],
    ];

    // `verify` ignores a downgrade, so `dev resume` must too, or the DEV is stuck.
    test.each(MID_WORK)(
      "at %s a Change that a Decision downgrades still moves the DEV",
      async (_step, state, extra) => {
        const decisions = classify("clarification", "REQ-001.AC-02");
        const root = await at(state, { ...extra, ...decisions });
        expect(await verifyRules(root, decisions)).toContain("verify/stale-contract");

        const result = await json(root, synced);

        expect(result.envelope.data).toMatchObject({ currentStep: "plan", movedToVersion: "v2" });
        expect(await verifyRules(root, decisions)).not.toContain("verify/stale-contract");
      },
    );

    // `verify` does not report a raised class; moving on it only asks the DEV for more work.
    test.each(MID_WORK)(
      "at %s a Clarification that a Decision raises to a Change moves the DEV",
      async (_step, state, extra) => {
        const onBase = { ...(await clarifiedV2()), ...classify("change", "REQ-001") };
        const root = await at(state, { ...extra, ...onBase });
        expect(await verifyRules(root, onBase)).not.toContain("verify/stale-contract");

        const result = await json(root, synced);

        expect(result.envelope.data).toMatchObject({
          currentStep: "plan",
          contractVersion: "v2",
          movedToVersion: "v2",
        });
      },
    );

    test("work approved on v1 cannot pass verify for v2", async () => {
      const root = await at(withPasses(devState("finish"), "P1", "P2"), { "p2.yaml": PLAN_V2 });
      expect(await verifyRules(root)).toEqual(["verify/stale-contract"]);
      const atFinish = async () => {
        const state = await read(root, DEV_STATE);
        const forged = state.replace(/^currentStep: .*$/m, "currentStep: finish");
        await writeFile(fileOf(root, DEV_STATE), forged);
      };

      await cli(root, synced);
      const moved = await read(root, DEV_STATE);
      await atFinish(); // Even a DEV state forged to finish does not make v1's records count.
      expect(await verifyRules(root)).toEqual([
        "verify/plan-uncovered",
        "verify/gate-missing",
        "verify/gate-missing",
      ]);

      await writeFile(fileOf(root, DEV_STATE), moved);
      await cli(root, ["dev", "plan", FEATURE, "--input", "p2.yaml"]);
      await atFinish();
      expect(await verifyRules(root)).toEqual(["verify/gate-missing", "verify/gate-missing"]);
    });

    test("dev plan refuses the old plan and gate record has no phase to pass", async () => {
      const root = await at(STATES[1]?.[1] ?? "");
      await cli(root, synced);

      const plan = await json(root, ["dev", "plan", FEATURE, "--input", DEV_PLAN]);
      const gate = ["gate", "record", FEATURE, "--input", "-"];
      const record = await json(root, gate, "testsPassed: true\nfindings: []\n");

      expect(plan.envelope.errors[0]?.message).toContain("the plan is for password-reset v1");
      expect(record.envelope.errors[0]?.rule).toBe("dev/wrong-step");
      expect(await read(root, DEV_STATE)).toContain("currentStep: plan");
    });

    test("trace shows neither the old plan's phases nor the old version's files", async () => {
      const root = await at(withPasses(devState("finish"), "P1", "P2"), { "p2.yaml": PLAN_V2 });
      const trace = async () => {
        const { envelope } = await json(root, ["trace", FEATURE]);
        return envelope.data as { entries: { phase?: string; files: string[] }[]; gaps: unknown[] };
      };

      await cli(root, synced);
      const moved = await trace();
      await cli(root, ["dev", "plan", FEATURE, "--input", "p2.yaml"]);
      const planned = await trace();

      expect(moved.entries.map((e) => [e.phase, e.files])).toEqual(
        Array.from({ length: 3 }, () => [undefined, []]),
      );
      expect(planned.entries.map((e) => [e.phase, e.files])).toEqual([
        ["P1", []],
        ["P1", []],
        ["P2", []],
      ]);
      expect(planned.gaps).toHaveLength(3);
    });
  });
});
