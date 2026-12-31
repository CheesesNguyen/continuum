import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { renderContract } from "../../src/render/contract.ts";
import { Contract } from "../../src/schemas/contract.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  CONFIG_YAML,
  copySyntheticFeature,
  minimalContractYaml,
  SYNTHETIC_FEATURE,
  tempRepos,
  writeRepoFiles,
} from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const CONFIG = ".continuum/config.yaml";
const ALPHA = ".continuum/features/alpha";
const CONTRACT = `${ALPHA}/contract.yaml`;
const NOW = new Date("2026-11-29T15:04:05.678Z");
const EVIDENCE_NEEDED =
  "a Sign-off counts only when `continuum ready --evidence` verifies it on the Review Surface";
const NO_REVIEWERS = "no Required Reviewers configured";

/** A Contract that passes the Readiness Gate. */
const PASSING_YAML = `schemaVersion: 1
feature:
  id: alpha
  title: Alpha
requirements:
  - id: REQ-001
    kind: constraint
    title: Sessions expire
    priority: P1
    independentTest: Sign in, wait 31 minutes, act and expect the sign-in page
    provenance: stated
    acceptanceCriteria:
      - id: REQ-001.AC-01
        pattern: ubiquitous
        response: end a session after 30 minutes without activity
        provenance: stated
messages: []
supportingMaterial: []
openQuestions: []
`;

/** PASSING_YAML with two open Open Questions: two Readiness Gate findings. */
const WITH_QUESTIONS_YAML = PASSING_YAML.replace(
  "openQuestions: []\n",
  `openQuestions:
  - { id: OQ-001, kind: question, question: How long is a session? }
  - { id: OQ-002, kind: question, question: Who can extend it?, resolvedBy: null }
`,
);

const escalation = (id: string, status: string) => `schemaVersion: 1
id: ${id}
feature: alpha
raisedBy: DEV
ownerRole: BA
question: What happens at 30 minutes exactly?
origin: { step: implement }
contractVersion: v1
status: ${status}
${status === "open" ? "" : "answer: The session ends.\n"}createdAt: 2026-11-29T10:00:00Z
`;

const defect = (id: string, status: string) => `schemaVersion: 1
id: ${id}
feature: alpha
contractVersion: v1
acId: REQ-001.AC-01
testCaseId: TC-001
classification: code-fault
summary: Session never ends
observed: Still signed in after 31 minutes
expected: The sign-in page
status: ${status}
createdAt: 2026-11-29T10:00:00Z
`;

const state = (role: string, step: string) => `schemaVersion: 1
role: ${role}
feature: alpha
workflow: ${role.toLowerCase()}-flow
currentStep: ${step}
gateResults: []
`;

function alphaRepo(contract = PASSING_YAML, extra: Record<string, string> = {}) {
  return repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: contract, ...extra });
}

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const status = (root: string, args: readonly string[] = []) => cli(root, ["status", ...args]);

async function edit(root: string, file: string, from: string, to: string) {
  const path = join(root, ...file.split("/"));
  const before = await readFile(path, "utf8");
  if (!before.includes(from)) throw new Error(`${file} does not contain ${from}`);
  await writeFile(path, before.replace(from, to), "utf8");
}

function parsedContract(yaml: string): Contract {
  const loaded = loadYaml(yaml, Contract, "contract.yaml");
  if (!loaded.ok) throw new Error("test Contract must load");
  return loaded.value;
}

interface FeatureStatus {
  readonly feature: string;
  readonly latestVersion: string | null;
  readonly contentHash: string | null;
  readonly draft: string;
  readonly gate: unknown;
  readonly contractReady: { ready: boolean; reasons: string[] };
  readonly open: unknown;
  readonly steps: unknown;
  readonly contract?: string;
}

async function jsonStatus(root: string, args: readonly string[] = []) {
  const result = await status(root, [...args, "--json"]);
  const envelope = JSON.parse(result.stdout) as {
    ok: boolean;
    data: { language: string; features: FeatureStatus[] } | null;
    errors: { rule: string }[];
  };
  return { ...result, envelope, features: envelope.data?.features ?? [] };
}

