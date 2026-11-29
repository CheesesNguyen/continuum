import { describe, expect, test } from "vitest";
import type { FeatureInput, Locate, LoadedFile } from "../../src/gate/integrity.ts";
import { checkIntegrity } from "../../src/gate/integrity.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { Defect } from "../../src/schemas/defect.ts";
import type { Escalation } from "../../src/schemas/escalation.ts";
import type { SignoffRecord } from "../../src/schemas/signoff.ts";
import type { TestSpec } from "../../src/schemas/test-spec.ts";
import type { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { buildVersion } from "../../src/version/publish.ts";

const DIR = ".continuum/features/alpha";
const CONTRACT_FILE = `${DIR}/contract.yaml`;
const DEC_ID = "DEC-20261129-aaaa";
const DEC_FILE = `${DIR}/decisions/${DEC_ID}.yaml`;
const ESC_ID = "ESC-20261129-bbbb";
const ESC_FILE = `${DIR}/escalations/${ESC_ID}.yaml`;
const DEF_ID = "DEF-20261129-cccc";
const DEF_FILE = `${DIR}/defects/${DEF_ID}.yaml`;
const STATE_FILE = `${DIR}/state/dev.yaml`;
const SIGNOFF_FILE = `${DIR}/signoffs/business-owner--v1.yaml`;
const TEST_SPEC_FILE = `${DIR}/test-spec.yaml`;
const CREATED_AT = "2026-11-29T10:00:00Z";

/** A locate stub: known paths (joined with ".") get a fixed line, others line 1; column 3. */
function locateAt(positions: Readonly<Record<string, number>> = {}): Locate {
  return (path) => ({ line: positions[path.map(String).join(".")] ?? 1, column: 3 });
}

function file<T>(path: string, value: T, positions?: Record<string, number>): LoadedFile<T> {
  return { file: path, value, locate: locateAt(positions) };
}

const baseContract: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      provenance: "stated",
      fields: [{ id: "REQ-001.FLD-01", name: "Email", type: "email", provenance: "stated" }],
      acceptanceCriteria: [
        { id: "REQ-001.AC-01", pattern: "ubiquitous", response: "r", provenance: "stated" },
      ],
    },
  ],
  messages: [{ id: "MSG-001", kind: "error", text: "t", provenance: "stated" }],
  supportingMaterial: [{ id: "SUP-001", kind: "note", title: "n" }],
  openQuestions: [
    {
      id: "OQ-001",
      kind: "question",
      question: "q?",
      relatesTo: ["REQ-001.AC-01"],
      resolvedBy: DEC_ID,
    },
  ],
};

const baseDecision: Decision = {
  schemaVersion: 1,
  id: DEC_ID,
  feature: "alpha",
  what: "w",
  raisedBy: "BA",
  decidedBy: "PO",
  why: "y",
  resolves: ["OQ-001"],
  relatesTo: ["REQ-001", "MSG-001"],
  createdAt: CREATED_AT,
  provenance: "stated",
  classification: { from: "v1", to: "v2", items: ["REQ-001.FLD-01"], outcome: "clarification" },
};

const baseEscalation: Escalation = {
  schemaVersion: 1,
  id: ESC_ID,
  feature: "alpha",
  raisedBy: "DEV",
  ownerRole: "BA",
  question: "q?",
  origin: { step: "implement" },
  relatesTo: ["REQ-001.AC-01", "OQ-001"],
  contractVersion: "v1",
  status: "open",
  createdAt: CREATED_AT,
};

const baseDefect: Defect = {
  schemaVersion: 1,
  id: DEF_ID,
  feature: "alpha",
  contractVersion: "v1",
  acId: "REQ-001.AC-01",
  testCaseId: "TC-001",
  classification: "code-fault",
  summary: "s",
  observed: "o",
  expected: "e",
  status: "open",
  createdAt: CREATED_AT,
};

/** v1 of the base Contract, listing no Decisions, so Decision edits in a test do not touch it. */
const baseVersion = (() => {
  const built = buildVersion({
    contract: baseContract,
    decisions: [],
    history: [],
    readiness: { passed: true, findings: 0 },
    now: new Date(CREATED_AT),
  });
  if ("refused" in built) throw new Error("expected v1");
  return built;
})();
const VERSION_FILE = `${DIR}/versions/v1.yaml`;

const baseSignoff: SignoffRecord = {
  schemaVersion: 1,
  feature: "alpha",
  reviewerId: "business-owner",
  reviewer: "Business owner",
  contractVersion: "v1",
  contentHash: baseVersion.contentHash,
  recordedAt: CREATED_AT,
  verification: "unverified",
};

