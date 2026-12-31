import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { stringifyYaml } from "../../src/io/yaml.ts";
import { captureOutput } from "../helpers/capture.ts";
import { failingContract, passingContract } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// Phase 5 SC5: `verify` fails a PR that skips Contract Ready, leaves an Escalation open, or
// removes a Continuum Gate; and nothing in the head tree can make a rule pass whose input is
// trusted (Tester list, exempt paths, extra checks, the Contract Version). Each case is a base
// checkout and a PR head on disk, run through the real command.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const FEATURE = "password-reset";
const DIR = `.continuum/features/${FEATURE}`;
const V1 = `${DIR}/versions/v1.yaml`;
const STATE_FILE = `${DIR}/state/dev.yaml`;
const PLAN_FILE = `${DIR}/dev/plan.yaml`;
const ESC_FILE = `${DIR}/escalations/ESC-20261130-a1b2.yaml`;
const DEC_ID = "DEC-20261130-c3d4";
const DEC_FILE = `${DIR}/decisions/${DEC_ID}.yaml`;
const CONTRACT = stringifyYaml(await passingContract());
const devConfig = (testers: string, rest: string) =>
  `schemaVersion: 1\nlanguage: en\ndev:\n  testerTests: { dir: tests/continuum/, testers: [${testers}] }\n${rest}`;
const TRUSTED_REST =
  "  planApproval: true\n  extraChecks: [security-review]\n  exemptPaths: [docs/]\n";
const BASE_CONFIG = devConfig("tess-tester", TRUSTED_REST);
const PLAN = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
phases:
  - { id: P1, title: Request, acs: [REQ-001.AC-01, REQ-001.AC-02] }
  - { id: P2, title: Expire, acs: [REQ-002.AC-01] }