describe("continuum status — text", () => {
  test("an unpublished feature: not published, draft Gate result, not Ready", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await status(root);

    // Assert
    expect(result).toEqual({
      exitCode: 0,
      stderr: "",
      stdout: [
        "alpha",
        "  latest version: not published",
        "  draft: not published yet",
        "  Readiness Gate on draft: passed",
        "  Contract Ready: no",
        "    - no Contract Version published",
        "  open: 0 Open Questions, 0 Escalations, 0 Defects",
        "  current Step: BA —, DEV —, Tester —",
        "",
      ].join("\n"),
    });
  });

  test("after publish: latest version, draft unchanged, Gate on both, not Ready yet", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^ {2}latest version: v1 \(sha256:[0-9a-f]{64}\)$/m);
    expect(result.stdout).toContain("  draft: same as v1\n");
    expect(result.stdout).toContain(
      "  Readiness Gate on v1: passed (recorded at publish: passed)\n",
    );
    expect(result.stdout).toContain("  Readiness Gate on draft: passed\n");
    expect(result.stdout).toContain(
      `  Contract Ready: no\n    - ${NO_REVIEWERS}\n    - ${EVIDENCE_NEEDED}\n`,
    );
  });

  test("flags a draft that differs from the latest version", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, CONTRACT, "30 minutes without", "15 minutes without");

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain("  draft: unpublished changes since v1\n");
  });

  test("a formatting-only edit of the draft is no difference (same hash as publish)", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, CONTRACT, "title: Alpha", 'title: "Alpha" # same value');

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain("  draft: same as v1\n");
  });

  test("a new Decision alone: says the Contract is the same and names the Decision", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    const decision = `schemaVersion: 1
id: DEC-20261129-aaaa
feature: alpha
what: Keep 30 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the policy
createdAt: 2026-11-29T10:00:00Z
provenance: stated
`;
    await writeRepoFiles(root, { [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: decision });

    // Act
    const result = await status(root, ["alpha"]);
    const json = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain(
      "  draft: same Contract as v1; 1 Decision not in a version (DEC-20261129-aaaa)\n",
    );
    expect(json.features[0]).toMatchObject({
      draft: "changed",
      newDecisions: ["DEC-20261129-aaaa"],
    });
  });

  test("counts and sorts several new Decisions, not the published ones", async () => {
    // Arrange
    const decision = (id: string) => ({
      [`${ALPHA}/decisions/${id}.yaml`]: `schemaVersion: 1
id: ${id}
feature: alpha
what: Keep 30 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the policy
createdAt: 2026-11-29T10:00:00Z
provenance: stated
`,
    });
    const root = await alphaRepo(PASSING_YAML, decision("DEC-20261129-aaaa"));
    await cli(root, ["publish", "alpha"]);
    await writeRepoFiles(root, {
      ...decision("DEC-20261129-cccc"),
      ...decision("DEC-20261129-bbbb"),
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain(
      "  draft: same Contract as v1; 2 Decisions not in a version (DEC-20261129-bbbb, DEC-20261129-cccc)\n",
    );
  });

  test("an edited Contract with a new Decision keeps the unpublished-changes text", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, CONTRACT, "30 minutes without", "15 minutes without");
    await writeRepoFiles(root, {
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: `schemaVersion: 1
id: DEC-20261129-aaaa
feature: alpha
what: Use 15 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the policy
createdAt: 2026-11-29T10:00:00Z
provenance: stated
`,
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain("  draft: unpublished changes since v1\n");
  });

  test("counts open Open Questions, open Escalations and open Defects", async () => {
    // Arrange
    const root = await alphaRepo(WITH_QUESTIONS_YAML, {
      [`${ALPHA}/escalations/ESC-20261129-0001.yaml`]: escalation("ESC-20261129-0001", "open"),
      [`${ALPHA}/escalations/ESC-20261129-0002.yaml`]: escalation("ESC-20261129-0002", "open"),
      [`${ALPHA}/escalations/ESC-20261129-0003.yaml`]: escalation("ESC-20261129-0003", "answered"),
      [`${ALPHA}/defects/DEF-20261129-0001.yaml`]: defect("DEF-20261129-0001", "open"),
      [`${ALPHA}/defects/DEF-20261129-0002.yaml`]: defect("DEF-20261129-0002", "fixed"),
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("  open: 2 Open Questions, 2 Escalations, 1 Defect\n");
    expect(result.stdout).toContain("  Readiness Gate on draft: 2 findings\n");
  });

  test("an answered Tester Escalation is not open; a DEV one is, until dev resume", async () => {
    // Arrange
    const raisedByTester = (id: string) =>
      escalation(id, "open").replace("raisedBy: DEV", "raisedBy: Tester");
    const root = await alphaRepo(PASSING_YAML, {
      [`${ALPHA}/escalations/ESC-20261129-0001.yaml`]: raisedByTester("ESC-20261129-0001"),
      [`${ALPHA}/escalations/ESC-20261129-0002.yaml`]: escalation("ESC-20261129-0002", "open"),
      [`${ALPHA}/escalations/ESC-20261129-0003.yaml`]: raisedByTester("ESC-20261129-0003"),
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: `schemaVersion: 1
id: DEC-20261129-aaaa
feature: alpha
what: The session ends at 30 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the policy
createdAt: 2026-11-29T10:00:00Z
provenance: stated
answers: [ESC-20261129-0001, ESC-20261129-0002]
`,
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert: 0002 (DEV) and 0003 (Tester, unanswered) stay open
    expect(result.stdout).toContain("  open: 0 Open Questions, 2 Escalations, 0 Defects\n");
  });

  test("shows each Role's current Step from state/<role>.yaml", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, {
      [`${ALPHA}/state/dev.yaml`]: state("DEV", "implement"),
      [`${ALPHA}/state/tester.yaml`]: state("Tester", "automate"),
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.stdout).toContain("  current Step: BA —, DEV implement, Tester automate\n");
  });

  test("lists every feature, sorted, when no feature is given", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, {
      ".continuum/features/beta/contract.yaml": minimalContractYaml("beta"),
    });

    // Act
    const result = await status(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/^alpha\n[\s\S]*\n\nbeta\n/);
    expect(result.stdout).toContain("  Readiness Gate on draft: 1 finding\n");
  });

  test("a repo with no features says so", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });

    // Act
    const result = await status(root);

    // Assert
    expect(result).toEqual({ exitCode: 0, stdout: "no features\n", stderr: "" });
  });

  test("a stored readiness.passed: true is shown but not trusted", async () => {
    // Arrange: publish a failing draft, then forge its recorded result
    const root = await alphaRepo(WITH_QUESTIONS_YAML);
    await cli(root, ["publish", "alpha"]);
    await edit(root, `${ALPHA}/versions/v1.yaml`, "passed: false", "passed: true");
    await edit(root, `${ALPHA}/versions/v1.yaml`, "findings: 2", "findings: 0");

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      "  Readiness Gate on v1: 2 findings (recorded at publish: passed)\n",
    );
    expect(result.stdout).toContain("    - Readiness Gate fails on v1: 2 findings\n");
  });

  test("escapes terminal control characters in user text", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, {
      [`${ALPHA}/state/tester.yaml`]: state("Tester", '"step\\e[31m"'),
    });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    // Every Role's Step is now checked (P6-01), so the Step reaches the output as a finding.
    expect(result.stdout).toContain('currentStep "step\\u001b[31m" is not a Tester Step');
    expect(result.stdout).not.toContain("\u001b");
  });

  test("output is byte-identical across runs", async () => {
    // Arrange
    const root = await alphaRepo(WITH_QUESTIONS_YAML);
    await cli(root, ["publish", "alpha"]);

    // Act
    const first = await status(root, ["--contract"]);
    const second = await status(root, ["--contract"]);

    // Assert
    expect(second.stdout).toBe(first.stdout);
  });
});

