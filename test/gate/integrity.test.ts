import { describe, expect, test } from "vitest";
import type { FeatureInput, Locate, LoadedFile } from "../../src/gate/integrity.ts";
import { checkIntegrity } from "../../src/gate/integrity.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { Defect } from "../../src/schemas/defect.ts";
import type { DevPlan } from "../../src/schemas/dev-plan.ts";
import type { Escalation } from "../../src/schemas/escalation.ts";
import type { SignoffRecord } from "../../src/schemas/signoff.ts";
import type { TestRun } from "../../src/schemas/test-run.ts";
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

/** v2: the base Contract with REQ-001.FLD-01 changed to `text`, so the field is a v1 → v2 difference. */
const baseV2 = (() => {
  const [requirement] = baseContract.requirements;
  if (requirement === undefined) throw new Error("fixture");
  const field = {
    id: "REQ-001.FLD-01",
    name: "Email",
    type: "text" as const,
    provenance: "stated" as const,
  };
  const built = buildVersion({
    contract: { ...baseContract, requirements: [{ ...requirement, fields: [field] }] },
    decisions: [],
    history: [baseVersion],
    readiness: { passed: true, findings: 0 },
    now: new Date(CREATED_AT),
  });
  if ("refused" in built) throw new Error("expected v2");
  return built;
})();
const V2_FILE = `${DIR}/versions/v2.yaml`;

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

  test("checks classification.items against the diff, never as a dangling reference", () => {
    const classification = { from: "v1", to: "v2", items: ["SUP-404"], outcome: "change" as const };
    const decision = { ...baseDecision, classification };
    const versions = [file(VERSION_FILE, baseVersion), file(V2_FILE, baseV2)];

    const findings = checkIntegrity([feature({ decisions: [file(DEC_FILE, decision)], versions })]);

    expect(findings.map((f) => f.rule)).toEqual(["classification/item-not-in-diff"]);
  });

  test("classification.items: [feature] with no header difference is item-not-in-diff", () => {
    const classification = { from: "v1", to: "v2", items: ["feature"], outcome: "change" as const };
    const decision = { ...baseDecision, classification };
    const versions = [file(VERSION_FILE, baseVersion), file(V2_FILE, baseV2)];

    const findings = checkIntegrity([feature({ decisions: [file(DEC_FILE, decision)], versions })]);

    expect(findings.map((f) => [f.rule, f.itemId])).toEqual([
      ["classification/item-not-in-diff", DEC_ID],
    ]);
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

describe("checkIntegrity — classification Decisions", () => {
  const DEC_2 = "DEC-20261129-dddd";
  const DEC_2_FILE = `${DIR}/decisions/${DEC_2}.yaml`;
  const VERSIONS = [file(VERSION_FILE, baseVersion), file(V2_FILE, baseV2)];
  const classified = (
    id: string,
    classification: NonNullable<Decision["classification"]>,
    createdAt = CREATED_AT,
  ): Decision => ({ ...baseDecision, id, resolves: [], createdAt, classification });
  const downgrade = {
    from: "v1",
    to: "v2",
    items: ["REQ-001.FLD-01"],
    outcome: "clarification" as const,
  };

  test("a classification of a real v1 → v2 difference is valid", () => {
    const decision = classified(DEC_ID, downgrade);

    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, decision)], versions: VERSIONS }),
    ]);

    expect(findings).toEqual([]);
  });

  test("reports from or to with no versions/<v>.yaml at the version it names", () => {
    const decision = classified(DEC_ID, { ...downgrade, from: "v2", to: "v3" });

    const findings = checkIntegrity([
      feature({
        decisions: [file(DEC_FILE, decision, { "classification.to": 7 })],
        versions: VERSIONS,
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.kind, f.itemId, f.line, f.message])).toEqual([
      [
        "classification/unknown-version",
        "invalid",
        DEC_ID,
        7,
        'classification.to names "v3", which has no versions/v3.yaml',
      ],
    ]);
  });

  test("an unknown version is not reported while a version file failed to load", () => {
    const decision = classified(DEC_ID, { ...downgrade, to: "v3" });

    const findings = checkIntegrity([
      feature({
        decisions: [file(DEC_FILE, decision)],
        versions: VERSIONS,
        failed: new Set(["versions"]),
      }),
    ]);

    expect(findings.map((f) => f.rule)).not.toContain("classification/unknown-version");
  });

  test("reports each listed item that is not a difference between from and to", () => {
    const decision = classified(DEC_ID, { ...downgrade, items: ["REQ-001.FLD-01", "MSG-001"] });

    const findings = checkIntegrity([
      feature({
        decisions: [file(DEC_FILE, decision, { "classification.items.1": 9 })],
        versions: VERSIONS,
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.line, f.message])).toEqual([
      [
        "classification/item-not-in-diff",
        9,
        'classification.items names "MSG-001", which is not a difference between v1 and v2',
      ],
    ]);
  });

  test("reports both Decisions of a same-time tie on one item, even when a later Decision lists it", () => {
    const later = "DEC-20261129-eeee";
    const decisions = [
      file(DEC_FILE, classified(DEC_ID, downgrade), { createdAt: 4 }),
      file(
        DEC_2_FILE,
        classified(DEC_2, { ...downgrade, outcome: "change" }, "2026-11-29T10:00:00.000Z"),
        {
          createdAt: 5,
        },
      ),
      file(`${DIR}/decisions/${later}.yaml`, classified(later, downgrade, "2026-11-29T11:00:00Z")),
    ];

    const findings = checkIntegrity([feature({ decisions, versions: VERSIONS })]);

    expect(findings.map((f) => [f.rule, f.itemId, f.line, f.message])).toEqual([
      [
        "classification/same-time",
        DEC_ID,
        4,
        `classification of "REQ-001.FLD-01" (v1 to v2) is also set by "${DEC_2}" at the same createdAt, so neither can be ordered; give one of them a different createdAt (until then the item counts as a change)`,
      ],
      [
        "classification/same-time",
        DEC_2,
        5,
        `classification of "REQ-001.FLD-01" (v1 to v2) is also set by "${DEC_ID}" at the same createdAt, so neither can be ordered; give one of them a different createdAt (until then the item counts as a change)`,
      ],
    ]);
  });

  test("reports an ai-inferred classification Decision as a gate finding, never invalid", () => {
    const decision = { ...classified(DEC_ID, downgrade), provenance: "ai-inferred" as const };

    const findings = checkIntegrity([
      feature({
        decisions: [file(DEC_FILE, decision, { classification: 6 })],
        versions: VERSIONS,
      }),
    ]);

    expect(findings.map((f) => [f.rule, f.kind, f.itemId, f.line, f.message])).toEqual([
      [
        "classification/ai-inferred",
        "gate",
        DEC_ID,
        6,
        `${DEC_ID} classifies items but is ai-inferred; it has no effect until the BA confirms it`,
      ],
    ]);
  });

  test("an ai-inferred Decision with no classification is not a classification finding", () => {
    const decision = { ...baseDecision, provenance: "ai-inferred" as const };

    const findings = checkIntegrity([feature({ decisions: [file(DEC_FILE, decision)] })]);

    expect(findings.map((f) => f.rule)).not.toContain("classification/ai-inferred");
  });

  test("an ai-inferred Decision does not tie with a confirmed one", () => {
    const decisions = [
      file(DEC_FILE, classified(DEC_ID, downgrade)),
      file(DEC_2_FILE, { ...classified(DEC_2, downgrade), provenance: "ai-inferred" as const }),
    ];

    const findings = checkIntegrity([feature({ decisions, versions: VERSIONS })]);

    expect(findings.map((f) => f.rule)).toEqual(["classification/ai-inferred"]);
  });
});

