import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import type { HeadFeature, VerifyFeature, VerifyInput } from "../../src/gate/verify.ts";
import { verify } from "../../src/gate/verify.ts";
import { unquoteGitPath } from "../../src/gate/verify-rules/paths.ts";
import { Config } from "../../src/schemas/config.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { DevPlan } from "../../src/schemas/dev-plan.ts";
import type { Escalation } from "../../src/schemas/escalation.ts";
import type { GateResult, WorkflowState } from "../../src/schemas/workflow-state.ts";
import { buildVersion } from "../../src/version/publish.ts";

// The `verify` rules on loaded trees (P5-11): pure, one passing and one failing case per rule.

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "synthetic");
const CONTRACT = Contract.parse(parse(readFileSync(join(FIXTURES, "minimal-valid.yaml"), "utf8")));
const FEATURE = "password-reset";
const NOW = new Date("2026-11-30T10:00:00Z");
const ESC = "ESC-20261130-a1b2";
const DEC = "DEC-20261130-c3d4";

function publish(contract: Contract, history: ContractVersion[]): ContractVersion {
  const built = buildVersion({
    contract,
    decisions: [],
    history,
    readiness: { passed: true, findings: 0 },
    now: NOW,
  });
  if ("refused" in built) throw new Error("versions must differ");
  return built;
}

const withAc = (response: string): Contract => ({
  ...CONTRACT,
  requirements: CONTRACT.requirements.map((r) => ({
    ...r,
    acceptanceCriteria: r.acceptanceCriteria.map((ac) =>
      ac.id === "REQ-002.AC-01" ? { ...ac, response } : ac,
    ),
  })),
});
const withPriority = (): Contract => ({
  ...CONTRACT,
  requirements: CONTRACT.requirements.map((r) =>
    r.id === "REQ-001" ? { ...r, priority: "P2" } : r,
  ),
});

const V1 = publish(CONTRACT, []);
const V2_CHANGE = publish(withAc("reject a reset link older than 10 minutes"), [V1]);
const V2_CLARIFICATION = publish(withPriority(), [V1]);
const textOf = (v: ContractVersion): string => JSON.stringify(v);

const CONFIG = Config.parse({ schemaVersion: 1, language: "en" });
const DEV_CONFIG = Config.parse({
  schemaVersion: 1,
  language: "en",
  dev: {
    testerTests: { dir: "tests/continuum/", testers: ["tess-tester"] },
    planApproval: true,
    extraChecks: ["security-review"],
    exemptPaths: ["docs/"],
  },
});
const configWith = (dev: Record<string, unknown>): Config =>
  Config.parse({ schemaVersion: 1, language: "en", dev });