describe("continuum status — Contract Ready", () => {
  test("repo Sign-off records never make a version Contract Ready", async () => {
    // Arrange: the synthetic feature has v1, v2 and a Sign-off record bound to v2
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await copySyntheticFeature(root);

    // Act
    const result = await jsonStatus(root, [SYNTHETIC_FEATURE]);

    // Assert
    expect(result.exitCode).toBe(0);
    const [feature] = result.features;
    expect(feature?.latestVersion).toBe("v2");
    expect(feature?.contractReady.ready).toBe(false);
    expect(feature?.contractReady.reasons).toContain(EVIDENCE_NEEDED);
  });

  test("a version whose recomputed Gate fails says so first", async () => {
    // Arrange
    const root = await alphaRepo(WITH_QUESTIONS_YAML);
    await cli(root, ["publish", "alpha"]);

    // Act
    const result = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(result.features[0]?.contractReady).toEqual({
      ready: false,
      reasons: ["Readiness Gate fails on v1: 2 findings", NO_REVIEWERS, EVIDENCE_NEEDED],
    });
  });
});

describe("continuum status with Required Reviewers", () => {
  const REVIEWERS_CONFIG = `${CONFIG_YAML}review: { edition: dc, spaceKey: CONT }
requiredReviewers:
  - { id: business-owner, name: Lan Tran, confluenceUser: lan.tran }
  - { id: qa-lead, name: Minh Le, role: Tester, confluenceUser: minh.le }
`;

  test("lists one missing-Sign-off reason per reviewer", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, { [CONFIG]: REVIEWERS_CONFIG });
    await cli(root, ["publish", "alpha"]);

    // Act
    const result = await jsonStatus(root, ["alpha"]);

    // Assert
    const reasons = result.features[0]?.contractReady.reasons ?? [];
    expect(reasons).toContain('no verified Sign-off from "business-owner" for v1');
    expect(reasons).toContain('no verified Sign-off from "qa-lead" for v1');
    expect(reasons).not.toContain(NO_REVIEWERS);
  });
});