describe("checkIntegrity — Decision createdAt", () => {
  test.each([
    ["the same UTC day as the ID", "2026-11-29T00:00:00Z"],
    ["the last second of that day", "2026-11-29T23:59:59.999Z"],
  ])("accepts createdAt on %s", (_name, createdAt) => {
    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, { ...baseDecision, createdAt })] }),
    ]);

    expect(findings).toEqual([]);
  });

  test.each([
    [
      "another day than the ID",
      "2099-01-01T00:00:00Z",
      'createdAt "2099-01-01T00:00:00Z" is on 2099-01-01, but the ID "DEC-20261129-aaaa" is dated 2026-11-29; they must be the same UTC day',
    ],
    [
      "a day that does not exist",
      "2026-11-31T10:00:00Z",
      'createdAt "2026-11-31T10:00:00Z": 2026-11-31 is not a real calendar date',
    ],
    [
      "February 29 of a common year",
      "2025-02-29T10:00:00Z",
      'createdAt "2025-02-29T10:00:00Z": 2025-02-29 is not a real calendar date',
    ],
  ])("reports createdAt on %s as invalid, at createdAt", (_name, createdAt, message) => {
    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, { ...baseDecision, createdAt }, { createdAt: 12 })] }),
    ]);

    expect(findings.map((f) => [f.rule, f.kind, f.itemId, f.line, f.message])).toEqual([
      ["decision/created-at-date", "invalid", DEC_ID, 12, message],
    ]);
  });

  test("a leap day is a real date when the ID says the same day", () => {
    const id = "DEC-20280229-aaaa";
    const decision = { ...baseDecision, id, createdAt: "2028-02-29T08:00:00Z" };

    const findings = checkIntegrity([
      feature({ decisions: [file(`${DIR}/decisions/${id}.yaml`, decision)] }),
    ]);

    expect(findings.map((f) => f.rule)).not.toContain("decision/created-at-date");
  });
});