const baseState: WorkflowState = {
  schemaVersion: 1,
  role: "DEV",
  feature: "alpha",
  workflow: "dev-implement",
  currentStep: "implement",
  gateResults: [],
};

const baseTestSpec: TestSpec = {
  schemaVersion: 1,
  feature: "alpha",
  contractVersion: "v1",
  cases: [
    {
      id: "TC-001",
      acs: ["REQ-001.AC-01"],
      kind: "happy",
      title: "t",
      steps: ["s"],
      expected: ["e"],
      provenance: "stated",
    },
  ],
};

function feature(overrides: Partial<FeatureInput> = {}): FeatureInput {
  return {
    id: "alpha",
    dir: DIR,
    contract: file(CONTRACT_FILE, baseContract),
    decisions: [file(DEC_FILE, baseDecision)],
    escalations: [file(ESC_FILE, baseEscalation)],
    defects: [file(DEF_FILE, baseDefect)],
    signoffs: [file(SIGNOFF_FILE, baseSignoff)],
    states: [file(STATE_FILE, baseState)],
    testSpec: file(TEST_SPEC_FILE, baseTestSpec),
    versions: [file(VERSION_FILE, baseVersion)],
    failed: new Set(),
    ...overrides,
  };
}

function rulesOf(input: FeatureInput) {
  return checkIntegrity([input]).map((f) => [f.rule, f.itemId, f.file, f.line]);
}