describe("continuum status with a tie-breaker", () => {
  test("a reviewer-conflict decided by someone else fails the draft Gate", async () => {
    // Arrange
    const contract = PASSING_YAML.replace(
      "openQuestions: []",
      "openQuestions:\n  - id: OQ-001\n    kind: reviewer-conflict\n    question: Which limit applies?\n    resolvedBy: DEC-20261129-aaaa",
    );
    const decision = `schemaVersion: 1
id: DEC-20261129-aaaa
feature: alpha
what: The first limit applies
raisedBy: Elicit
decidedBy: Product Owner
why: It is the stricter one
provenance: confirmed
resolves: [OQ-001]
createdAt: 2026-11-29T10:00:00Z
`;
    const config = `${CONFIG_YAML}requiredReviewers:
  - { id: qa, name: Test Lead, role: Tester, confluenceUser: test.lead }
tieBreaker: qa
`;
    const root = await alphaRepo(contract, {
      [CONFIG]: config,
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: decision,
    });

    // Act
    const result = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(result.features[0]?.gate).toMatchObject({ draft: { passed: false, findings: 1 } });
  });
});

describe("continuum status --contract", () => {
  test("renders the latest version in the configured language", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, CONTRACT, "30 minutes without", "15 minutes without");

    // Act
    const result = await status(root, ["alpha", "--contract"]);

    // Assert
    expect(result.exitCode).toBe(0);
    const rendered = renderContract(parsedContract(PASSING_YAML), "vi");
    expect(result.stdout).toContain(`\n  Contract v1:\n\n${rendered}`);
    expect(result.stdout).not.toContain("15 minutes");
  });

  test("renders the draft when nothing is published", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, { [CONFIG]: "schemaVersion: 1\nlanguage: en\n" });

    // Act
    const result = await status(root, ["alpha", "--contract"]);

    // Assert
    const rendered = renderContract(parsedContract(PASSING_YAML), "en");
    expect(result.stdout).toContain(`\n  Contract draft:\n\n${rendered}`);
  });

  test("puts the rendered Contract in the JSON envelope", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await jsonStatus(root, ["alpha", "--contract"]);

    // Assert
    expect(result.features[0]?.contract).toBe(renderContract(parsedContract(PASSING_YAML), "vi"));
  });
});

describe("continuum status --json", () => {
  test("prints { ok, data: { features }, errors } with a stable key order", async () => {
    // Arrange
    const root = await alphaRepo(WITH_QUESTIONS_YAML, {
      [`${ALPHA}/state/dev.yaml`]: state("DEV", "implement"),
    });
    await cli(root, ["publish", "alpha"]);

    // Act
    const result = await jsonStatus(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.envelope.ok).toBe(true);
    expect(result.envelope.errors).toEqual([]);
    const [feature] = result.features;
    expect(Object.keys(feature ?? {})).toEqual([
      "feature",
      "latestVersion",
      "contentHash",
      "draft",
      "newDecisions",
      "gate",
      "contractReady",
      "signoffsSeen",
      "open",
      "steps",
    ]);
    expect(feature).toMatchObject({
      feature: "alpha",
      latestVersion: "v1",
      draft: "same",
      newDecisions: [],
      gate: {
        latest: { passed: false, findings: 2, recorded: { passed: false, findings: 2 } },
        draft: { passed: false, findings: 2 },
      },
      open: { openQuestions: 2, escalations: 0, defects: 0 },
      steps: { BA: "publish", DEV: "implement", Tester: null },
    });
    expect(feature?.contentHash).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  test("an unpublished feature has null version, hash and latest Gate", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(result.features[0]).toMatchObject({
      latestVersion: null,
      contentHash: null,
      draft: "unpublished",
      newDecisions: [],
      gate: { latest: null, draft: { passed: true, findings: 0 } },
    });
  });

  test("a draft with edits since the latest version is `changed`", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, CONTRACT, "30 minutes without", "15 minutes without");

    // Act
    const result = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(result.features[0]?.draft).toBe("changed");
  });
});