describe("checkIntegrity — Decision createdAt with an impossible ID date", () => {
  test("reports only integrity/item-id-date, not a second createdAt finding", () => {
    const id = "DEC-20260231-aaaa";
    const decision = { ...baseDecision, id, createdAt: "2026-03-03T10:00:00Z" };

    const findings = checkIntegrity([
      feature({ decisions: [file(`${DIR}/decisions/${id}.yaml`, decision)] }),
    ]);

    const dateRules = findings.map((f) => f.rule).filter((rule) => rule.includes("date"));
    expect(dateRules).toEqual(["integrity/item-id-date"]);
  });
});

describe("checkIntegrity — BA Steps (F1)", () => {
  const BA_FILE = `${DIR}/state/ba.yaml`;
  const baState = (currentStep: string): WorkflowState => ({
    schemaVersion: 1,
    role: "BA",
    feature: "alpha",
    workflow: "ba",
    currentStep,
    gateResults: [],
  });

  test("a BA state at an unknown Step is state/unknown-step at currentStep", () => {
    const states = [file(BA_FILE, baState("implement"), { currentStep: 5 })];

    const findings = checkIntegrity([feature({ states })]);

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.line])).toEqual([
      ["state/unknown-step", "invalid", BA_FILE, 5],
    ]);
    expect(findings[0]?.message).toContain('"implement"');
  });

  test.each(["elicit", "decompose", "publish", "resolve-review", "update"])(
    "a BA state at %s is valid",
    (step) => {
      const findings = checkIntegrity([feature({ states: [file(BA_FILE, baState(step))] })]);

      expect(findings).toEqual([]);
    },
  );

  test("another Role's Step is not checked against the BA list", () => {
    expect(checkIntegrity([feature()])).toEqual([]);
  });
});

describe("checkIntegrity — DEV Steps (P5-02)", () => {
  const devState = (currentStep: string): WorkflowState => ({ ...baseState, currentStep });

  test("a DEV state at an unknown Step is state/unknown-step at currentStep", () => {
    const states = [file(STATE_FILE, devState("deploy"), { currentStep: 6 })];

    const findings = checkIntegrity([feature({ states })]);

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.line])).toEqual([
      ["state/unknown-step", "invalid", STATE_FILE, 6],
    ]);
    expect(findings[0]?.message).toBe(
      'currentStep "deploy" is not a DEV Step; use one of plan, implement, escalated, finish',
    );
  });

  test("a BA Step is not a DEV Step", () => {
    const findings = checkIntegrity([feature({ states: [file(STATE_FILE, devState("elicit"))] })]);

    expect(findings.map((f) => f.rule)).toEqual(["state/unknown-step"]);
  });

  test.each(["plan", "implement", "escalated", "finish"])("a DEV state at %s is valid", (step) => {
    const findings = checkIntegrity([feature({ states: [file(STATE_FILE, devState(step))] })]);

    expect(findings).toEqual([]);
  });
});