const PLAN: DevPlan = {
  schemaVersion: 1,
  feature: FEATURE,
  contractVersion: "v1",
  phases: [
    { id: "P1", title: "Request", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
    { id: "P2", title: "Expire", acs: ["REQ-002.AC-01"] },
  ],
};

const result = (gate: string, outcome: GateResult["outcome"], phase?: string): GateResult => ({
  gate,
  step: phase === undefined ? "plan" : "implement",
  contractVersion: "v1",
  outcome,
  at: "2026-11-30T11:00:00Z",
  findings: 0,
  ...(phase === undefined ? {} : { phase }),
});

const STATE: WorkflowState = {
  schemaVersion: 1,
  role: "DEV",
  feature: FEATURE,
  workflow: "dev",
  currentStep: "finish",
  contractVersion: "v1",
  gateResults: [
    result("plan-coverage", "passed"),
    result("phase-review", "passed", "P1"),
    result("phase-review", "passed", "P2"),
  ],
};
const ADDED_GATES_PASSED: WorkflowState = {
  ...STATE,
  gateResults: [
    ...STATE.gateResults,
    result("plan-approval", "passed"),
    result("security-review", "passed", "P1"),
  ],
};

const escalation = (overrides: Partial<Escalation> = {}): Escalation => ({
  schemaVersion: 1,
  id: ESC,
  feature: FEATURE,
  raisedBy: "DEV",
  ownerRole: "BA",
  question: "Is the link single use?",
  origin: { step: "implement", gate: "phase-review" },
  contractVersion: "v1",
  status: "answered",
  answer: "Yes.",
  resolvedBy: DEC,
  createdAt: "2026-11-30T09:00:00Z",
  ...overrides,
});
const OPEN = escalation({ status: "open", answer: undefined, resolvedBy: undefined });

const DECISION: Decision = {
  schemaVersion: 1,
  id: DEC,
  feature: FEATURE,
  what: "A used link stops working.",
  raisedBy: "DEV",
  decidedBy: "BA",
  why: "Single use.",
  createdAt: "2026-11-30T10:00:00Z",
  provenance: "confirmed",
  answers: [ESC],
};

const base = (overrides: Partial<VerifyFeature> = {}): VerifyFeature => ({
  id: FEATURE,
  versions: [V1],
  decisions: [],
  versionBytes: new Map([["v1", textOf(V1)]]),
  escalations: [],
  defects: [],
  ...overrides,
});

const head = (overrides: Partial<HeadFeature> = {}): HeadFeature => ({
  ...base(),
  testSpec: undefined,
  devState: STATE,
  devPlan: PLAN,
  ...overrides,
});

function input(overrides: Partial<VerifyInput> = {}): VerifyInput {
  return {
    changedPaths: ["src/reset.ts", `.continuum/features/${FEATURE}/state/dev.yaml`],
    branch: `dev/${FEATURE}`,
    prAuthor: "dana-dev",
    trustedConfig: CONFIG,
    headConfig: CONFIG,
    base: base(),
    head: head(),
    ...overrides,
  };
}

const rules = (i: VerifyInput): string[] => verify(i).map((f) => f.rule);

describe("verify: a clean DEV pull request", () => {
  test("has no finding", () => {
    expect(verify(input())).toEqual([]);
  });

  test("with added Gates all passed has no finding", () => {
    const i = input({
      trustedConfig: DEV_CONFIG,
      headConfig: DEV_CONFIG,
      head: head({ devState: ADDED_GATES_PASSED }),
    });
    expect(verify(i)).toEqual([]);
  });
});

describe("verify/no-feature", () => {
  test("code from a branch that is not dev/<feature> fails", () => {
    expect(rules(input({ branch: "feature/x" }))).toContain("verify/no-feature");
  });

  test("code with no branch given fails", () => {
    expect(rules(input({ branch: undefined }))).toContain("verify/no-feature");
  });

  test("dev/<feature> for a feature not on the base branch fails", () => {
    const i = input({ branch: "dev/other-feature", base: undefined, head: undefined });
    expect(rules(i)).toEqual(["verify/no-feature"]);
  });

  test("only .continuum/ and trusted exempt paths pass from any branch", () => {
    const trusted = configWith({ exemptPaths: ["docs/"] });
    const i = input({
      branch: "fix/typo",
      changedPaths: ["docs/readme.md", ".continuum/config.yaml"],
      trustedConfig: trusted,
      headConfig: trusted,
    });
    expect(verify(i)).toEqual([]);
  });

  test("an exempt path present only in the head config has no effect", () => {
    const headOnly = configWith({ exemptPaths: ["src/"] });
    const i = input({ branch: "fix/typo", changedPaths: ["src/a.ts"], headConfig: headOnly });
    expect(rules(i)).toContain("verify/no-feature");
  });

  test("an exempt prefix never covers a path with ..", () => {
    const trusted = configWith({ exemptPaths: ["docs/"] });
    const i = input({
      branch: "x",
      changedPaths: ["docs/../src/a.ts"],
      trustedConfig: trusted,
      headConfig: trusted,
    });
    expect(rules(i)).toContain("verify/no-feature");
  });
});

describe("verify/handoff-scope", () => {
  test("a ba/<feature> pull request touching code fails", () => {
    const i = input({ branch: `ba/${FEATURE}`, changedPaths: ["src/a.ts", ".continuum/x.yaml"] });
    expect(rules(i)).toContain("verify/handoff-scope");
  });

  test("a ba/<feature> pull request inside .continuum/ passes", () => {
    const i = input({
      branch: `ba/${FEATURE}`,
      changedPaths: [".continuum/features/a/contract.yaml"],
    });
    expect(verify(i)).toEqual([]);
  });
});

describe("verify/ci-changed", () => {
  test.each([
    ".github/workflows/continuum-verify.yml",
    ".github/workflows/Continuum-Verify.yaml",
    ".github/continuum/settings.json",
  ])("%s fails", (path) => {
    expect(rules(input({ changedPaths: [path] }))).toContain("verify/ci-changed");
  });

  test("another workflow passes", () => {
    const found = rules(input({ changedPaths: [".github/workflows/build.yml"] }));
    expect(found).not.toContain("verify/ci-changed");
  });
});

describe("verify/tester-test-edited", () => {
  const trusted = configWith({ testerTests: { testers: ["tess-tester"] } });

  test("a DEV editing a Tester test fails", () => {
    const i = input({
      changedPaths: ["tests/continuum/reset.test.ts"],
      trustedConfig: trusted,
      headConfig: trusted,
    });
    expect(rules(i)).toContain("verify/tester-test-edited");
  });

  test("a trusted Tester may edit it, whatever the login's case", () => {
    const i = input({
      changedPaths: ["tests/continuum/reset.test.ts"],
      prAuthor: "Tess-Tester",
      trustedConfig: configWith({
        testerTests: { testers: ["tess-tester"] },
        exemptPaths: ["tests/continuum/"],
      }),
      headConfig: configWith({
        testerTests: { testers: ["tess-tester"] },
        exemptPaths: ["tests/continuum/"],
      }),
    });
    expect(verify(i)).toEqual([]);
  });

  test("with no author given, a Tester test edit fails", () => {
    const i = input({ changedPaths: ["tests/continuum/a.ts"], prAuthor: undefined });
    expect(rules(i)).toContain("verify/tester-test-edited");
  });

  test("a Tester listed only in the head config has no effect", () => {
    const headOnly = configWith({ testerTests: { testers: ["tess-tester", "dana-dev"] } });
    const i = input({
      changedPaths: ["tests/continuum/a.ts"],
      trustedConfig: trusted,
      headConfig: headOnly,
    });
    expect(rules(i)).toContain("verify/tester-test-edited");
  });

  test("a folder moved only in the head config has no effect", () => {
    const moved = configWith({ testerTests: { dir: "elsewhere/", testers: ["tess-tester"] } });
    const i = input({
      changedPaths: ["tests/continuum/a.ts"],
      trustedConfig: trusted,
      headConfig: moved,
    });
    expect(rules(i)).toContain("verify/tester-test-edited");
  });

  test.each([
    ["a deletion inside the folder", "tests/continuum/old.test.ts"],
    ["a case-folded path", "Tests/Continuum/a.ts"],
    ["a git-quoted non-ASCII path", '"tests/continuum/\\303\\244.ts"'],
    ["a backslash path", "tests\\continuum\\a.ts"],
    ["a path through ./", "./tests/continuum/a.ts"],
  ])("%s fails", (_name, path) => {
    expect(rules(input({ changedPaths: [path] }))).toContain("verify/tester-test-edited");
  });
});

describe("verify/gate-loosened", () => {
  const trustedDev = DEV_CONFIG.dev ?? {};
  const code = (headConfig: Config): VerifyInput =>
    input({
      changedPaths: ["src/a.ts"],
      trustedConfig: DEV_CONFIG,
      headConfig,
      head: head({ devState: ADDED_GATES_PASSED }),
    });

  test.each([
    ["turns planApproval off", { ...trustedDev, planApproval: false }],
    ["drops planApproval", { ...trustedDev, planApproval: undefined }],
    ["removes an extra check", { ...trustedDev, extraChecks: [] }],
    ["removes a Tester", { ...trustedDev, testerTests: { dir: "tests/continuum/", testers: [] } }],
    [
      "moves the Tester folder",
      { ...trustedDev, testerTests: { dir: "t/", testers: ["tess-tester"] } },
    ],
    ["changes exemptPaths", { ...trustedDev, exemptPaths: ["docs/", "src/"] }],
  ])("a code pull request that %s fails", (_name, dev) => {
    expect(rules(code(configWith(dev)))).toContain("verify/gate-loosened");
  });

  test("a code pull request that drops dev fails", () => {
    expect(rules(code(CONFIG))).toContain("verify/gate-loosened");
  });

  test("tightening passes", () => {
    const tighter = configWith({
      ...trustedDev,
      extraChecks: ["security-review", "license-check"],
      testerTests: { dir: "tests/continuum/", testers: ["tess-tester", "tom-tester"] },
    });
    expect(verify(code(tighter))).toEqual([]);
  });

  test("a config-only pull request may loosen", () => {
    const i = input({
      branch: "config/relax",
      changedPaths: [".continuum/config.yaml"],
      trustedConfig: DEV_CONFIG,
      headConfig: CONFIG,
    });
    expect(verify(i)).toEqual([]);
  });

  test("a head that drops a Tester and edits a Tester test fails both rules", () => {
    const dropped = configWith({
      ...trustedDev,
      testerTests: { dir: "tests/continuum/", testers: ["dana-dev"] },
    });
    const i = input({
      changedPaths: ["tests/continuum/reset.test.ts", "src/a.ts"],
      trustedConfig: DEV_CONFIG,
      headConfig: dropped,
      prAuthor: "dana-dev",
      head: head({ devState: ADDED_GATES_PASSED }),
    });
    const found = rules(i);
    expect(found).toContain("verify/gate-loosened");
    expect(found).toContain("verify/tester-test-edited");
  });
});

describe("verify/not-handed-off", () => {
  test("a DEV version missing from the base fails", () => {
    const state = { ...STATE, contractVersion: "v2" };
    expect(rules(input({ head: head({ devState: state }) }))).toContain("verify/not-handed-off");
  });

  test("a head copy that differs from the base copy fails", () => {
    const h = head({ versionBytes: new Map([["v1", `${textOf(V1)} `]]) });
    expect(rules(input({ head: h }))).toContain("verify/not-handed-off");
  });

  test("a head with no copy of the version fails", () => {
    const h = head({ versionBytes: new Map() });
    expect(rules(input({ head: h }))).toContain("verify/not-handed-off");
  });

  test("a state naming no version fails", () => {
    const state: WorkflowState = { ...STATE };
    delete (state as { contractVersion?: string }).contractVersion;
    expect(rules(input({ head: head({ devState: state }) }))).toContain("verify/not-handed-off");
  });
});

describe("verify/stale-contract", () => {
  const withV2 = (v2: ContractVersion): VerifyFeature =>
    base({
      versions: [V1, v2],
      versionBytes: new Map([
        ["v1", textOf(V1)],
        ["v2", textOf(v2)],
      ]),
    });

  test("a newer base version that is a Change fails", () => {
    expect(rules(input({ base: withV2(V2_CHANGE) }))).toContain("verify/stale-contract");
  });

  test("a newer base version that is only a Clarification passes", () => {
    expect(verify(input({ base: withV2(V2_CLARIFICATION) }))).toEqual([]);
  });
});

describe("verify/escalation-open", () => {
  test("an open Escalation fails", () => {
    const h = head({ escalations: [OPEN] });
    expect(rules(input({ head: h }))).toContain("verify/escalation-open");
  });

  test("answered with a base Decision that answers it passes", () => {
    const i = input({
      base: base({ decisions: [DECISION] }),
      head: head({ escalations: [escalation()], decisions: [DECISION] }),
    });
    expect(verify(i)).toEqual([]);
  });

  test("answered without resolvedBy fails", () => {
    const h = head({ escalations: [escalation({ resolvedBy: undefined })] });
    const i = input({ base: base({ decisions: [DECISION] }), head: h });
    expect(rules(i)).toContain("verify/escalation-open");
  });

  test("a Decision present only in the head does not answer it", () => {
    const h = head({ escalations: [escalation()], decisions: [DECISION] });
    expect(rules(input({ head: h }))).toContain("verify/escalation-open");
  });

  test("a base Decision that does not name it in answers fails", () => {
    const other = { ...DECISION, answers: ["ESC-20261130-ffff"] };
    const i = input({
      base: base({ decisions: [other] }),
      head: head({ escalations: [escalation()] }),
    });
    expect(rules(i)).toContain("verify/escalation-open");
  });

  test("closed is held to the same link as answered", () => {
    const h = head({ escalations: [escalation({ status: "closed", resolvedBy: undefined })] });
    expect(rules(input({ head: h }))).toContain("verify/escalation-open");
  });
});

describe("verify/plan-uncovered", () => {
  test("a plan leaving an AC uncovered fails", () => {
    const plan = { ...PLAN, phases: PLAN.phases.slice(0, 1) };
    expect(rules(input({ head: head({ devPlan: plan }) }))).toContain("verify/plan-uncovered");
  });

  test("a missing plan fails", () => {
    expect(rules(input({ head: head({ devPlan: undefined }) }))).toContain("verify/plan-uncovered");
  });

  test("a plan for another version fails", () => {
    const plan = { ...PLAN, contractVersion: "v2" };
    expect(rules(input({ head: head({ devPlan: plan }) }))).toContain("verify/plan-uncovered");
  });

  test("coverage is checked against the base copy, not the head copy", () => {
    const headV1 = {
      ...V1,
      contract: { ...V1.contract, requirements: V1.contract.requirements.slice(0, 1) },
    };
    const plan = { ...PLAN, phases: PLAN.phases.slice(0, 1) };
    const h = head({ versions: [headV1], devPlan: plan });
    expect(rules(input({ head: h }))).toContain("verify/plan-uncovered");
  });
});

describe("verify/gate-missing", () => {
  const withResults = (gateResults: GateResult[], step = "finish"): HeadFeature =>
    head({ devState: { ...STATE, currentStep: step, gateResults } });

  test("a state not at finish fails", () => {
    const h = withResults(STATE.gateResults, "implement");
    expect(rules(input({ head: h }))).toContain("verify/gate-missing");
  });

  test("no DEV state fails", () => {
    expect(rules(input({ head: head({ devState: undefined }) }))).toContain("verify/gate-missing");
  });

  test("a phase with no passed Phase Gate fails", () => {
    const h = withResults(STATE.gateResults.slice(0, 2));
    expect(rules(input({ head: h }))).toContain("verify/gate-missing");
  });

  test("a phase whose last Phase Gate failed fails", () => {
    const h = withResults([...STATE.gateResults, result("phase-review", "failed", "P2")]);
    expect(rules(input({ head: h }))).toContain("verify/gate-missing");
  });

  test("a pass after a failure passes", () => {
    const h = withResults([
      result("phase-review", "passed", "P1"),
      result("phase-review", "failed", "P2"),
      result("phase-review", "passed", "P2"),
    ]);
    expect(verify(input({ head: h }))).toEqual([]);
  });

  test("a pass recorded for another Contract Version does not count", () => {
    const old = { ...result("phase-review", "passed", "P2"), contractVersion: "v9" };
    const h = withResults([result("phase-review", "passed", "P1"), old]);
    expect(rules(input({ head: h }))).toContain("verify/gate-missing");
  });

  test("a trusted extra check with no passed result fails", () => {
    const i = input({
      trustedConfig: DEV_CONFIG,
      headConfig: DEV_CONFIG,
      head: withResults([...STATE.gateResults, result("plan-approval", "passed")]),
    });
    expect(rules(i)).toEqual(["verify/gate-missing"]);
  });

  test("a trusted plan approval with no passed result fails", () => {
    const i = input({
      trustedConfig: DEV_CONFIG,
      headConfig: DEV_CONFIG,
      head: withResults([...STATE.gateResults, result("security-review", "passed", "P1")]),
    });
    expect(rules(i)).toEqual(["verify/gate-missing"]);
  });

  test("added Gates present only in the head config are not required", () => {
    const i = input({ headConfig: DEV_CONFIG, changedPaths: [".continuum/config.yaml"] });
    expect(verify(i)).toEqual([]);
  });
});

describe("unquoteGitPath", () => {
  test.each([
    ["plain/path.ts", "plain/path.ts"],
    ['"a\\tb"', "a\tb"],
    ['"q\\"x\\\\y"', 'q"x\\y'],
    ['"\\303\\244"', "ä"],
    ['"bad\\q"', '"bad\\q"'],
    ['"', '"'],
  ])("%s → %s", (raw, expected) => {
    expect(unquoteGitPath(raw)).toBe(expected);
  });
});
