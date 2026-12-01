import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { parse } from "yaml";
import type { HeadFeature, VerifyFeature, VerifyInput } from "../../src/gate/verify.ts";
import { verify } from "../../src/gate/verify.ts";
import { isTesterOwnedPath, isTesterOwnedPathExact } from "../../src/gate/tester-paths.ts";
import { Config } from "../../src/schemas/config.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { Defect } from "../../src/schemas/defect.ts";
import type { Escalation } from "../../src/schemas/escalation.ts";
import type { TestSpec } from "../../src/schemas/test-spec.ts";
import type { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { buildVersion } from "../../src/version/publish.ts";

// P6-10: the Tester rules of `verify` on loaded trees. Pure. For each rule a pass and a fail,
// and the head-tree bypasses: a non-Tester author, a DEV PR editing Tester files, a Defect or a
// closure only in the head, renames, case and unicode folds, `..` and backslashes.

const FIXTURES = join(import.meta.dirname, "..", "fixtures", "synthetic");
const CONTRACT = Contract.parse(parse(readFileSync(join(FIXTURES, "minimal-valid.yaml"), "utf8")));
const FEATURE = "password-reset";
const DIR = `.continuum/features/${FEATURE}`;
const NOW = new Date("2026-11-30T10:00:00Z");
const TESTER = "tess-tester";
const DEV = "dana-dev";
const ESC = "ESC-20261201-e5f6";

const built = buildVersion({
  contract: CONTRACT,
  decisions: [],
  history: [],
  readiness: { passed: true, findings: 0 },
  now: NOW,
});
if ("refused" in built) throw new Error("unexpected");
const V1: ContractVersion = built;

const CONFIG = Config.parse({
  schemaVersion: 1,
  language: "en",
  dev: { testerTests: { dir: "tests/continuum/", testers: [TESTER] } },
});

const SPEC: TestSpec = {
  schemaVersion: 1,
  feature: FEATURE,
  contractVersion: "v1",
  cases: [
    ["TC-001", "REQ-001.AC-01", true],
    ["TC-002", "REQ-001.AC-02", false],
    ["TC-003", "REQ-002.AC-01", false],
  ].map(([id, ac, automated]) => ({
    id: id as string,
    acs: [ac as string],
    kind: "happy" as const,
    title: "A case",
    steps: ["Do it"],
    expected: ["It works"],
    automated: automated as boolean,
    provenance: "stated" as const,
  })),
};
const TESTS = [{ path: "tests/continuum/reset.test.ts", text: "test('TC-001', () => {});" }];

const defect = (overrides: Partial<Defect> = {}): Defect => ({
  schemaVersion: 1,
  id: "DEF-20261201-a1b2",
  feature: FEATURE,
  contractVersion: "v1",
  acId: "REQ-002.AC-01",
  testCaseId: "TC-003",
  classification: "code-fault",
  summary: "An expired link is accepted.",
  observed: "Accepted.",
  expected: "Rejected.",
  status: "open",
  createdAt: "2026-12-01T09:00:00Z",
  ...overrides,
});

const testerEscalation = (overrides: Partial<Escalation> = {}): Escalation => ({
  schemaVersion: 1,
  id: ESC,
  feature: FEATURE,
  raisedBy: "Tester",
  ownerRole: "DEV",
  question: "No locator for the reset button.",
  origin: { step: "automate", gate: "locator" },
  contractVersion: "v1",
  status: "open",
  createdAt: "2026-12-01T09:00:00Z",
  ...overrides,
});

const STATE: WorkflowState = {
  schemaVersion: 1,
  role: "DEV",
  feature: FEATURE,
  workflow: "dev",
  currentStep: "finish",
  contractVersion: "v1",
  gateResults: [
    ...["P1", "P2"].map((phase) => ({
      gate: "phase-review",
      step: "implement",
      contractVersion: "v1",
      outcome: "passed" as const,
      at: "2026-11-30T11:00:00Z",
      findings: 0,
      phase,
    })),
  ],
};

const base = (overrides: Partial<VerifyFeature> = {}): VerifyFeature => ({
  id: FEATURE,
  versions: [V1],
  decisions: [],
  versionBytes: new Map([["v1", JSON.stringify(V1)]]),
  escalations: [],
  defects: [],
  ...overrides,
});

const head = (overrides: Partial<HeadFeature> = {}): HeadFeature => ({
  ...base(),
  testSpec: SPEC,
  devState: STATE,
  devPlan: {
    schemaVersion: 1,
    feature: FEATURE,
    contractVersion: "v1",
    phases: [
      { id: "P1", title: "Request", acs: ["REQ-001.AC-01", "REQ-001.AC-02"] },
      { id: "P2", title: "Expire", acs: ["REQ-002.AC-01"] },
    ],
  },
  ...overrides,
});

const TESTER_PATHS = [
  `${DIR}/test-spec.yaml`,
  `${DIR}/state/tester.yaml`,
  `${DIR}/test-runs/RUN-20261201-a1b2.yaml`,
  `${DIR}/defects/DEF-20261201-a1b2.yaml`,
  "tests/continuum/reset.test.ts",
];

function testerInput(overrides: Partial<VerifyInput> = {}): VerifyInput {
  return {
    changedPaths: TESTER_PATHS,
    branch: `tester/${FEATURE}`,
    prAuthor: TESTER,
    trustedConfig: CONFIG,
    headConfig: CONFIG,
    base: base(),
    head: head(),
    headTests: { files: TESTS, refused: [] },
    ...overrides,
  };
}

function devInput(overrides: Partial<VerifyInput> = {}): VerifyInput {
  return {
    changedPaths: ["src/reset.ts", `${DIR}/state/dev.yaml`],
    branch: `dev/${FEATURE}`,
    prAuthor: DEV,
    trustedConfig: CONFIG,
    headConfig: CONFIG,
    base: base(),
    head: head(),
    ...overrides,
  };
}

const rules = (i: VerifyInput): string[] => [...new Set(verify(i).map((f) => f.rule))];

describe("isTesterOwnedPath (protecting side)", () => {
  test.each([
    ["tests/continuum/a.ts", true],
    [`${DIR}/test-spec.yaml`, true],
    [`${DIR}/test-runs/RUN-20261201-a1b2.yaml`, true],
    [`${DIR}/defects/DEF-20261201-a1b2.yaml`, true],
    [".continuum/features/other/defects/x.yaml", true],
    [`${DIR}/state/tester.yaml`, false],
    [`${DIR}/test-spec.yaml/extra`, false],
    [`${DIR}/state/dev.yaml`, false],
    [".continuum/features/test-spec.yaml", false],
    ["src/test-spec.yaml", false],
    [".CONTINUUM/Features/x/DEFECTS/a.yaml", true],
    [".continuum/features/x/../x/defects/a.yaml", true],
    [".continuum\\features\\x\\test-spec.yaml", true],
    [".continuum/features/x/teſt-spec.yaml", true],
  ])("%s → %s", (path, expected) => {
    expect(isTesterOwnedPath(path, "tests/continuum/")).toBe(expected);
  });

  test("scoped to a feature when given", () => {
    expect(isTesterOwnedPath(".continuum/features/other/test-spec.yaml", "t/", FEATURE)).toBe(
      false,
    );
  });
});

describe("isTesterOwnedPathExact (allowing side)", () => {
  test.each([
    ["tests/continuum/a.ts", true],
    [`${DIR}/test-spec.yaml`, true],
    [`${DIR}/defects/DEF-20261201-a1b2.yaml`, true],
    ["Tests/continuum/a.ts", false],
    [`${DIR.toUpperCase()}/test-spec.yaml`, false],
    [".continuum/features/other/test-spec.yaml", false],
    ["tests/continuum/../../src/a.ts", false],
    ["tests/continuum/./a.ts", false],
    ["tests\\continuum\\a.ts", false],
    ["tests/continuum//a.ts", false],
    ["tests/continuum/a\u0007.ts", false],
  ])("%s → %s", (path, expected) => {
    expect(isTesterOwnedPathExact(path, "tests/continuum/", FEATURE)).toBe(expected);
  });
});

describe("verify on a tester/<feature> pull request", () => {
  test("a clean Tester pull request passes", () => {
    expect(verify(testerInput())).toEqual([]);
  });

  test("DEV rules do not run on it (no DEV state needed)", () => {
    const i = testerInput({ head: head({ devState: undefined, devPlan: undefined }) });
    expect(verify(i)).toEqual([]);
  });

  test("a Tester-raised Escalation file is in scope", () => {
    const path = `${DIR}/escalations/${ESC}.yaml`;
    const i = testerInput({
      changedPaths: [path],
      head: head({ escalations: [testerEscalation()] }),
    });
    expect(verify(i)).toEqual([]);
  });
});

describe("verify/tester-scope", () => {
  test.each([
    ["a non-Tester author", { prAuthor: DEV }],
    ["no author", { prAuthor: undefined }],
    [
      "a Tester listed only in the head config",
      {
        prAuthor: DEV,
        headConfig: Config.parse({
          schemaVersion: 1,
          language: "en",
          dev: { testerTests: { testers: [TESTER, DEV] } },
        }),
      },
    ],
    ["a feature not on the base", { base: undefined }],
  ])("%s fails", (_name, overrides: Partial<VerifyInput>) => {
    expect(rules(testerInput(overrides))).toContain("verify/tester-scope");
  });

  test.each([
    ["code", "src/reset.ts"],
    ["the DEV state", `${DIR}/state/dev.yaml`],
    ["the DEV plan", `${DIR}/dev/plan.yaml`],
    ["the contract", `${DIR}/contract.yaml`],
    ["a published version", `${DIR}/versions/v1.yaml`],
    ["a Decision", `${DIR}/decisions/DEC-20261201-a1b2.yaml`],
    ["the config", ".continuum/config.yaml"],
    ["another feature's Test Spec", ".continuum/features/other/test-spec.yaml"],
    ["a case-folded Tester path", "Tests/Continuum/a.ts"],
    ["a unicode-folded Test Spec", `${DIR}/teſt-spec.yaml`],
    ["a path escaping with ..", "tests/continuum/../../src/reset.ts"],
    ["a backslash path", "tests\\continuum\\..\\..\\src\\a.ts"],
    ["a git-quoted path outside", '"src/\\303\\244.ts"'],
  ])("changing %s fails", (_name, path) => {
    const i = testerInput({ changedPaths: [path] });
    expect(rules(i)).toContain("verify/tester-scope");
  });

  test("a rename out of the Tester folder fails on its target", () => {
    const i = testerInput({ changedPaths: ["tests/continuum/a.ts", "src/a.ts"] });
    const found = verify(i).filter((f) => f.rule === "verify/tester-scope");
    expect(found.map((f) => f.file)).toEqual(["src/a.ts"]);
  });

  test("a DEV-raised Escalation fails", () => {
    const i = testerInput({
      changedPaths: [`${DIR}/escalations/${ESC}.yaml`],
      head: head({ escalations: [testerEscalation({ raisedBy: "DEV" })] }),
    });
    expect(rules(i)).toContain("verify/tester-scope");
  });

  test("a DEV-raised base Escalation relabelled Tester in the head fails", () => {
    const i = testerInput({
      changedPaths: [`${DIR}/escalations/${ESC}.yaml`],
      base: base({ escalations: [testerEscalation({ raisedBy: "DEV" })] }),
      head: head({ escalations: [testerEscalation()] }),
    });
    expect(rules(i)).toContain("verify/tester-scope");
  });

  test("a deleted Escalation (absent from the head) fails", () => {
    const i = testerInput({ changedPaths: [`${DIR}/escalations/${ESC}.yaml`] });
    expect(rules(i)).toContain("verify/tester-scope");
  });

  test("a Tester folder moved only in the head config has no effect", () => {
    const moved = Config.parse({
      schemaVersion: 1,
      language: "en",
      dev: { testerTests: { dir: "src/", testers: [TESTER] } },
    });
    expect(rules(testerInput({ changedPaths: ["src/a.ts"], headConfig: moved }))).toContain(
      "verify/tester-scope",
    );
  });

  test("CI files are still refused", () => {
    const i = testerInput({ changedPaths: [".github/workflows/continuum-verify.yml"] });
    expect(rules(i)).toEqual(["verify/ci-changed", "verify/tester-scope"]);
  });
});

describe("verify/test-spec-not-ready", () => {
  const codes = (i: VerifyInput): string[] =>
    verify(i)
      .filter((f) => f.rule === "verify/test-spec-not-ready")
      .map((f) => f.message.split(":")[0] ?? "");

  test("no Test Spec fails", () => {
    expect(rules(testerInput({ head: head({ testSpec: undefined }) }))).toContain(
      "verify/test-spec-not-ready",
    );
  });

  test("an uncovered AC fails with test-spec/ac-uncovered", () => {
    const spec = { ...SPEC, cases: SPEC.cases.slice(0, 2) };
    expect(codes(testerInput({ head: head({ testSpec: spec }) }))).toContain(
      "test-spec/ac-uncovered",
    );
  });

  test("an automated case with no test fails with test-spec/automated-missing", () => {
    const i = testerInput({ headTests: { files: [], refused: [] } });
    expect(codes(i)).toEqual(["test-spec/automated-missing"]);
  });

  test("a test naming an unknown case fails", () => {
    const files = [...TESTS, { path: "tests/continuum/x.ts", text: "TC-099" }];
    expect(codes(testerInput({ headTests: { files, refused: [] } }))).toEqual([
      "test-spec/test-unknown-case",
    ]);
  });

  test("a spec on a version only in the head fails", () => {
    const spec = { ...SPEC, contractVersion: "v2" };
    const v2Head = head({ testSpec: spec, versions: [V1, { ...V1, version: "v2" }] });
    expect(codes(testerInput({ head: v2Head }))).toEqual(["test-spec/wrong-version"]);
  });

  test("an AC added only in the head's copy of the version does not count", () => {
    const headContract = {
      ...CONTRACT,
      requirements: CONTRACT.requirements.map((r) => ({
        ...r,
        acceptanceCriteria: r.acceptanceCriteria.slice(0, 1),
      })),
    };
    const spec = { ...SPEC, cases: SPEC.cases.slice(0, 1) };
    const forged = head({ testSpec: spec, versions: [{ ...V1, contract: headContract }] });
    expect(
      codes(testerInput({ head: forged, headTests: { files: TESTS, refused: [] } })),
    ).toContain("test-spec/ac-uncovered");
  });

  test("a refused test file is reported", () => {
    const refused = [
      {
        rule: "test-spec/tests-unreadable" as const,
        itemId: "tests/continuum/l.ts",
        file: "tests/continuum/l.ts",
        message: "tests/continuum/l.ts: is a symlink",
      },
    ];
    expect(codes(testerInput({ headTests: { files: TESTS, refused } }))).toEqual([
      "test-spec/tests-unreadable",
    ]);
  });
});

describe("verify/tester-test-edited (widened to Tester-owned paths)", () => {
  test.each([
    ["the Test Spec", `${DIR}/test-spec.yaml`],
    ["a TestRun", `${DIR}/test-runs/RUN-20261201-a1b2.yaml`],
    ["a Defect", `${DIR}/defects/DEF-20261201-a1b2.yaml`],
    ["another feature's Defect", ".continuum/features/other/defects/DEF-20261201-a1b2.yaml"],
    ["a case-folded Defect", `${DIR}/DEFECTS/DEF-20261201-a1b2.yaml`],
    ["a quoted unicode-folded Test Spec", `"${DIR}/te\\305\\277t-spec.yaml"`],
    ["a Defect through ..", `${DIR}/dev/../defects/DEF-20261201-a1b2.yaml`],
  ])("a DEV PR changing %s fails", (_name, path) => {
    expect(rules(devInput({ changedPaths: [path] }))).toContain("verify/tester-test-edited");
  });

  test("the DEV's own records pass", () => {
    expect(verify(devInput())).toEqual([]);
  });
});

describe("verify/defect-open", () => {
  test("an open code-fault Defect on the base fails the DEV PR", () => {
    const found = verify(devInput({ base: base({ defects: [defect()] }) }));
    expect(found.map((f) => f.rule)).toEqual(["verify/defect-open"]);
    expect(found[0]?.file).toBe(`${DIR}/defects/DEF-20261201-a1b2.yaml`);
  });

  test("an open requirement-gap Defect on the base fails", () => {
    const i = devInput({
      base: base({ defects: [defect({ classification: "requirement-gap" })] }),
    });
    expect(rules(i)).toEqual(["verify/defect-open"]);
  });

  test.each([
    ["a wrong-test Defect", defect({ classification: "wrong-test" })],
    ["a closed Defect", defect({ status: "closed" })],
    ["a fixed Defect", defect({ status: "fixed" })],
    ["a Defect on an AC the version lacks", defect({ acId: "REQ-009.AC-01" })],
  ])("%s does not block", (_name, d) => {
    expect(verify(devInput({ base: base({ defects: [d] }) }))).toEqual([]);
  });

  test("a Defect only in the head does not count", () => {
    expect(verify(devInput({ head: head({ defects: [defect()] }) }))).toEqual([]);
  });

  test("closing it only in the head does not pass", () => {
    const i = devInput({
      base: base({ defects: [defect()] }),
      head: head({ defects: [defect({ status: "closed" })] }),
    });
    expect(rules(i)).toEqual(["verify/defect-open"]);
  });

  test("a head state naming a version not on the base still sees every open Defect", () => {
    const i = devInput({
      base: base({ defects: [defect()] }),
      head: head({ devState: { ...STATE, contractVersion: "v9" } }),
    });
    expect(rules(i)).toContain("verify/defect-open");
  });

  test("a head with no DEV state still sees the Defect", () => {
    const i = devInput({
      base: base({ defects: [defect()] }),
      head: head({ devState: undefined }),
    });
    expect(rules(i)).toContain("verify/defect-open");
  });
});

describe("verify/escalation-open with Tester-raised Escalations", () => {
  test("open on the base and closed only in the head still fails", () => {
    const i = devInput({
      base: base({ escalations: [testerEscalation()] }),
      head: head({ escalations: [testerEscalation({ status: "closed" })] }),
    });
    expect(rules(i)).toEqual(["verify/escalation-open"]);
  });

  test("open on the base and deleted in the head still fails", () => {
    const i = devInput({ base: base({ escalations: [testerEscalation()] }) });
    expect(rules(i)).toEqual(["verify/escalation-open"]);
  });

  test("open on the base and relabelled DEV-raised in the head still fails", () => {
    const i = devInput({
      base: base({ escalations: [testerEscalation()] }),
      head: head({
        escalations: [testerEscalation({ raisedBy: "DEV", status: "closed" })],
      }),
    });
    expect(rules(i)).toContain("verify/escalation-open");
  });

  test("closed on the base passes", () => {
    const i = devInput({ base: base({ escalations: [testerEscalation({ status: "closed" })] }) });
    expect(verify(i)).toEqual([]);
  });

  test("answered by a base Decision (a requirement gap) passes", () => {
    const decision: Decision = {
      schemaVersion: 1,
      id: "DEC-20261201-c3d4",
      feature: FEATURE,
      what: "A link expires after 30 minutes.",
      raisedBy: "Tester",
      decidedBy: "BA",
      why: "As stated.",
      createdAt: "2026-12-01T10:00:00Z",
      provenance: "confirmed",
      answers: [ESC],
    };
    const gap = testerEscalation({ ownerRole: "BA", origin: { step: "verify", gate: "test-run" } });
    const i = devInput({ base: base({ escalations: [gap], decisions: [decision] }) });
    expect(verify(i)).toEqual([]);
  });

  test("a Decision only in the head does not settle it", () => {
    const i = devInput({ base: base({ escalations: [testerEscalation()] }) });
    expect(rules(i)).toEqual(["verify/escalation-open"]);
  });

  test("a case variant of raisedBy on the base still counts as Tester-raised", () => {
    const i = devInput({ base: base({ escalations: [testerEscalation({ raisedBy: "TESTER" })] }) });
    expect(rules(i)).toEqual(["verify/escalation-open"]);
  });
});