describe("checkIntegrity — Tester Steps (P6-01)", () => {
  const TESTER_FILE = `${DIR}/state/tester.yaml`;
  const testerState = (currentStep: string): WorkflowState => ({
    ...baseState,
    role: "Tester",
    workflow: "tester",
    currentStep,
  });

  test.each(["design", "automate", "verify", "done"])("a Tester state at %s is valid", (step) => {
    const states = [file(TESTER_FILE, testerState(step))];

    expect(checkIntegrity([feature({ states })])).toEqual([]);
  });

  test("a Tester state at an unknown Step is state/unknown-step at currentStep", () => {
    const states = [file(TESTER_FILE, testerState("explore"), { currentStep: 5 })];

    const findings = checkIntegrity([feature({ states })]);

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.line])).toEqual([
      ["state/unknown-step", "invalid", TESTER_FILE, 5],
    ]);
    expect(findings[0]?.message).toBe(
      'currentStep "explore" is not a Tester Step; use one of design, automate, verify, done',
    );
  });

  test("a DEV Step is not a Tester Step", () => {
    const states = [file(TESTER_FILE, testerState("implement"))];

    expect(checkIntegrity([feature({ states })]).map((f) => f.rule)).toEqual([
      "state/unknown-step",
    ]);
  });
});

describe("checkIntegrity — TestRuns (P6-01)", () => {
  const RUN_ID = "RUN-20261129-dddd";
  const RUN_FILE = `${DIR}/test-runs/${RUN_ID}.yaml`;
  const baseRun: TestRun = {
    schemaVersion: 1,
    id: RUN_ID,
    feature: "alpha",
    contractVersion: "v1",
    testSpecVersion: "v1",
    target: { branch: "dev/alpha", commit: "0123456789abcdef0123456789abcdef01234567" },
    ranAt: CREATED_AT,
    results: [{ case: "TC-001", outcome: "failed", how: "manual", defect: DEF_ID }],
  };
  const withRun = (run: TestRun, positions?: Record<string, number>, path = RUN_FILE) =>
    feature({ testRuns: [file(path, run, positions)] });

  test("a run whose case, Defect and Escalation exist is valid", () => {
    const run: TestRun = {
      ...baseRun,
      results: [
        { case: "TC-001", outcome: "failed", how: "manual", defect: DEF_ID, escalation: ESC_ID },
      ],
    };

    expect(checkIntegrity([withRun(run)])).toEqual([]);
  });

  test("a run naming a case the Test Spec does not have is integrity/dangling-reference", () => {
    const run: TestRun = {
      ...baseRun,
      results: [{ case: "TC-009", outcome: "passed", how: "automated" }],
    };

    const findings = checkIntegrity([withRun(run, { "results.0.case": 9 })]);

    expect(findings.map((f) => [f.rule, f.itemId, f.file, f.line])).toEqual([
      ["integrity/dangling-reference", RUN_ID, RUN_FILE, 9],
    ]);
    expect(findings[0]?.message).toBe(
      'case names "TC-009", which is not a case of the Test Spec on v1',
    );
  });

  test("a run on an older Test Spec version is history: its cases are not checked", () => {
    const older: TestRun = {
      ...baseRun,
      testSpecVersion: "v2",
      results: [{ case: "TC-009", outcome: "passed", how: "automated" }],
    };

    expect(checkIntegrity([withRun(older)])).toEqual([]);
  });

  test("cases are not checked while the Test Spec failed to load or is absent", () => {
    const run: TestRun = {
      ...baseRun,
      results: [{ case: "TC-009", outcome: "passed", how: "automated" }],
    };
    const failedSpec = feature({
      testSpec: undefined,
      testRuns: [file(RUN_FILE, run)],
      failed: new Set(["testSpec"]),
    });
    const noSpec = feature({ testSpec: undefined, testRuns: [file(RUN_FILE, run)] });

    expect(checkIntegrity([failedSpec])).toEqual([]);
    expect(checkIntegrity([noSpec])).toEqual([]);
  });

  test("reports a Defect or an Escalation the feature does not have", () => {
    const run: TestRun = {
      ...baseRun,
      results: [
        {
          case: "TC-001",
          outcome: "failed",
          how: "manual",
          defect: "DEF-20261129-ffff",
          escalation: "ESC-20261129-ffff",
        },
      ],
    };

    const findings = checkIntegrity([withRun(run)]);

    expect(findings.map((f) => [f.rule, f.message])).toEqual([
      [
        "integrity/dangling-reference",
        'defect names "DEF-20261129-ffff", which does not exist in feature "alpha"',
      ],
      [
        "integrity/dangling-reference",
        'escalation names "ESC-20261129-ffff", which does not exist in feature "alpha"',
      ],
    ]);
  });

  test("a Defect reference is not checked while a Defect file failed to load", () => {
    const run: TestRun = {
      ...baseRun,
      results: [{ case: "TC-001", outcome: "failed", how: "manual", defect: "DEF-20261129-ffff" }],
    };
    const broken = feature({ testRuns: [file(RUN_FILE, run)], failed: new Set(["defects"]) });

    expect(checkIntegrity([broken])).toEqual([]);
  });

  test("a run stored under another name or feature, or on an impossible date, is reported", () => {
    const run: TestRun = { ...baseRun, feature: "beta", id: "RUN-20260231-dddd" };

    const findings = checkIntegrity([withRun(run, {}, `${DIR}/test-runs/run.yaml`)]);

    expect(findings.map((f) => f.rule).sort()).toEqual([
      "integrity/file-name",
      "integrity/item-id-date",
      "integrity/wrong-feature",
    ]);
    expect(findings.find((f) => f.rule === "integrity/file-name")?.message).toBe(
      'TestRun "RUN-20260231-dddd" must be stored as "RUN-20260231-dddd.yaml", not "run.yaml"',
    );
  });
});