describe("checkIntegrity — Contract", () => {
  test("finds nothing in a consistent feature with every kind of file", () => {
    // Act
    const findings = checkIntegrity([feature()]);

    // Assert
    expect(findings).toEqual([]);
  });

  test("reports every repeat of an ID of any kind at the repeat, not the first one", () => {
    const contract: Contract = {
      ...baseContract,
      requirements: [...baseContract.requirements, ...baseContract.requirements],
      messages: [...baseContract.messages, ...baseContract.messages],
    };
    const positions = { "requirements.1.id": 20, "messages.1.id": 30, "requirements.0.id": 5 };

    const findings = checkIntegrity([
      feature({ contract: file(CONTRACT_FILE, contract, positions) }),
    ]);

    expect(findings.map((f) => [f.rule, f.itemId, f.line])).toEqual([
      ["integrity/duplicate-id", "REQ-001.AC-01", 1],
      ["integrity/duplicate-id", "REQ-001.FLD-01", 1],
      ["integrity/duplicate-id", "REQ-001", 20],
      ["integrity/duplicate-id", "MSG-001", 30],
    ]);
    expect(findings.find((f) => f.itemId === "REQ-001")?.message).toBe(
      'duplicate ID "REQ-001"; first used at line 5',
    );
  });

  test("reports an AC or Field whose prefix is not its parent Requirement", () => {
    const [requirement] = baseContract.requirements;
    if (requirement === undefined) throw new Error("fixture");
    const contract: Contract = {
      ...baseContract,
      requirements: [
        {
          ...requirement,
          fields: [{ id: "REQ-002.FLD-01", name: "Email", type: "email", provenance: "stated" }],
          acceptanceCriteria: [
            { id: "REQ-009.AC-01", pattern: "ubiquitous", response: "r", provenance: "stated" },
          ],
        },
      ],
      openQuestions: [],
    };
    const positions = {
      "requirements.0.fields.0.id": 11,
      "requirements.0.acceptanceCriteria.0.id": 12,
    };

    const findings = checkIntegrity([
      feature({
        contract: file(CONTRACT_FILE, contract, positions),
        decisions: [],
        escalations: [],
        defects: [],
        testSpec: undefined,
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.itemId, f.line, f.message])).toEqual([
      [
        "integrity/id-prefix",
        "REQ-002.FLD-01",
        11,
        '"REQ-002.FLD-01" is listed under "REQ-001", so its ID must start with "REQ-001."',
      ],
      [
        "integrity/id-prefix",
        "REQ-009.AC-01",
        12,
        '"REQ-009.AC-01" is listed under "REQ-001", so its ID must start with "REQ-001."',
      ],
    ]);
  });

  test("reports feature.id that differs from the folder name, as an invalid-file finding", () => {
    const contract = { ...baseContract, feature: { id: "beta", title: "Beta" } };

    const findings = checkIntegrity([
      feature({ contract: file(CONTRACT_FILE, contract, { "feature.id": 3 }) }),
    ]);

    expect(findings).toEqual([
      {
        rule: "integrity/feature-id",
        kind: "invalid",
        file: CONTRACT_FILE,
        line: 3,
        column: 3,
        message: 'feature.id is "beta" but the folder is "alpha"; they must match',
      },
    ]);
  });

  test("reports a feature folder whose name is not a valid feature ID", () => {
    const dir = ".continuum/features/Bad Name";

    const findings = checkIntegrity([
      feature({
        id: "Bad Name",
        dir,
        contract: undefined,
        decisions: [],
        escalations: [],
        defects: [],
        signoffs: [],
        states: [],
        testSpec: undefined,
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.line])).toEqual([
      ["integrity/feature-folder-name", "invalid", dir, undefined],
    ]);
    expect(findings[0]?.message).toMatch(/^feature folder "Bad Name" is not a valid feature ID: /);
  });

  test("quotes an interpolated value as JSON, so control characters arrive escaped", () => {
    const hostile = "beta\u001b]0;evil\u0007";
    const contract = { ...baseContract, feature: { id: hostile, title: "B" } };

    const findings = checkIntegrity([feature({ contract: file(CONTRACT_FILE, contract) })]);

    expect(findings.map((f) => f.message)).toEqual([
      String.raw`feature.id is "beta\u001b]0;evil\u0007" but the folder is "alpha"; they must match`,
    ]);
  });
});

describe("checkIntegrity — placement of item files", () => {
  const WRONG_POSITIONS = { id: 2, feature: 3 };

  test.each([
    [
      "Decision",
      DEC_ID,
      (path: string) => ({
        decisions: [file(path, { ...baseDecision, feature: "beta" }, WRONG_POSITIONS)],
      }),
    ],
    [
      "Escalation",
      ESC_ID,
      (path: string) => ({
        escalations: [file(path, { ...baseEscalation, feature: "beta" }, WRONG_POSITIONS)],
      }),
    ],
    [
      "Defect",
      DEF_ID,
      (path: string) => ({
        defects: [file(path, { ...baseDefect, feature: "beta" }, WRONG_POSITIONS)],
      }),
    ],
  ])("reports a %s whose file name or feature does not match", (label, id, build) => {
    // Arrange
    const wrongFile = `${DIR}/x/${id.slice(0, 4)}20261129-ffff.yaml`;

    // Act
    const findings = checkIntegrity([feature(build(wrongFile))]);

    // Assert
    expect(findings.map((f) => [f.rule, f.itemId, f.file, f.line, f.message])).toEqual([
      [
        "integrity/file-name",
        id,
        wrongFile,
        2,
        `${label} "${id}" must be stored as "${id}.yaml", not "${id.slice(0, 4)}20261129-ffff.yaml"`,
      ],
      [
        "integrity/wrong-feature",
        id,
        wrongFile,
        3,
        `${label} "${id}" has feature "beta" but is stored under feature "alpha"`,
      ],
    ]);
  });

  test("reports a Workflow state whose file name is not its role in lower case", () => {
    const wrongFile = `${DIR}/state/DEV.yaml`;

    const findings = checkIntegrity([
      feature({ states: [file(wrongFile, baseState, { role: 4 })] }),
    ]);

    expect(findings.map((f) => [f.rule, f.file, f.line, f.message])).toEqual([
      [
        "integrity/file-name",
        wrongFile,
        4,
        'Workflow state for role "DEV" must be stored as "dev.yaml", not "DEV.yaml"',
      ],
    ]);
  });

  test("reports a Sign-off record, Workflow state or Test Spec stored under another feature", () => {
    const beta = { feature: "beta" };

    const findings = checkIntegrity([
      feature({
        signoffs: [file(SIGNOFF_FILE, { ...baseSignoff, ...beta }, { feature: 2 })],
        states: [file(STATE_FILE, { ...baseState, ...beta }, { feature: 3 })],
        testSpec: file(TEST_SPEC_FILE, { ...baseTestSpec, ...beta }, { feature: 4 }),
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.file, f.line, f.message])).toEqual([
      [
        "integrity/wrong-feature",
        SIGNOFF_FILE,
        2,
        'Sign-off record has feature "beta" but is stored under feature "alpha"',
      ],
      [
        "integrity/wrong-feature",
        STATE_FILE,
        3,
        'Workflow state for role "DEV" has feature "beta" but is stored under feature "alpha"',
      ],
      [
        "integrity/wrong-feature",
        TEST_SPEC_FILE,
        4,
        'Test Spec has feature "beta" but is stored under feature "alpha"',
      ],
    ]);
  });

  test("reports Decision, Escalation and Defect IDs whose date does not exist", () => {
    const decision = { ...baseDecision, id: "DEC-20260231-aaaa" };
    const escalation = { ...baseEscalation, id: "ESC-20261131-bbbb" };
    const defect = { ...baseDefect, id: "DEF-20250229-cccc" };
    const at = (id: string, folder: string) => `${DIR}/${folder}/${id}.yaml`;

    const findings = checkIntegrity([
      feature({
        decisions: [
          file(DEC_FILE, baseDecision),
          file(at(decision.id, "decisions"), decision, { id: 2 }),
        ],
        escalations: [file(at(escalation.id, "escalations"), escalation, { id: 2 })],
        defects: [file(at(defect.id, "defects"), defect, { id: 2 })],
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.itemId, f.line, f.message])).toEqual([
      [
        "integrity/item-id-date",
        "DEC-20260231-aaaa",
        2,
        '"DEC-20260231-aaaa": 2026-02-31 is not a real calendar date',
      ],
      [
        "integrity/item-id-date",
        "DEF-20250229-cccc",
        2,
        '"DEF-20250229-cccc": 2025-02-29 is not a real calendar date',
      ],
      [
        "integrity/item-id-date",
        "ESC-20261131-bbbb",
        2,
        '"ESC-20261131-bbbb": 2026-11-31 is not a real calendar date',
      ],
    ]);
  });
});

describe("checkIntegrity — Sign-off records", () => {
  test("reports a Sign-off whose hash is not its version's hash", () => {
    const forged = { ...baseSignoff, contentHash: `sha256:${"0".repeat(64)}` };

    const findings = checkIntegrity([feature({ signoffs: [file(SIGNOFF_FILE, forged)] })]);

    expect(findings.map((f) => [f.rule, f.file])).toEqual([
      ["signoff/hash-mismatch", SIGNOFF_FILE],
    ]);
  });

  test("treats a feature loaded without versions (older callers) as having none", () => {
    const withoutVersions = Object.fromEntries(
      Object.entries(feature()).filter(([key]) => key !== "versions"),
    ) as unknown as FeatureInput;

    const findings = checkIntegrity([withoutVersions]);

    expect("versions" in withoutVersions).toBe(false);

    expect(findings.map((f) => f.rule)).toEqual(["signoff/unknown-version"]);
  });

  test("reports a Sign-off of a version that was never published", () => {
    // Act: the base feature has a Sign-off of v1; here v1 is absent
    const findings = checkIntegrity([feature({ versions: [] })]);

    // Assert
    expect(findings.map((f) => [f.rule, f.kind, f.file])).toEqual([
      ["signoff/unknown-version", "invalid", SIGNOFF_FILE],
    ]);
  });
});

describe("checkIntegrity — references", () => {
  test("reports references that point at nothing in the feature", () => {
    // Arrange
    const [question] = baseContract.openQuestions;
    const [testCase] = baseTestSpec.cases;
    if (question === undefined || testCase === undefined) throw new Error("fixture");
    const contract: Contract = {
      ...baseContract,
      openQuestions: [
        { ...question, relatesTo: ["REQ-001", "REQ-404"], resolvedBy: "DEC-20261129-ffff" },
      ],
    };
    const decision = { ...baseDecision, resolves: ["OQ-001", "OQ-404"], relatesTo: ["MSG-404"] };
    const escalation = {
      ...baseEscalation,
      relatesTo: ["REQ-001", "OQ-404"],
      resolvedBy: "DEC-20261129-ffff",
    };
    const defect = { ...baseDefect, acId: "REQ-001.AC-09" };
    const testSpec = {
      ...baseTestSpec,
      cases: [{ ...testCase, acs: ["REQ-001.AC-01", "REQ-002.AC-01"] }],
    };

    // Act
    const findings = checkIntegrity([
      feature({
        contract: file(CONTRACT_FILE, contract, {
          "openQuestions.0.relatesTo.1": 40,
          "openQuestions.0.resolvedBy": 41,
        }),
        decisions: [file(DEC_FILE, decision, { "resolves.1": 7, "relatesTo.0": 9 })],
        escalations: [file(ESC_FILE, escalation, { "relatesTo.1": 5, resolvedBy: 10 })],
        defects: [file(DEF_FILE, defect, { acId: 6 })],
        testSpec: file(TEST_SPEC_FILE, testSpec, { "cases.0.acs.1": 8 }),
      }),
    ]);

    // Assert
    expect(findings.map((f) => [f.rule, f.itemId, f.file, f.line])).toEqual([
      ["integrity/dangling-reference", "OQ-001", CONTRACT_FILE, 40],
      ["integrity/dangling-reference", "OQ-001", CONTRACT_FILE, 41],
      ["integrity/dangling-reference", DEC_ID, DEC_FILE, 7],
      ["integrity/dangling-reference", DEC_ID, DEC_FILE, 9],
      ["integrity/dangling-reference", DEF_ID, DEF_FILE, 6],
      ["integrity/dangling-reference", ESC_ID, ESC_FILE, 5],
      ["integrity/dangling-reference", ESC_ID, ESC_FILE, 10],
      ["integrity/dangling-reference", "TC-001", TEST_SPEC_FILE, 8],
    ]);
    expect(new Set(findings.map((f) => f.kind))).toEqual(new Set(["invalid"]));
  });

  test("names the missing target and the field in a dangling-reference message", () => {
    const decision = { ...baseDecision, relatesTo: ["MSG-404"] };
    const defect = { ...baseDefect, acId: "REQ-001.AC-09" };

    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, decision)], defects: [file(DEF_FILE, defect)] }),
    ]);

    expect(findings.map((f) => f.message)).toEqual([
      'relatesTo names "MSG-404", which does not exist in feature "alpha"',
      'acId names "REQ-001.AC-09", which does not exist in feature "alpha"',
    ]);
  });

  test("does not check classification.items (P1-19 checks them against the diff)", () => {
    const classification = { from: "v1", to: "v2", items: ["SUP-404"], outcome: "change" as const };
    const decision = { ...baseDecision, classification };

    const findings = checkIntegrity([feature({ decisions: [file(DEC_FILE, decision)] })]);

    expect(findings).toEqual([]);
  });

  test("a Decision file that failed to load skips only the checks that need the Decision list", () => {
    const [question] = baseContract.openQuestions;
    if (question === undefined) throw new Error("fixture");
    const contract: Contract = {
      ...baseContract,
      openQuestions: [{ ...question, relatesTo: ["REQ-404"], resolvedBy: "DEC-20261129-ffff" }],
    };
    const escalation = { ...baseEscalation, relatesTo: ["REQ-404"] };

    const findings = rulesOf(
      feature({
        contract: file(CONTRACT_FILE, contract, { "openQuestions.0.relatesTo.0": 3 }),
        decisions: [],
        escalations: [file(ESC_FILE, escalation, { "relatesTo.0": 4 })],
        failed: new Set(["decisions"]),
      }),
    );

    expect(findings).toEqual([
      ["integrity/dangling-reference", "OQ-001", CONTRACT_FILE, 3],
      ["integrity/dangling-reference", ESC_ID, ESC_FILE, 4],
    ]);
  });

  test("a broken Escalation does not hide the Decision → Open Question checks", () => {
    const decision = { ...baseDecision, resolves: ["OQ-404"] };

    const findings = rulesOf(
      feature({
        decisions: [file(DEC_FILE, decision, { "resolves.0": 6 })],
        escalations: [],
        failed: new Set(["escalations"]),
      }),
    );

    expect(findings).toEqual([["integrity/dangling-reference", DEC_ID, DEC_FILE, 6]]);
  });

  test("without a contract, checks no Contract-item references but still checks placement", () => {
    const decision = { ...baseDecision, feature: "beta", relatesTo: ["MSG-404"] };

    const findings = checkIntegrity([
      feature({
        contract: undefined,
        decisions: [file(DEC_FILE, decision)],
        failed: new Set(["contract"]),
      }),
    ]);

    expect(findings.map((f) => f.rule)).toEqual(["integrity/wrong-feature"]);
  });

  test("returns findings sorted by file and position across features", () => {
    const decision = { ...baseDecision, feature: "zeta" };
    const contract = { ...baseContract, feature: { id: "beta", title: "B" }, openQuestions: [] };

    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, decision)] }),
      feature({
        id: "aaa",
        dir: ".continuum/features/aaa",
        contract: file(".continuum/features/aaa/contract.yaml", contract),
        decisions: [],
        escalations: [],
        defects: [],
        signoffs: [],
        states: [],
        testSpec: undefined,
      }),
    ]);

    expect(findings.map((f) => f.file)).toEqual([
      ".continuum/features/aaa/contract.yaml",
      DEC_FILE,
    ]);
  });
});