describe("continuum status — errors", () => {
  test("an unknown feature is a usage error (exit 3)", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await status(root, ["nope"]);

    // Assert
    expect(result).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: 'continuum: unknown feature "nope": no folder .continuum/features/nope/\n',
    });
  });

  test("an unknown feature under --json is an envelope with usage/unknown-feature", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await jsonStatus(root, ["nope"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors.map((e) => e.rule)).toEqual(["usage/unknown-feature"]);
  });

  test("no .continuum/ folder is a usage error (exit 3)", async () => {
    // Arrange
    const root = await repos.create();

    // Act
    const result = await status(root);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("run `continuum init` first");
  });

  test("invalid files exit 2 and show the findings like check", async () => {
    // Arrange
    const root = await alphaRepo("schemaVersion: 1\nfeature: {}\n");

    // Act
    const result = await status(root);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toMatch(
      /^\.continuum\/features\/alpha\/contract\.yaml:\d+:\d+ schema\//m,
    );
    expect(result.stdout).toContain("status unavailable: fix the problems above first\n");
  });

  test("a tampered version exits 2 with the version finding in the JSON envelope", async () => {
    // Arrange
    const root = await alphaRepo();
    await cli(root, ["publish", "alpha"]);
    await edit(root, `${ALPHA}/versions/v1.yaml`, "30 minutes", "15 minutes");

    // Act
    const result = await jsonStatus(root);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.envelope.ok).toBe(false);
    expect(result.envelope.data).toBeNull();
    expect(result.envelope.errors.map((e) => e.rule)).toContain("version/hash-mismatch");
  });

  test("a missing config.yaml exits 2", async () => {
    // Arrange
    const root = await repos.create({ [CONTRACT]: PASSING_YAML });

    // Act
    const result = await status(root, ["alpha"]);

    // Assert
    expect(result.exitCode).toBe(2);
  });
});

describe("continuum status — language and BA Step (F6)", () => {
  test("--json data gives the repo language before the features", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, { [CONFIG]: "schemaVersion: 1\nlanguage: en\n" });

    // Act
    const result = await jsonStatus(root);

    // Assert
    expect(Object.keys(result.envelope.data ?? {})).toEqual(["language", "features"]);
    expect(result.envelope.data?.language).toBe("en");
  });

  test("shows the BA Step that start and step wrote", async () => {
    const root = await alphaRepo();
    await cli(root, ["start", "alpha", "--synced"]);
    await cli(root, ["step", "alpha", "decompose"]);

    const result = await jsonStatus(root, ["alpha"]);

    expect(result.features[0]?.steps).toEqual({ BA: "decompose", DEV: null, Tester: null });
  });
});

describe("continuum status with a Sign-off seen through review pull (advisory)", () => {
  const REVIEWERS_CONFIG = `${CONFIG_YAML}review: { edition: dc, spaceKey: CONT }
requiredReviewers:
  - { id: business-owner, name: Lan Tran, confluenceUser: lan.tran }
  - { id: qa-lead, name: Minh Le, role: Tester, confluenceUser: minh.le }
`;

  async function withSeenSignoffs(root: string) {
    const text = await readFile(join(root, ALPHA, "versions", "v1.yaml"), "utf8");
    const hash = /^contentHash: (\S+)$/m.exec(text)?.[1] ?? "";
    for (const id of ["business-owner", "qa-lead"]) {
      await writeRepoFiles(root, {
        [`${ALPHA}/signoffs/${id}--v1.yaml`]: `schemaVersion: 1
feature: alpha
reviewerId: ${id}
reviewer: Someone
contractVersion: v1
contentHash: "${hash}"
recordedAt: "2026-11-29T15:00:00Z"
verification: unverified
`,
      });
    }
  }

  test("shows the Sign-off as seen, to be confirmed at merge, and never Ready", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, { [CONFIG]: REVIEWERS_CONFIG });
    await cli(root, ["publish", "alpha"]);
    await withSeenSignoffs(root);

    // Act
    const text = await status(root, ["alpha"]);
    const json = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(text.stdout).toContain("  Contract Ready: no\n");
    expect(text.stdout).toContain(
      "  Sign-off seen (to be confirmed at merge): business-owner, qa-lead\n",
    );
    expect(json.features[0]?.contractReady.ready).toBe(false);
    expect((json.features[0] as unknown as { signoffsSeen: string[] }).signoffsSeen).toEqual([
      "business-owner",
      "qa-lead",
    ]);
  });

  test("a feature with no Sign-off seen prints no such line", async () => {
    // Arrange
    const root = await alphaRepo(PASSING_YAML, { [CONFIG]: REVIEWERS_CONFIG });
    await cli(root, ["publish", "alpha"]);

    // Act
    const text = await status(root, ["alpha"]);
    const json = await jsonStatus(root, ["alpha"]);

    // Assert
    expect(text.stdout).not.toContain("Sign-off seen");
    expect((json.features[0] as unknown as { signoffsSeen: string[] }).signoffsSeen).toEqual([]);
  });
});