describe("checkIntegrity — Decision answers (P5-02)", () => {
  test("answers naming an Escalation that is not in the tree passes check", () => {
    // Arrange: the Escalation lives on dev/<feature>, the Decision on the base branch
    const decision: Decision = { ...baseDecision, answers: ["ESC-20261201-dddd"] };

    // Act
    const findings = checkIntegrity([
      feature({ decisions: [file(DEC_FILE, decision)], escalations: [] }),
    ]);

    // Assert
    expect(findings).toEqual([]);
  });

  test("answers naming an Escalation in the tree passes check", () => {
    const decision: Decision = { ...baseDecision, answers: [ESC_ID] };

    expect(checkIntegrity([feature({ decisions: [file(DEC_FILE, decision)] })])).toEqual([]);
  });
});

describe("checkIntegrity — DEV plan placement (P5-02)", () => {
  const PLAN_FILE = `${DIR}/dev/plan.yaml`;
  const plan: DevPlan = {
    schemaVersion: 1,
    feature: "alpha",
    contractVersion: "v1",
    phases: [{ id: "P1", title: "t", acs: ["REQ-001.AC-01"] }],
  };

  test("a plan of this feature is valid", () => {
    expect(checkIntegrity([feature({ devPlan: file(PLAN_FILE, plan) })])).toEqual([]);
  });

  test("a plan naming another feature is integrity/wrong-feature", () => {
    const devPlan = file(PLAN_FILE, { ...plan, feature: "beta" }, { feature: 4 });

    const findings = checkIntegrity([feature({ devPlan })]);

    expect(findings.map((f) => [f.rule, f.file, f.line])).toEqual([
      ["integrity/wrong-feature", PLAN_FILE, 4],
    ]);
    expect(findings[0]?.message).toContain('DEV plan has feature "beta"');
  });
});