`;
function result(gate: string, phase?: string): string {
  const step = phase === undefined ? "plan" : "implement";
  const tail = phase === undefined ? "" : `, phase: ${phase}`;
  return `  - { gate: ${gate}, step: ${step}, contractVersion: v1, outcome: passed, at: "2026-11-30T11:00:00Z", findings: 0${tail} }`;
}
const ALL_GATES = [
  result("plan-coverage"),
  result("plan-approval"),
  result("phase-review", "P1"),
  result("phase-review", "P2"),
  result("security-review", "P1"),
];
const state = (gates: readonly string[]) => `schemaVersion: 1
role: DEV
feature: ${FEATURE}
workflow: dev
currentStep: finish
contractVersion: v1
gateResults:
${gates.join("\n")}
`;
const ESCALATION = `schemaVersion: 1
id: ESC-20261130-a1b2
feature: ${FEATURE}
raisedBy: DEV
ownerRole: BA
question: Is the link single use?
origin: { step: implement, gate: phase-review }
contractVersion: v1
status: open
createdAt: 2026-11-30T09:00:00Z
`;
const ANSWERED = ESCALATION.replace(
  "status: open",
  "status: answered\nanswer: Yes.\nresolvedBy: DEC-20261130-c3d4",
);
const DECISION = `schemaVersion: 1
id: DEC-20261130-c3d4
feature: ${FEATURE}
what: A used link stops working.
raisedBy: DEV
decidedBy: BA
why: Single use.
createdAt: 2026-11-30T10:00:00Z
provenance: confirmed
answers: [ESC-20261130-a1b2]
`;

const OPEN_QUESTION = `openQuestions:
  - id: OQ-001
    kind: question
    question: Is there a limit per day?
    resolvedBy: null`;

async function cli(cwd: string, args: readonly string[]) {
  const io = captureOutput(cwd);
  const exitCode = await run(args, { ...io.context, now: () => new Date("2026-11-30T10:00:00Z") });
  return { exitCode, stdout: io.stdout() };
}

type Files = Record<string, string>;
type Edit = (base: string) => Promise<Files>;

interface Case {
  /** Files written into the head after it copies the base. */
  readonly head?: Files | Edit;
  /** The Contract published as v1; the passing one by default. */
  readonly contract?: string;
  /** Runs on the base after v1 is published. */
  readonly base?: (base: string) => Promise<void>;
  readonly changed?: string;
  readonly branch?: string;
}

async function write(root: string, files: Files) {
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
}

/** Rewrites v1's recorded Gate result to a pass; `readiness` is outside the content hash. */
async function forgeReadiness(base: string) {
  const text = await readFile(join(base, V1), "utf8");
  const forged = text.replace(/passed: false\n( +)findings: 4/, "passed: true\n$1findings: 0");
  if (forged === text) throw new Error("v1 records no failed Gate to forge");
  await writeFile(join(base, V1), forged);
}

async function publishedBase(contract = CONTRACT): Promise<string> {
  const base = await repos.create({
    ".continuum/config.yaml": BASE_CONFIG,
    [`${DIR}/contract.yaml`]: contract,
  });
  const published = await cli(base, ["publish", FEATURE]);
  if (published.exitCode !== 0) throw new Error(published.stdout);
  return base;
}

/** Builds the trees and runs verify; returns the exit code and the distinct rule codes. */
async function verifyCase(c: Case = {}) {
  const base = await publishedBase(c.contract);
  const head = await repos.create();
  await cp(join(base, ".continuum"), join(head, ".continuum"), { recursive: true });
  const headFiles = typeof c.head === "function" ? await c.head(base) : (c.head ?? {});
  await write(head, { [STATE_FILE]: state(ALL_GATES), [PLAN_FILE]: PLAN, ...headFiles });
  await c.base?.(base);
  const work = await repos.create({ "changed.txt": c.changed ?? "M\tsrc/reset.ts\n" });
  const out = await cli(head, [
    "verify",
    "--base-dir",
    base,
    "--trusted-config",
    join(base, ".continuum/config.yaml"),
    "--changed-files",
    join(work, "changed.txt"),
    "--branch",
    c.branch ?? `dev/${FEATURE}`,
    "--pr-author",
    "dana-dev",
    "--json",
  ]);
  const envelope = JSON.parse(out.stdout) as { errors: { rule: string }[] };
  return { exitCode: out.exitCode, rules: [...new Set(envelope.errors.map((e) => e.rule))] };
}

describe("SC5: verify fails a PR that skips the protocol", () => {
  test("the clean DEV pull request passes", async () => {
    expect(await verifyCase()).toEqual({ exitCode: 0, rules: [] });
  });

  test("skipping Contract Ready: a version not on the base branch", async () => {
    const out = await verifyCase({
      head: { [STATE_FILE]: state(ALL_GATES).replaceAll("v1", "v2") },
    });
    expect(out.rules).toContain("verify/not-handed-off");
    expect(out.exitCode).toBe(1);
  });

  test("skipping Contract Ready: the head edits the published version", async () => {
    const out = await verifyCase({
      head: async (base) => ({
        [V1]: (await readFile(join(base, V1), "utf8")).replace("30 minutes", "300 minutes"),
      }),
    });
    expect(out.rules).toContain("verify/not-handed-off");
  });

  test("skipping Contract Ready: v1 fails the Readiness Gate and claims it passed", async () => {
    const out = await verifyCase({
      contract: stringifyYaml(await failingContract()),
      head: async (base) => {
        await forgeReadiness(base);
        return { [V1]: await readFile(join(base, V1), "utf8") };
      },
    });
    expect(out).toEqual({ exitCode: 1, rules: ["verify/readiness-failed"] });
  });

  test("v1 fails the Readiness Gate, the base's v2 passes and is a Clarification", async () => {
    const open = CONTRACT.replace("openQuestions: []", OPEN_QUESTION);
    const out = await verifyCase({
      contract: open,
      base: async (base) => {
        await write(base, {
          [`${DIR}/contract.yaml`]: open.replace("resolvedBy: null", `resolvedBy: ${DEC_ID}`),
          [DEC_FILE]: DECISION.replace("answers: [ESC-20261130-a1b2]", "resolves: [OQ-001]"),
        });
        const published = await cli(base, ["publish", FEATURE]);
        if (published.exitCode !== 0) throw new Error(published.stdout);
      },
    });
    expect(out).toEqual({ exitCode: 0, rules: [] });
  });

  test("a newer base version that is a Change", async () => {
    const out = await verifyCase({
      base: async (base) => {
        const changed = CONTRACT.replace("older than 30", "older than 10");
        await writeFile(join(base, DIR, "contract.yaml"), changed);
        const published = await cli(base, ["publish", FEATURE]);
        if (published.exitCode !== 0) throw new Error(published.stdout);
      },
    });
    expect(out.rules).toEqual(["verify/stale-contract"]);
  });

  test("an Escalation left open", async () => {
    const out = await verifyCase({ head: { [ESC_FILE]: ESCALATION } });
    expect(out.rules).toEqual(["verify/escalation-open"]);
  });

  test("an Escalation marked answered by a Decision that is only in the head", async () => {
    const out = await verifyCase({ head: { [ESC_FILE]: ANSWERED, [DEC_FILE]: DECISION } });
    expect(out.rules).toEqual(["verify/escalation-open"]);
  });

  test("an Escalation answered by a Decision on the base branch passes", async () => {
    const out = await verifyCase({
      base: (base) => write(base, { [DEC_FILE]: DECISION }),
      head: { [ESC_FILE]: ANSWERED, [DEC_FILE]: DECISION },
    });
    expect(out).toEqual({ exitCode: 0, rules: [] });
  });

  test("removing a Gate: a Phase Gate never passed", async () => {
    const gates = ALL_GATES.filter((g) => !g.includes("phase: P2"));
    const out = await verifyCase({ head: { [STATE_FILE]: state(gates) } });
    expect(out.rules).toEqual(["verify/gate-missing"]);
  });

  test("removing a Gate: the trusted extra check never ran", async () => {
    const gates = ALL_GATES.filter((g) => !g.includes("security-review"));
    const out = await verifyCase({ head: { [STATE_FILE]: state(gates) } });
    expect(out.rules).toEqual(["verify/gate-missing"]);
  });

  test("removing a Gate: the head config drops the extra check and plan approval", async () => {
    const gates = ALL_GATES.filter(
      (g) => !g.includes("security-review") && !g.includes("plan-approval"),
    );
    const out = await verifyCase({
      head: {
        ".continuum/config.yaml": devConfig("tess-tester", "  exemptPaths: [docs/]\n"),
        [STATE_FILE]: state(gates),
      },
    });
    expect(out.rules).toEqual(["verify/gate-loosened", "verify/gate-missing"]);
  });

  test("a plan that leaves an AC uncovered", async () => {
    const out = await verifyCase({
      head: { [PLAN_FILE]: PLAN.replace(/ {2}- \{ id: P2[^\n]*\n/, "") },
    });
    expect(out.rules).toContain("verify/plan-uncovered");
  });

  test("CI files changed", async () => {
    const out = await verifyCase({ changed: "M\t.github/workflows/continuum-verify.yml\n" });
    expect(out.rules).toEqual(["verify/ci-changed"]);
  });

  test("code from a branch that is not dev/<feature>", async () => {
    const out = await verifyCase({ branch: "quick-fix" });
    expect(out.rules).toEqual(["verify/no-feature"]);
  });

  test("a BA pull request that touches code", async () => {
    const out = await verifyCase({ branch: `ba/${FEATURE}`, changed: "M\tsrc/a.ts\n" });
    expect(out.rules).toEqual(["verify/handoff-scope", "verify/no-feature"]);
  });
});

describe("SC5: nothing in the head makes a trusted rule pass", () => {
  test("a head that drops a Tester and edits a Tester test fails both rules", async () => {
    const out = await verifyCase({
      head: { ".continuum/config.yaml": devConfig("dana-dev", TRUSTED_REST) },
      changed: "M\ttests/continuum/reset.test.ts\nM\tsrc/reset.ts\n",
    });
    expect(out.rules).toEqual(["verify/gate-loosened", "verify/tester-test-edited"]);
    expect(out.exitCode).toBe(1);
  });

  test("a Tester list present only in the head has no effect", async () => {
    const out = await verifyCase({
      head: { ".continuum/config.yaml": devConfig("tess-tester, dana-dev", TRUSTED_REST) },
      changed: "A\ttests/continuum/new.test.ts\n",
    });
    expect(out.rules).toContain("verify/tester-test-edited");
  });

  test("an exempt path present only in the head has no effect", async () => {
    const rest =
      "  planApproval: true\n  extraChecks: [security-review]\n  exemptPaths: [docs/, src/]\n";
    const out = await verifyCase({
      branch: "quick-fix",
      head: { ".continuum/config.yaml": devConfig("tess-tester", rest) },
    });
    expect(out.rules).toContain("verify/no-feature");
  });

  test("a trusted exempt path lets a docs-only PR through from any branch", async () => {
    const out = await verifyCase({ branch: "docs-typo", changed: "M\tdocs/guide.md\n" });
    expect(out).toEqual({ exitCode: 0, rules: [] });
  });

  test("Gate results forged in the head cannot pass a version not on the base", async () => {
    const out = await verifyCase({
      head: {
        [STATE_FILE]: state(ALL_GATES).replaceAll("v1", "v7"),
        [PLAN_FILE]: PLAN.replace("v1", "v7"),
      },
    });
    expect(out.rules).toContain("verify/not-handed-off");
  });
});
