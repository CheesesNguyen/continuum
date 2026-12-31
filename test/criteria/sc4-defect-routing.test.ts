import { cp, mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { stringifyYaml } from "../../src/io/yaml.ts";
import { captureOutput } from "../helpers/capture.ts";
import { passingContract } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// Phase 6 SC4 (P6-10): a failed case becomes a Defect that lands with its Role. Through the real
// commands on disk: an open code-fault or requirement-gap Defect on the base fails the DEV PR
// (`verify/defect-open`), a wrong-test one does not, and one only in the head does not count;
// `dev resume` takes a finished DEV back to the phase that completes the Defect's AC; a Tester
// PR passes only from a trusted Tester inside Tester-owned paths with a ready Test Spec.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const FEATURE = "password-reset";
const DIR = `.continuum/features/${FEATURE}`;
const STATE_FILE = `${DIR}/state/dev.yaml`;
const PLAN_FILE = `${DIR}/dev/plan.yaml`;
const SPEC_FILE = `${DIR}/test-spec.yaml`;
const TESTER_STATE = `${DIR}/state/tester.yaml`;
const TEST_FILE = "tests/continuum/reset.test.ts";
const DEF_ID = "DEF-20261201-a1b2";
const DEF_FILE = `${DIR}/defects/${DEF_ID}.yaml`;
const ESC_ID = "ESC-20261201-e5f6";
const ESC_FILE = `${DIR}/escalations/${ESC_ID}.yaml`;
const CONTRACT = stringifyYaml(await passingContract());
const CONFIG = `schemaVersion: 1
language: en
dev:
  testerTests: { dir: tests/continuum/, testers: [tess-tester] }
`;
const PLAN = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
phases:
  - { id: P1, title: Request, acs: [REQ-001.AC-01, REQ-001.AC-02] }
  - { id: P2, title: Expire, acs: [REQ-002.AC-01] }
`;
const gate = (phase: string) =>
  `  - { gate: phase-review, step: implement, contractVersion: v1, outcome: passed, at: "2026-11-30T11:00:00Z", findings: 0, phase: ${phase} }`;
const FINISHED = `schemaVersion: 1
role: DEV
feature: ${FEATURE}
workflow: dev
currentStep: finish
contractVersion: v1
gateResults:
${gate("P1")}
${gate("P2")}
`;
const defect = (classification: string, status = "open") => `schemaVersion: 1
id: ${DEF_ID}
feature: ${FEATURE}
contractVersion: v1
acId: REQ-002.AC-01
testCaseId: TC-003
classification: ${classification}
summary: An expired reset link is still accepted.
observed: A link created 31 minutes earlier opened the new-password screen.
expected: The link is rejected.
status: ${status}
createdAt: 2026-12-01T09:00:00Z
`;
const escalation = (status: string) => `schemaVersion: 1
id: ${ESC_ID}
feature: ${FEATURE}
raisedBy: Tester
ownerRole: DEV
question: The reset button has no stable locator.
origin: { step: automate, gate: locator }
relatesTo: [REQ-001.AC-01]
contractVersion: v1
status: ${status}
createdAt: 2026-12-01T09:00:00Z
`;
const testCase = (id: string, ac: string, automated: boolean) => `  - id: ${id}
    acs: [${ac}]
    kind: happy
    title: Case ${id}
    steps: [Do it]
    expected: [It works]
    automated: ${String(automated)}
    provenance: stated`;
const SPEC = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
cases:
${testCase("TC-001", "REQ-001.AC-01", true)}
${testCase("TC-002", "REQ-001.AC-02", false)}
${testCase("TC-003", "REQ-002.AC-01", false)}
`;
const TESTER_STATE_YAML = `schemaVersion: 1
role: Tester
feature: ${FEATURE}
workflow: tester
currentStep: automate
contractVersion: v1
gateResults: []
`;

type Files = Record<string, string>;

async function cli(cwd: string, args: readonly string[]) {
  const io = captureOutput(cwd);
  const exitCode = await run(args, { ...io.context, now: () => new Date("2026-12-01T10:00:00Z") });
  return { exitCode, stdout: io.stdout() };
}

async function write(root: string, files: Files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

async function publishedBase(files: Files = {}): Promise<string> {
  const root = await repos.create({
    ".continuum/config.yaml": CONFIG,
    [`${DIR}/contract.yaml`]: CONTRACT,
  });
  const published = await cli(root, ["publish", FEATURE]);
  if (published.exitCode !== 0) throw new Error(published.stdout);
  await write(root, files);
  return root;
}

interface Case {
  readonly base?: Files;
  readonly head?: Files;
  readonly changed: string;
  readonly branch: string;
  readonly author: string;
  /** Runs on the head after its files are written. */
  readonly prepare?: (head: string) => Promise<void>;
}

async function verifyCase(c: Case) {
  const base = await publishedBase(c.base);
  const head = await repos.create();
  await cp(join(base, ".continuum"), join(head, ".continuum"), { recursive: true });
  await write(head, c.head ?? {});
  await c.prepare?.(head);
  const work = await repos.create({ "changed.txt": c.changed });
  const out = await cli(head, [
    "verify",
    "--base-dir",
    base,
    "--trusted-config",
    join(base, ".continuum/config.yaml"),
    "--changed-files",
    join(work, "changed.txt"),
    "--branch",
    c.branch,
    "--pr-author",
    c.author,
    "--json",
  ]);
  const envelope = JSON.parse(out.stdout) as { errors: { rule: string; message: string }[] };
  return {
    exitCode: out.exitCode,
    rules: [...new Set(envelope.errors.map((e) => e.rule))],
    errors: envelope.errors,
  };
}

const devPr = (c: Partial<Case> = {}): Case => ({
  head: { [STATE_FILE]: FINISHED, [PLAN_FILE]: PLAN, ...c.head },
  changed: "M\tsrc/reset.ts\n",
  branch: `dev/${FEATURE}`,
  author: "dana-dev",
  ...(c.base === undefined ? {} : { base: c.base }),
  ...(c.changed === undefined ? {} : { changed: c.changed }),
});

const TESTER_CHANGED = [SPEC_FILE, TESTER_STATE, TEST_FILE, DEF_FILE]
  .map((p) => `A\t${p}\n`)
  .join("");

const testerPr = (c: Partial<Case> = {}): Case => ({
  head: {
    [SPEC_FILE]: SPEC,
    [TESTER_STATE]: TESTER_STATE_YAML,
    [TEST_FILE]: "test('TC-001 sends the email', () => {});\n",
    [DEF_FILE]: defect("code-fault"),
    ...c.head,
  },
  changed: c.changed ?? TESTER_CHANGED,
  branch: `tester/${FEATURE}`,
  author: c.author ?? "tess-tester",
  ...(c.base === undefined ? {} : { base: c.base }),
  ...(c.prepare === undefined ? {} : { prepare: c.prepare }),
});

describe("SC4: a Defect on the base routes the DEV PR by its classification", () => {
  test("no Defect: the DEV PR passes", async () => {
    expect((await verifyCase(devPr())).exitCode).toBe(0);
  });

  test.each(["code-fault", "requirement-gap"])("an open %s Defect fails it", async (kind) => {
    const out = await verifyCase(devPr({ base: { [DEF_FILE]: defect(kind) } }));
    expect(out).toMatchObject({ exitCode: 1, rules: ["verify/defect-open"] });
    expect(out.errors[0]?.message).toContain(DEF_ID);
  });

  test("an open wrong-test Defect does not block DEV", async () => {
    const out = await verifyCase(devPr({ base: { [DEF_FILE]: defect("wrong-test") } }));
    expect(out.exitCode).toBe(0);
  });

  test("a Defect only in the head does not count", async () => {
    const out = await verifyCase(
      devPr({
        head: { [DEF_FILE]: defect("code-fault") },
        changed: `M\tsrc/reset.ts\nA\t${DEF_FILE}\n`,
      }),
    );
    expect(out.rules).toEqual(["verify/tester-test-edited"]);
  });

  test("closing the Defect in the head fails both rules", async () => {
    const out = await verifyCase(
      devPr({
        base: { [DEF_FILE]: defect("code-fault") },
        head: { [DEF_FILE]: defect("code-fault", "closed") },
        changed: `M\tsrc/reset.ts\nM\t${DEF_FILE}\n`,
      }),
    );
    expect(out.rules).toEqual(["verify/defect-open", "verify/tester-test-edited"]);
  });

  test("deleting the Defect in the head still fails", async () => {
    const out = await verifyCase(
      devPr({ base: { [DEF_FILE]: defect("code-fault") }, changed: `D\t${DEF_FILE}\n` }),
    );
    expect(out.rules).toEqual(["verify/defect-open", "verify/tester-test-edited"]);
  });

  test("a DEV PR that edits the Test Spec fails tester-test-edited", async () => {
    const out = await verifyCase(devPr({ changed: `M\t${SPEC_FILE}\n` }));
    expect(out.rules).toEqual(["verify/tester-test-edited"]);
  });

  test("a Tester-raised Escalation open on the base and closed in the head still fails", async () => {
    const out = await verifyCase(
      devPr({
        base: { [ESC_FILE]: escalation("open") },
        head: { [ESC_FILE]: escalation("closed") },
      }),
    );
    expect(out.rules).toEqual(["verify/escalation-open"]);
  });

  test("a Tester-raised Escalation closed on the base passes", async () => {
    const out = await verifyCase(devPr({ base: { [ESC_FILE]: escalation("closed") } }));
    expect(out.exitCode).toBe(0);
  });
});

describe("SC4: the Tester PR that files the Defect", () => {
  test("from a trusted Tester, inside Tester-owned paths, with a ready spec: passes", async () => {
    expect(await verifyCase(testerPr())).toMatchObject({ exitCode: 0, rules: [] });
  });

  test("by a non-Tester fails tester-scope", async () => {
    const out = await verifyCase(testerPr({ author: "dana-dev" }));
    expect(out.rules).toEqual(["verify/tester-scope"]);
  });

  test("touching src/ fails tester-scope", async () => {
    const out = await verifyCase(testerPr({ changed: `${TESTER_CHANGED}M\tsrc/reset.ts\n` }));
    expect(out.rules).toEqual(["verify/tester-scope"]);
  });

  test("a rename from the Tester folder into src/ fails tester-scope", async () => {
    const out = await verifyCase(testerPr({ changed: `R100\t${TEST_FILE}\tsrc/reset.test.ts\n` }));
    expect(out.rules).toEqual(["verify/tester-scope"]);
  });

  test("a spec with an automated case no test names fails test-spec-not-ready", async () => {
    const out = await verifyCase(testerPr({ head: { [TEST_FILE]: "test('none', () => {});\n" } }));
    expect(out.rules).toEqual(["verify/test-spec-not-ready"]);
    expect(out.errors[0]?.message).toContain("test-spec/automated-missing");
  });

  test("a symlink in the Tester folder is refused, not followed", async () => {
    const outside = await repos.create({ "real.ts": "test('TC-001', () => {});\n" });
    const out = await verifyCase(
      testerPr({
        head: { [TEST_FILE]: "test('none', () => {});\n" },
        prepare: (head) => symlink(join(outside, "real.ts"), join(head, "tests/continuum/link.ts")),
      }),
    );
    expect(out.rules).toEqual(["verify/test-spec-not-ready"]);
    const messages = out.errors.map((e) => e.message.split(":")[0]);
    expect(messages.sort()).toEqual(["test-spec/automated-missing", "test-spec/tests-unreadable"]);
  });
});

describe("SC4: dev resume takes a finished DEV back to the Defect's phase", () => {
  const devRepo = (extra: Files, origin = true) =>
    publishedBase({
      [STATE_FILE]: FINISHED,
      [PLAN_FILE]: PLAN,
      ...(origin
        ? { ".git/config": '[remote "origin"]\n\turl = https://example.invalid/x.git\n' }
        : {}),
      ...extra,
    });
  const json = async (root: string, args: readonly string[]) => {
    const out = await cli(root, [...args, "--json"]);
    return {
      exitCode: out.exitCode,
      envelope: JSON.parse(out.stdout) as { data: Record<string, unknown> },
    };
  };

  test("without --synced it writes nothing and returns the sync plan", async () => {
    const root = await devRepo({ [DEF_FILE]: defect("code-fault") });
    const result = await json(root, ["dev", "resume", FEATURE]);
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ sync: { kind: "dev-sync" }, defects: [DEF_ID] });
    expect(await readFile(join(root, STATE_FILE), "utf8")).toBe(FINISHED);
  });

  test("with --synced it moves to implement at the phase that completes the AC", async () => {
    const root = await devRepo({ [DEF_FILE]: defect("code-fault") });
    const result = await json(root, ["dev", "resume", FEATURE, "--synced"]);
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({
      currentStep: "implement",
      currentPhase: "P2",
      defects: [DEF_ID],
    });
    const state = await readFile(join(root, STATE_FILE), "utf8");
    expect(state).toContain("currentStep: implement");
    expect(state).toContain("currentPhase: P2");
    expect(await readFile(join(root, DEF_FILE), "utf8")).toBe(defect("code-fault"));
  });

  test("text output names the Defect and the phase", async () => {
    const root = await devRepo({ [DEF_FILE]: defect("code-fault") });
    const out = await cli(root, ["dev", "resume", FEATURE, "--synced"]);
    expect(out.stdout).toBe(`code-fault ${DEF_ID}\nDEV Step: implement, phase P2\n`);
  });

  test("with no local Defect and no --synced it returns the sync plan and writes nothing", async () => {
    const root = await devRepo({});
    const result = await json(root, ["dev", "resume", FEATURE]);
    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({ sync: { kind: "dev-sync" }, answered: [] });
    expect(result.envelope.data).not.toHaveProperty("defects");
    expect(await readFile(join(root, STATE_FILE), "utf8")).toBe(FINISHED);
  });

  test("with --synced and still no Defect it is dev/wrong-step", async () => {
    const root = await devRepo({});
    const out = await cli(root, ["dev", "resume", FEATURE, "--synced", "--json"]);
    expect(out.exitCode).toBe(3);
    expect(out.stdout).toContain("dev/wrong-step");
  });

  test("with no origin remote and no Defect it is dev/wrong-step", async () => {
    const root = await devRepo({}, false);
    const out = await cli(root, ["dev", "resume", FEATURE, "--json"]);
    expect(out.exitCode).toBe(3);
    expect(out.stdout).toContain("dev/wrong-step");
  });

  test.each([
    ["requirement-gap", defect("requirement-gap")],
    ["wrong-test", defect("wrong-test")],
    ["a closed code-fault", defect("code-fault", "closed")],
  ])("%s Defect does not move it (dev/wrong-step)", async (_name, text) => {
    const root = await devRepo({ [DEF_FILE]: text });
    const out = await json(root, ["dev", "resume", FEATURE, "--synced"]);
    expect(out.exitCode).toBe(3);
    expect(await readFile(join(root, STATE_FILE), "utf8")).toBe(FINISHED);
  });
});
