import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { checkReadiness } from "../../src/gate/readiness.ts";
import * as atomicWrite from "../../src/io/atomic-write.ts";
import { loadRepo } from "../../src/io/repo.ts";
import * as state from "../../src/io/state.ts";
import * as plan from "../../src/plan/git-plan.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ContractVersion } from "../../src/schemas/contract-version.ts";
import { WorkflowState } from "../../src/schemas/workflow-state.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  CONFIG_YAML,
  copyFixtureFeature,
  tempRepos,
  writeRepoFiles,
} from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(async () => {
  vi.restoreAllMocks();
  await repos.cleanup();
});

const FIXTURES = fileURLToPath(new URL("../fixtures/features/", import.meta.url));
const CONFIG = ".continuum/config.yaml";
const ALPHA = ".continuum/features/alpha";
const CONTRACT = `${ALPHA}/contract.yaml`;
const DEC_ID = "DEC-20261129-aaaa";
const DECISION_FILE = `${ALPHA}/decisions/${DEC_ID}.yaml`;
const NOW = new Date("2026-11-29T15:04:05.678Z");
const HASH = /sha256:[0-9a-f]{64}/;

const CONTRACT_YAML = `schemaVersion: 1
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
  - id: REQ-002
    kind: constraint
    title: Audit
    priority: P2
    independentTest: Sign in and find the entry in the audit log
    provenance: stated
    acceptanceCriteria:
      - id: REQ-002.AC-01
        pattern: ubiquitous
        response: log every sign-in
        provenance: stated
messages: []
supportingMaterial: []
openQuestions:
  - id: OQ-001
    kind: question
    question: How long is a session?
    relatesTo: [REQ-001]
    resolvedBy: ${DEC_ID}
`;

/** The same Contract as CONTRACT_YAML: other key order, quoting, flow style and comments. */
const REFORMATTED_YAML = `# reformatted by hand
feature: { title: "Alpha", id: 'alpha' }
schemaVersion: 1
requirements:
  - kind: constraint
    id: "REQ-001"
    provenance: stated # unchanged
    independentTest: "Sign in, wait 31 minutes, act and expect the sign-in page"
    title: Sessions expire
    priority: P1
    acceptanceCriteria:
      - { id: REQ-001.AC-01, pattern: ubiquitous, provenance: stated, response: "end a session after 30 minutes without activity" }
  - id: REQ-002
    title: "Audit"
    independentTest: Sign in and find the entry in the audit log
    priority: "P2"
    kind: constraint
    provenance: stated
    acceptanceCriteria:
      - id: REQ-002.AC-01
        response: log every sign-in
        pattern: ubiquitous
        provenance: stated
supportingMaterial: []
messages: []
openQuestions:
  - question: "How long is a session?"
    id: OQ-001
    kind: question
    resolvedBy: ${DEC_ID}
    relatesTo:
      - REQ-001
`;

const DECISION_YAML = `schemaVersion: 1
id: ${DEC_ID}
feature: alpha
what: Sessions last 30 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the security policy
resolves: [OQ-001]
relatesTo: [REQ-002]
createdAt: 2026-11-29T10:00:00Z
provenance: stated
`;

function alphaRepo(extra: Record<string, string> = {}) {
  return repos.create({
    [CONFIG]: CONFIG_YAML,
    [CONTRACT]: CONTRACT_YAML,
    [DECISION_FILE]: DECISION_YAML,
    ...extra,
  });
}

async function cli(root: string, args: readonly string[], now = NOW) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => now };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const publish = (root: string, args: readonly string[] = [], now = NOW) =>
  cli(root, ["publish", "alpha", ...args], now);

const firstLine = (output: string): string => output.split("\n")[0] ?? "";

const text = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");

async function readVersion(root: string, name: string): Promise<ContractVersion> {
  const file = `${ALPHA}/versions/${name}.yaml`;
  const loaded = loadYaml(await text(root, file), ContractVersion, file);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
  return loaded.value;
}

async function edit(root: string, file: string, from: string, to: string) {
  const before = await text(root, file);
  if (!before.includes(from)) throw new Error(`${file} does not contain ${from}`);
  await writeFile(join(root, ...file.split("/")), before.replace(from, to), "utf8");
}

async function versionFiles(root: string): Promise<string[]> {
  try {
    return await readdir(join(root, ALPHA, "versions"));
  } catch {
    return [];
  }
}

/** CONTRACT_YAML without REQ-002 (and, with `dropQuestion`, without OQ-001). */
function withoutReq002(dropQuestion: boolean): string {
  const draft = CONTRACT_YAML.replace(/ {2}- id: REQ-002[\s\S]*?(?=messages:)/, "");
  return dropQuestion ? draft.replace(/openQuestions:[\s\S]*$/, "openQuestions: []\n") : draft;
}

describe("continuum publish", () => {
  test("publishes v1 from the draft and its Decisions", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const result = await publish(root);

    // Assert
    const v1 = await readVersion(root, "v1");
    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(firstLine(result.stdout)).toBe(`published v1 (${v1.contentHash}, readiness: passed)`);
    expect(v1).toMatchObject({
      version: "v1",
      previous: null,
      publishedAt: "2026-11-29T15:04:05Z",
      readiness: { passed: true, findings: 0 },
    });
    expect(v1.decisions.map((d) => d.id)).toEqual([DEC_ID]);
    expect(v1.decisions[0]?.contentHash).toMatch(HASH);
    expect(v1.contract.feature.id).toBe("alpha");
  });

  test("publishes v2 after one AC is edited, chained to v1 with a new hash", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, CONTRACT, "log every sign-in", "log every sign-in and sign-out");

    const result = await publish(root);

    const [v1, v2] = [await readVersion(root, "v1"), await readVersion(root, "v2")];
    expect(result.exitCode).toBe(0);
    expect(firstLine(result.stdout)).toBe(`published v2 (${v2.contentHash}, readiness: passed)`);
    expect(v2.contentHash).not.toBe(v1.contentHash);
    expect(v2.previous).toEqual({ version: "v1", contentHash: v1.contentHash });
    expect(v2.contract.requirements[1]?.acceptanceCriteria[0]?.response).toBe(
      "log every sign-in and sign-out",
    );
  });

  test("exits 0 and says so when nothing changed since the latest version", async () => {
    const root = await alphaRepo();
    await publish(root);

    const result = await publish(root, [], new Date("2027-01-01T00:00:00Z"));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(firstLine(result.stdout)).toBe("nothing to publish: draft equals v1");
    expect(await versionFiles(root)).toEqual(["v1.yaml"]);
  });

  test("treats a reformatted draft (key order, quotes, flow style, comments) as unchanged", async () => {
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, { [CONTRACT]: REFORMATTED_YAML });

    const result = await publish(root);

    expect(result.exitCode).toBe(0);
    expect(firstLine(result.stdout)).toBe("nothing to publish: draft equals v1");
  });

  test("refuses a draft with a schema error with exit 2 and writes nothing", async () => {
    const root = await alphaRepo({
      [CONTRACT]: CONTRACT_YAML.replace("messages: []", "messages: 3"),
    });

    const result = await publish(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toMatch(
      /^\.continuum\/features\/alpha\/contract\.yaml:\d+:\d+ schema\/invalid: /,
    );
    expect(result.stdout).toMatch(/nothing published: fix the problems above first\n$/);
    expect(await versionFiles(root)).toEqual([]);
  });

  test("refuses to publish on top of a tampered version", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, `${ALPHA}/versions/v1.yaml`, "title: Audit", "title: Audit log");
    await edit(root, CONTRACT, "log every sign-in", "log nothing");

    const result = await publish(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("version/hash-mismatch");
    expect(await versionFiles(root)).toEqual(["v1.yaml"]);
  });

  test("records a failing Readiness Gate with its finding count instead of refusing", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    const asFound = join(FIXTURES, "directory-search", "as-found");
    await copyFixtureFeature(root, asFound, "directory-search");
    const [feature] = (await loadRepo(root)).features;
    if (feature === undefined) throw new Error("fixture did not load");
    const expected = String(checkReadiness(feature).length);

    // Act
    const result = await cli(root, ["publish", "directory-search"]);

    // Assert
    expect(Number(expected)).toBeGreaterThan(0);
    expect(result.exitCode).toBe(0);
    expect(firstLine(result.stdout)).toMatch(
      new RegExp(`^published v1 \\(sha256:[0-9a-f]{64}, readiness: ${expected} findings\\)$`),
    );
    const v1 = await text(root, ".continuum/features/directory-search/versions/v1.yaml");
    expect(v1).toContain(`readiness:\n  passed: false\n  findings: ${expected}\n`);
  });

  test("writes byte-identical files and output for the same draft and clock", async () => {
    const first = await alphaRepo();
    const second = await alphaRepo();

    const a = await publish(first, ["--json"]);
    const b = await publish(second, ["--json"]);

    expect(b).toEqual(a);
    const file = `${ALPHA}/versions/v1.yaml`;
    expect(await text(second, file)).toBe(await text(first, file));
  });

  test("--json writes an envelope with the new version", async () => {
    const root = await alphaRepo();

    const result = await publish(root, ["--json"]);

    const v1 = await readVersion(root, "v1");
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      data: {
        feature: "alpha",
        version: "v1",
        file: `${ALPHA}/versions/v1.yaml`,
        contentHash: v1.contentHash,
        readiness: { passed: true, findings: 0 },
        plan: expect.objectContaining({ kind: "publish", version: "v1" }) as unknown,
      },
      errors: [],
    });
  });

  test("--json reports an unchanged draft as ok and an invalid one as errors in the envelope", async () => {
    const root = await alphaRepo();
    await publish(root);

    const unchanged = await publish(root, ["--json"]);
    await writeRepoFiles(root, { [CONTRACT]: "feature: [\n" });
    const invalid = await publish(root, ["--json"]);

    expect(unchanged.exitCode).toBe(0);
    expect(JSON.parse(unchanged.stdout)).toEqual({
      ok: true,
      data: {
        feature: "alpha",
        version: "v1",
        unchanged: true,
        plan: expect.objectContaining({ kind: "publish", version: "v1" }) as unknown,
      },
      errors: [],
    });
    expect(invalid.exitCode).toBe(2);
    const envelope = JSON.parse(invalid.stdout) as {
      ok: boolean;
      data: unknown;
      errors: { rule: string }[];
    };
    expect(envelope.ok).toBe(false);
    expect(envelope.data).toBeNull();
    expect(envelope.errors.map((e) => e.rule)).toContain("yaml/syntax");
  });

  test("exits 3 for an unknown feature and outside a Continuum repo", async () => {
    const root = await alphaRepo();
    const empty = await repos.create({ ".git/HEAD": "x" });

    const unknown = await cli(root, ["publish", "beta"]);
    const noRepo = await cli(empty, ["publish", "alpha"]);

    expect(unknown.exitCode).toBe(3);
    expect(unknown.stderr).toContain('unknown feature "beta"');
    expect(noRepo.exitCode).toBe(3);
    expect(noRepo.stderr).toContain("continuum init");
  });

  test("requires a feature argument", async () => {
    const root = await alphaRepo();

    const result = await cli(root, ["publish", "--json"]);

    expect(result.exitCode).toBe(3);
    expect(JSON.parse(result.stdout)).toMatchObject({
      ok: false,
      errors: [{ rule: "usage/invalid-arguments" }],
    });
  });

  test("uses the real clock when none is injected", async () => {
    const root = await alphaRepo();
    const io = captureOutput(root);
    const before = Math.floor(Date.now() / 1000) * 1000;

    const exitCode = await run(["publish", "alpha"], io.context);

    const at = Date.parse((await readVersion(root, "v1")).publishedAt);
    expect(exitCode).toBe(0);
    expect(at).toBeGreaterThanOrEqual(before);
    expect(at).toBeLessThanOrEqual(Date.now());
  });

  test("maps an unsafe versions/ path to exit 3 and writes nothing", async () => {
    // The work folder's .gitignore exists, so the next exclusive create is the version file.
    const root = await alphaRepo({ ".continuum/.work/.gitignore": "*\n" });
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ALPHA, "versions")),
    );

    const result = await publish(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toMatch(/versions is a symlink; publish never writes there\n$/);
    expect(await versionFiles(root)).toEqual([]);
  });
  test("reports an unexpected write failure as an internal error (exit 4)", async () => {
    const root = await alphaRepo({ ".continuum/.work/.gitignore": "*\n" });
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(new Error("EIO: simulated"));

    const result = await publish(root);

    expect(result.exitCode).toBe(4);
    expect(result.stderr).toBe("continuum: internal error: EIO: simulated\n");
  });
});

describe("continuum publish — concurrent runs", () => {
  /** Both runs read contract.yaml only after both have listed versions/, so both aim at v1. */
  function racingContexts(root: string, drafts: readonly [string, string]) {
    let arrived = 0;
    let release: () => void = () => undefined;
    const bothLoaded = new Promise<void>((resolve) => {
      release = resolve;
    });
    return drafts.map((draft) => {
      const io = captureOutput(root);
      const readText = async (path: string) => {
        if (!path.endsWith("contract.yaml")) return readFile(path, "utf8");
        arrived += 1;
        if (arrived === drafts.length) release();
        await bothLoaded;
        return draft;
      };
      return { io, context: { ...io.context, now: () => NOW, readText } };
    });
  }

  test("two publishes of different drafts: exactly one wins v1, the other exits 3", async () => {
    // Arrange
    const root = await alphaRepo();
    const other = CONTRACT_YAML.replace("log every sign-in", "log every sign-out");
    const runs = racingContexts(root, [CONTRACT_YAML, other]);

    // Act
    const codes = await Promise.all(runs.map((r) => run(["publish", "alpha"], r.context)));

    // Assert
    expect([...codes].sort()).toEqual([0, 3]);
    const winner = codes[0] === 0 ? 0 : 1;
    const loser = runs[1 - winner];
    expect(loser?.io.stderr()).toBe("continuum: v1 was published meanwhile; run publish again\n");
    const v1 = await readVersion(root, "v1");
    expect(firstLine(runs[winner]?.io.stdout() ?? "")).toBe(
      `published v1 (${v1.contentHash}, readiness: passed)`,
    );
    expect(v1.contract.requirements[1]?.acceptanceCriteria[0]?.response).toBe(
      winner === 0 ? "log every sign-in" : "log every sign-out",
    );
    expect(await versionFiles(root)).toEqual(["v1.yaml"]);
  });

  test("--json reports the lost race as publish/conflict", async () => {
    const root = await alphaRepo();
    const other = CONTRACT_YAML.replace("log every sign-in", "log every sign-out");
    const runs = racingContexts(root, [CONTRACT_YAML, other]);

    const codes = await Promise.all(
      runs.map((r) => run(["publish", "alpha", "--json"], r.context)),
    );

    const loser = runs[codes[0] === 3 ? 0 : 1];
    expect(JSON.parse(loser?.io.stdout() ?? "")).toEqual({
      ok: false,
      data: null,
      errors: [
        { rule: "publish/conflict", message: "v1 was published meanwhile; run publish again" },
      ],
    });
  });
});

describe.runIf(process.platform !== "win32")("continuum publish — symlinked versions/", () => {
  let outside: string;

  beforeEach(async () => {
    outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
  });

  afterEach(async () => {
    await rm(outside, { recursive: true, force: true });
  });

  test("never writes through a symlinked versions/ folder", async () => {
    const root = await alphaRepo();
    await symlink(outside, join(root, ALPHA, "versions"));

    const result = await publish(root);

    expect(result.exitCode).not.toBe(0);
    expect(await readdir(outside)).toEqual([]);
  });
});

describe.runIf(process.platform !== "win32")("continuum publish — symlinked state/", () => {
  test("refuses and writes no version file, so the Gate result is never lost", async () => {
    // Arrange: state/ is a symlink to a folder outside the repo
    const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
    const root = await alphaRepo();
    await symlink(outside, join(root, ALPHA, "state"));

    // Act
    const result = await publish(root);
    const rerun = await publish(root);

    // Assert: refused both times (never "unchanged"), no version, nothing written outside
    expect(result.exitCode).toBe(2);
    expect(rerun.exitCode).toBe(2);
    expect(await versionFiles(root)).toEqual([]);
    expect(await readdir(outside)).toEqual([]);
    await rm(outside, { recursive: true, force: true });
  });
});

describe("continuum publish — state folder checked before the version is written", () => {
  test("an unsafe state folder exits 3 and no version file is created", async () => {
    const root = await alphaRepo();
    vi.spyOn(state, "ensureStateDir").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ALPHA, "state")),
    );

    const result = await publish(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toMatch(/state is a symlink; publish never writes there\n$/);
    expect(await versionFiles(root)).toEqual([]);
  });

  test("an unexpected failure of the state folder check is an internal error (exit 4)", async () => {
    const root = await alphaRepo();
    vi.spyOn(state, "ensureStateDir").mockRejectedValueOnce(new Error("EIO: simulated"));

    const result = await publish(root);

    expect(result.exitCode).toBe(4);
    expect(await versionFiles(root)).toEqual([]);
  });
});

describe("continuum check — published versions", () => {
  test("passes an untouched history", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, CONTRACT, "log every sign-in", "log every sign-in and sign-out");
    await publish(root);

    const result = await cli(root, ["check"]);

    expect(result.stdout).not.toMatch(/version\/|integrity\//);
    expect(result.exitCode).toBe(0);
  });

  test("exits 2 with version/hash-mismatch when a published version is edited by hand", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, `${ALPHA}/versions/v1.yaml`, "title: Audit", "title: Audit log");

    const result = await cli(root, ["check"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toMatch(
      /^\.continuum\/features\/alpha\/versions\/v1\.yaml:\d+:\d+ version\/hash-mismatch: Contract Version v1 was modified after publishing$/m,
    );
  });

  test("exits 2 with version/decision-changed when a Decision listed in v1 is edited", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, DECISION_FILE, "Sessions last 30 minutes", "Sessions last 60 minutes");

    const result = await cli(root, ["check"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain(
      `${DECISION_FILE}:2:5 version/decision-changed: Decision "${DEC_ID}"`,
    );
  });

  test("exits 2 with version/gap when v1.yaml is deleted while v2 exists", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, CONTRACT, "log every sign-in", "log every sign-in and sign-out");
    await publish(root);
    await rm(join(root, ALPHA, "versions", "v1.yaml"));

    const result = await cli(root, ["check"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain(
      "version/gap: Contract Versions must run v1 to v2 with no gaps; missing: v1",
    );
  });

  test("a Decision naming items removed from the draft but present in v1 is not dangling", async () => {
    // Arrange: the Decision relates to REQ-002 and resolves OQ-001, both published in v1
    const root = await alphaRepo();
    await publish(root);
    const draft = withoutReq002(true);
    await writeRepoFiles(root, { [CONTRACT]: draft });

    // Act
    const result = await cli(root, ["check"]);

    // Assert
    expect(draft).not.toContain("REQ-002");
    expect(draft).not.toContain("OQ-001");
    expect(result.stdout).not.toContain("integrity/dangling-reference");
    expect(result.exitCode).not.toBe(2);
  });

  test("the same Decision is dangling when no version has the item", async () => {
    const root = await alphaRepo({ [CONTRACT]: withoutReq002(false) });

    const result = await cli(root, ["check"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain('integrity/dangling-reference: relatesTo names "REQ-002"');
  });
});

describe("continuum publish — Workflow state", () => {
  const STATE = `${ALPHA}/state/ba.yaml`;
  const stateOf = async (root: string) => {
    const loaded = loadYaml(await text(root, STATE), WorkflowState, STATE);
    if (!loaded.ok) throw new Error("state/ba.yaml does not load");
    return loaded.value;
  };

  test("creates state/ba.yaml with the readiness result of the published version", async () => {
    const root = await alphaRepo();

    await publish(root);

    const state = await stateOf(root);
    expect(state).toMatchObject({ role: "BA", feature: "alpha", workflow: "ba" });
    expect(state.currentStep).toBe("publish");
    expect(state.gateResults).toHaveLength(1);
    expect(state.gateResults[0]).toMatchObject({
      gate: "readiness",
      step: "publish",
      contractVersion: "v1",
      at: "2026-11-29T15:04:05Z",
    });
    const readiness = checkReadiness((await loadRepo(root)).features[0] as never).length;
    expect(state.gateResults[0]?.findings).toBe(readiness);
    expect(state.gateResults[0]?.outcome).toBe(readiness === 0 ? "passed" : "failed");
  });

  test("a second publish appends and leaves the first entry byte-identical", async () => {
    const root = await alphaRepo();
    await publish(root);
    const first = (await stateOf(root)).gateResults[0];
    await writeRepoFiles(root, { [CONTRACT]: CONTRACT_YAML.replace("log every", "log all") });

    await publish(root, [], new Date("2026-11-29T16:00:00Z"));

    const results = (await stateOf(root)).gateResults;
    expect(results.map((r) => r.contractVersion)).toEqual(["v1", "v2"]);
    expect(results[0]).toEqual(first);
    expect(results[1]?.at).toBe("2026-11-29T16:00:00Z");
  });

  test("an unchanged publish records nothing", async () => {
    const root = await alphaRepo();
    await publish(root);
    const before = await text(root, STATE);

    await publish(root);

    expect(await text(root, STATE)).toBe(before);
  });

  test("check never writes state", async () => {
    const root = await alphaRepo();

    await cli(root, ["check"]);

    await expect(text(root, STATE)).rejects.toThrow();
  });

  test("an invalid existing state file makes publish exit 2 and write nothing", async () => {
    const bad = "schemaVersion: 1\nrole: BA\n";
    const root = await alphaRepo({ [STATE]: bad });

    const result = await publish(root);

    expect(result.exitCode).toBe(2);
    expect(await versionFiles(root)).toEqual([]);
    expect(await text(root, STATE)).toBe(bad);
  });
});

describe("continuum publish — moves the BA Step (F1, D26)", () => {
  const STATE = `${ALPHA}/state/ba.yaml`;
  const baState = (step: string) =>
    `schemaVersion: 1\nrole: BA\nfeature: alpha\nworkflow: ba\ncurrentStep: ${step}\ngateResults: []\n`;
  const stateOf = async (root: string) => {
    const loaded = loadYaml(await text(root, STATE), WorkflowState, STATE);
    if (!loaded.ok) throw new Error("state/ba.yaml does not load");
    return loaded.value;
  };

  test.each(["decompose", "resolve-review", "update"])(
    "from %s sets currentStep publish with the readiness result",
    async (from) => {
      // Arrange
      const root = await alphaRepo({ [STATE]: baState(from) });

      // Act
      const result = await publish(root);

      // Assert
      expect(result.exitCode).toBe(0);
      const state = await stateOf(root);
      expect(state.currentStep).toBe("publish");
      expect(state.gateResults).toEqual([
        {
          gate: "readiness",
          step: "publish",
          contractVersion: "v1",
          outcome: "passed",
          at: "2026-11-29T15:04:05Z",
          findings: 0,
        },
      ]);
    },
  );

  test("from publish stays at publish and appends the result", async () => {
    const root = await alphaRepo({ [STATE]: baState("publish") });

    await publish(root);

    const state = await stateOf(root);
    expect(state.currentStep).toBe("publish");
    expect(state.gateResults).toHaveLength(1);
  });

  test("from elicit refuses with step/illegal-transition (exit 3) and writes nothing", async () => {
    // Arrange
    const root = await alphaRepo({ [STATE]: baState("elicit") });

    // Act
    const result = await publish(root, ["--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string; message: string }[] };
    expect(envelope.errors.map((e) => e.rule)).toEqual(["step/illegal-transition"]);
    expect(envelope.errors[0]?.message).toContain("decompose");
    expect(await versionFiles(root)).toEqual([]);
    expect(await text(root, STATE)).toBe(baState("elicit"));
  });

  test("from elicit refuses also when the draft equals the latest version", async () => {
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, { [STATE]: baState("elicit") });

    const result = await publish(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("elicit");
  });

  test("a state file with an unknown Step is refused with state/unknown-step (exit 2)", async () => {
    const root = await alphaRepo({ [STATE]: baState("implement") });

    const result = await publish(root, ["--json"]);

    expect(result.exitCode).toBe(2);
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string }[] };
    expect(envelope.errors.map((e) => e.rule)).toEqual(["state/unknown-step"]);
    expect(await versionFiles(root)).toEqual([]);
  });
});

describe("continuum publish — git plan (F4)", () => {
  interface PlanData {
    version: string;
    plan: {
      kind: string;
      version: string;
      files: string[];
      messageFiles: {
        commit: { path: string; text: string; written: boolean };
        pullRequest: { path: string; text: string; written: boolean };
      };
      steps: { id: string; argv: string[]; skipIf?: string[]; ifFails?: string[] }[];
    };
  }
  const dataOf = (stdout: string) => (JSON.parse(stdout) as { data: PlanData }).data;
  const SAFE = /^[A-Za-z0-9._/@:=-]+$/;
  const HELPER = "credential.helper=!gh auth git-credential";

  test("a first publish emits the plan for v1 staging every feature file, sorted", async () => {
    // Arrange
    const root = await alphaRepo({ ".git/HEAD": "ref: refs/heads/main\n" });

    // Act
    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    // Assert
    expect(plan.version).toBe("v1");
    expect(plan.files).toEqual([
      CONFIG,
      CONTRACT,
      DECISION_FILE,
      `${ALPHA}/state/ba.yaml`,
      `${ALPHA}/versions/v1.yaml`,
    ]);
    expect(plan.messageFiles.commit.path).toBe(".git/continuum/commit-message.txt");
    expect(plan.messageFiles.pullRequest.path).toBe(".git/continuum/pr-body.md");
  });

  test("the PR body counts open Escalations as status does: an answered Tester one is not open", async () => {
    const escalation = (id: string, raisedBy: string) => ({
      [`${ALPHA}/escalations/${id}.yaml`]: `schemaVersion: 1
id: ${id}
feature: alpha
raisedBy: ${raisedBy}
ownerRole: BA
question: What happens at 30 minutes exactly?
origin: { step: implement }
contractVersion: v1
status: open
createdAt: 2026-11-29T10:00:00Z
`,
    });
    const answer = `schemaVersion: 1
id: DEC-20261129-dddd
feature: alpha
what: The session ends
raisedBy: Tester
decidedBy: BA
why: Matches the policy
createdAt: 2026-11-29T10:00:00Z
provenance: stated
answers: [ESC-20261129-aaaa, ESC-20261129-bbbb]
`;
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, {
      ...escalation("ESC-20261129-aaaa", "Tester"),
      ...escalation("ESC-20261129-bbbb", "DEV"),
      [`${ALPHA}/decisions/DEC-20261129-dddd.yaml`]: answer,
    });

    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    expect(plan.messageFiles.pullRequest.text).toContain("1 Escalation");
    expect(plan.messageFiles.pullRequest.text).not.toContain("2 Escalation");
  });

  test("a later publish names v2 and its PR body compares with v1", async () => {
    const root = await alphaRepo();
    await publish(root);
    await edit(root, CONTRACT, "log every sign-in", "log every sign-in and sign-out");

    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    expect(plan.version).toBe("v2");
    expect(plan.files).toContain(`${ALPHA}/versions/v2.yaml`);
    expect(plan.messageFiles.pullRequest.text).toContain("### Changes since v1");
    expect(plan.messageFiles.pullRequest.text).toContain("| REQ-002.AC-01 | modified |");
  });

  test("an unchanged publish emits the plan for the latest version, so a failed push can be retried", async () => {
    const root = await alphaRepo();
    await publish(root);
    const first = dataOf((await publish(root, ["--json"])).stdout).plan;

    const retry = dataOf((await publish(root, ["--json"])).stdout);

    expect(retry.plan.version).toBe("v1");
    expect(retry.plan).toEqual(first);
    expect(retry.plan.steps.find((s) => s.id === "commit")?.skipIf).toBeDefined();
    expect(retry.plan.steps.find((s) => s.id === "pr")?.ifFails).toEqual([
      "gh",
      "pr",
      "view",
      "ba/alpha",
      "--json",
      "url",
      "--json",
      "state",
    ]);
  });

  const REVIEW_STATE = `${ALPHA}/state/review.yaml`;
  const LEDGER = `${ALPHA}/review/comments.yaml`;

  /** What `review record` and `review pull` leave behind for v1. */
  async function recordReview(root: string) {
    const { contentHash } = await readVersion(root, "v1");
    await writeRepoFiles(root, {
      [REVIEW_STATE]: `schemaVersion: 1
feature: alpha
pageId: "700001"
publishedBy: ba.example
publications:
  - contractVersion: v1
    contentHash: ${contentHash}
    pageVersion: 1
    recordedAt: 2026-11-29T15:05:00Z
`,
      [LEDGER]: "schemaVersion: 1\nfeature: alpha\ncomments: []\n",
    });
  }

  test.each([
    ["an unchanged publish", "log every sign-in", "v1"],
    ["a new publish", "log every sign-in and sign-out", "v2"],
  ])("%s stages the review record and the comment ledger", async (_name, response, version) => {
    // Arrange
    const root = await alphaRepo();
    await publish(root);
    await recordReview(root);
    await edit(root, CONTRACT, "log every sign-in", response);

    // Act
    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    // Assert
    expect(plan.version).toBe(version);
    expect(plan.files).toContain(REVIEW_STATE);
    expect(plan.files).toContain(LEDGER);
    expect(plan.steps.find((s) => s.id === "stage")?.argv).toEqual(
      expect.arrayContaining([REVIEW_STATE, LEDGER]),
    );
  });

  test("a hostile feature title never reaches argv", async () => {
    const hostile = CONTRACT_YAML.replace("title: Alpha", "title: \"$(touch pwned) `id` 'x'\"");
    const root = await alphaRepo({ [CONTRACT]: hostile });

    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    const elements = plan.steps.flatMap((s) => [
      ...s.argv,
      ...(s.skipIf ?? []),
      ...(s.ifFails ?? []),
    ]);
    expect([...new Set(elements.filter((e) => !SAFE.test(e)))]).toEqual([HELPER]);
  });

  test("creates .continuum/.work/ with a self-ignoring .gitignore and never stages it (D36)", async () => {
    // Arrange: a stray draft is already in the work folder
    const root = await alphaRepo({ ".continuum/.work/decision-draft.yaml": "what: x\n" });

    // Act
    const result = await publish(root, ["--json"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(await text(root, ".continuum/.work/.gitignore")).toBe("*\n");
    const { plan } = dataOf(result.stdout);
    expect(plan.files.filter((file) => file.startsWith(".continuum/.work/"))).toEqual([]);
    expect(await text(root, ".continuum/.work/decision-draft.yaml")).toBe("what: x\n");
  });

  test("a linked worktree's message files go under its own git dir (D36 amended)", async () => {
    // Arrange: the worktree's git dir lives outside the worktree
    const main = await repos.create({ ".git/worktrees/alpha/HEAD": "x\n" });
    const gitDir = join(main, ".git", "worktrees", "alpha");
    const root = await alphaRepo({ ".git": `gitdir: ${gitDir}\n` });

    // Act
    const { plan } = dataOf((await publish(root, ["--json"])).stdout);

    // Assert
    expect(plan.messageFiles.commit.path).toMatch(
      /^(\.\.\/)+.*\/\.git\/worktrees\/alpha\/continuum\/commit-message\.txt$/,
    );
    expect(await readFile(join(gitDir, "continuum", "commit-message.txt"), "utf8")).toBe(
      plan.messageFiles.commit.text,
    );
  });

  test("a git dir path outside the character class is plan/unsafe-argument: no plan", async () => {
    const root = await alphaRepo({ ".git": "gitdir: ../my main/.git/worktrees/alpha\n" });

    const result = await publish(root, ["--json"]);

    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as { data: unknown; errors: { rule: string }[] };
    expect(envelope.data).toBeNull();
    expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-argument"]);
    expect(await versionFiles(root)).toEqual([]);
  });

  test("a refusal (exit 2) has no plan", async () => {
    const root = await alphaRepo({ [CONTRACT]: "feature: [\n" });

    const result = await publish(root, ["--json"]);

    expect(result.exitCode).toBe(2);
    expect((JSON.parse(result.stdout) as { data: unknown }).data).toBeNull();
  });

  test("text output prints the plan after the result", async () => {
    const root = await alphaRepo();

    const result = await publish(root);

    const lines = result.stdout.split("\n");
    expect(lines[1]).toBe("git plan (the BA Workflow Skill runs it; continuum never runs git):");
    expect(lines).toContain("  auth: gh auth status");
  });

  test("the plan is byte-identical across runs on equal repos", async () => {
    const first = await publish(await alphaRepo(), ["--json"]);
    const second = await publish(await alphaRepo(), ["--json"]);

    expect(second.stdout).toBe(first.stdout);
  });
});

describe("continuum publish — unchanged draft still moves the Step (M1, F1, D26)", () => {
  const STATE = `${ALPHA}/state/ba.yaml`;
  const stateOf = async (root: string) => {
    const loaded = loadYaml(await text(root, STATE), WorkflowState, STATE);
    if (!loaded.ok) throw new Error("state/ba.yaml does not load");
    return loaded.value;
  };

  test.each(["decompose", "update", "resolve-review"])(
    "from %s an unchanged publish moves to publish, exits 0 and records no new Gate result",
    async (step) => {
      // Arrange: v1 published, then the BA moves back to `step` without editing the draft
      const root = await alphaRepo();
      await publish(root);
      const published = await stateOf(root);
      await writeRepoFiles(root, {
        [STATE]: (await text(root, STATE)).replace("currentStep: publish", `currentStep: ${step}`),
      });

      // Act
      const result = await publish(root, ["--json"]);

      // Assert
      expect(result.exitCode).toBe(0);
      const data = (JSON.parse(result.stdout) as { data: Record<string, unknown> }).data;
      expect(data).toMatchObject({ version: "v1", unchanged: true, from: step, to: "publish" });
      const after = await stateOf(root);
      expect(after.currentStep).toBe("publish");
      expect(after.gateResults).toEqual(published.gateResults);
    },
  );

  test("then resolve-review is a legal next step", async () => {
    const root = await alphaRepo();
    await publish(root);
    await cli(root, ["step", "alpha", "update", "--synced"]);
    await cli(root, ["step", "alpha", "decompose"]);
    await publish(root);

    const result = await cli(root, ["step", "alpha", "resolve-review"]);

    expect(result.exitCode).toBe(0);
  });

  test("from publish an unchanged publish writes nothing and reports no move", async () => {
    const root = await alphaRepo();
    await publish(root);
    const before = await text(root, STATE);

    const result = await publish(root, ["--json"]);

    expect(await text(root, STATE)).toBe(before);
    const data = (JSON.parse(result.stdout) as { data: Record<string, unknown> }).data;
    expect(data).not.toHaveProperty("to");
  });

  test("text output names the Step move", async () => {
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, {
      [STATE]: (await text(root, STATE)).replace("currentStep: publish", "currentStep: decompose"),
    });

    const result = await publish(root);

    expect(result.stdout.split("\n").slice(0, 2)).toEqual([
      "nothing to publish: draft equals v1",
      "BA Step: decompose → publish",
    ]);
  });

  test("an unsafe state folder on the unchanged path is usage/unsafe-path (exit 3)", async () => {
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, {
      [STATE]: (await text(root, STATE)).replace("currentStep: publish", "currentStep: update"),
    });
    vi.spyOn(state, "writeBaState").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ALPHA, "state")),
    );

    const result = await publish(root, ["--json"]);

    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string }[] };
    expect(envelope.errors.map((e) => e.rule)).toEqual(["usage/unsafe-path"]);
  });
});

describe.runIf(process.platform !== "win32")(
  "continuum publish — the work folder is never reached through a symlink (D36, M2)",
  () => {
    test("a symlinked .continuum/.work is plan/unsafe-path (exit 3): no plan, nothing written", async () => {
      // Arrange
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      const root = await alphaRepo();
      await symlink(outside, join(root, ".continuum", ".work"));

      // Act
      const result = await publish(root, ["--json"]);

      // Assert
      expect(result.exitCode).toBe(3);
      const envelope = JSON.parse(result.stdout) as {
        data: unknown;
        errors: { rule: string; message: string }[];
      };
      expect(envelope.data).toBeNull();
      expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-path"]);
      expect(envelope.errors[0]?.message).toContain(".continuum/.work is a symlink");
      expect(await versionFiles(root)).toEqual([]);
      expect(await readdir(outside)).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    });

    test("a work 'folder' that is a file is plan/unsafe-path", async () => {
      const root = await alphaRepo({ ".continuum/.work": "x\n" });

      const result = await publish(root, ["--json"]);

      expect(result.exitCode).toBe(3);
      const envelope = JSON.parse(result.stdout) as { errors: { rule: string; message: string }[] };
      expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-path"]);
      expect(envelope.errors[0]?.message).toContain("is not a folder");
    });

    test("an unchanged publish checks the work folder too", async () => {
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      const root = await alphaRepo();
      await publish(root);
      await rm(join(root, ".continuum", ".work"), { recursive: true });
      await symlink(outside, join(root, ".continuum", ".work"));

      const result = await publish(root);

      expect(result.exitCode).toBe(3);
      expect(result.stderr).toContain(".continuum/.work is a symlink");
      expect(await readdir(outside)).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    });
  },
);

describe("continuum publish — plan refusals reached through the plan builder", () => {
  test("an argument failing the character test is plan/unsafe-argument: no plan, nothing written", async () => {
    // Arrange: the builder reports an unsafe argument
    const root = await alphaRepo();
    vi.spyOn(plan, "buildPublishPlan").mockReturnValueOnce({ unsafe: ["a b"] });

    // Act
    const result = await publish(root, ["--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string; message: string }[] };
    expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-argument"]);
    expect(await versionFiles(root)).toEqual([]);
  });
});

describe("continuum publish — the CLI writes the message files itself (security)", () => {
  interface Plan {
    messageFiles: Record<
      "commit" | "pullRequest",
      { path: string; text: string; written: boolean }
    >;
  }
  const planOf = (stdout: string) => (JSON.parse(stdout) as { data: { plan: Plan } }).data.plan;

  test("both files exist with exactly the plan's text, and are marked written", async () => {
    // Arrange
    const root = await alphaRepo();

    // Act
    const plan = planOf((await publish(root, ["--json"])).stdout);

    // Assert
    for (const file of Object.values(plan.messageFiles)) {
      expect(file.written).toBe(true);
      expect(await text(root, file.path)).toBe(file.text);
    }
  });

  test("an old plain message file is replaced; an unchanged publish rewrites both", async () => {
    const root = await alphaRepo({ ".git/continuum/pr-body.md": "stale\n" });
    await publish(root);

    const plan = planOf((await publish(root, ["--json"])).stdout);

    expect(await text(root, ".git/continuum/pr-body.md")).toBe(plan.messageFiles.pullRequest.text);
  });

  test.runIf(process.platform !== "win32")(
    "a symlinked <gitdir>/continuum/pr-body.md is refused: nothing published, the target untouched",
    async () => {
      // Arrange
      const secrets = await mkdtemp(join(tmpdir(), "continuum-secret-"));
      await writeFile(join(secrets, "id_rsa"), "SECRET\n");
      const root = await alphaRepo({ ".git/HEAD": "x\n" });
      await mkdir(join(root, ".git", "continuum"), { recursive: true });
      await symlink(join(secrets, "id_rsa"), join(root, ".git", "continuum", "pr-body.md"));

      // Act
      const result = await publish(root, ["--json"]);

      // Assert
      expect(result.exitCode).toBe(3);
      const envelope = JSON.parse(result.stdout) as {
        data: unknown;
        errors: { rule: string; message: string }[];
      };
      expect(envelope.data).toBeNull();
      expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-path"]);
      expect(envelope.errors[0]?.message).toContain(
        ".git/continuum/pr-body.md is not a plain file",
      );
      expect(await versionFiles(root)).toEqual([]);
      expect(await readFile(join(secrets, "id_rsa"), "utf8")).toBe("SECRET\n");
      await rm(secrets, { recursive: true, force: true });
    },
  );

  test("a folder where commit-message.txt should be is refused", async () => {
    const root = await alphaRepo({ ".git/continuum/commit-message.txt/x": "x\n" });

    const result = await publish(root, ["--json"]);

    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout) as { errors: { rule: string; message: string }[] };
    expect(envelope.errors[0]?.message).toContain(
      ".git/continuum/commit-message.txt is not a plain file",
    );
  });

  test.runIf(process.platform !== "win32")(
    "a symlinked .gitignore in the work folder is refused",
    async () => {
      const root = await alphaRepo();
      await mkdir(join(root, ".continuum", ".work"), { recursive: true });
      await symlink("/dev/null", join(root, ".continuum", ".work", ".gitignore"));

      const result = await publish(root, ["--json"]);

      expect(result.exitCode).toBe(3);
      expect(
        (JSON.parse(result.stdout) as { errors: { message: string }[] }).errors[0]?.message,
      ).toContain(".continuum/.work/.gitignore is not a plain file");
    },
  );

  test("a work-folder .gitignore with other content is rewritten to *", async () => {
    const root = await alphaRepo({ ".continuum/.work/.gitignore": "!pr-body.md\n" });

    await publish(root);

    expect(await text(root, ".continuum/.work/.gitignore")).toBe("*\n");
  });

  test("text output names the message files as written by continuum", async () => {
    const root = await alphaRepo();

    const result = await publish(root);

    expect(result.stdout).toContain("  written by continuum: .git/continuum/commit-message.txt\n");
  });
});

describe.runIf(process.platform !== "win32")(
  "continuum publish — the git dir's continuum folder",
  () => {
    test("a symlinked <gitdir>/continuum is plan/unsafe-path; nothing is written through it", async () => {
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      const root = await alphaRepo({ ".git/HEAD": "x\n" });
      await symlink(outside, join(root, ".git", "continuum"));

      const result = await publish(root, ["--json"]);

      expect(result.exitCode).toBe(3);
      const envelope = JSON.parse(result.stdout) as { errors: { rule: string; message: string }[] };
      expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-path"]);
      expect(envelope.errors[0]?.message).toContain(".git/continuum is a symlink");
      expect(await readdir(outside)).toEqual([]);
      expect(await versionFiles(root)).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    });

    test("a <gitdir>/continuum that is a file is plan/unsafe-path", async () => {
      const root = await alphaRepo({ ".git/continuum": "x\n" });

      const result = await publish(root, ["--json"]);

      expect(result.exitCode).toBe(3);
      expect(
        (JSON.parse(result.stdout) as { errors: { message: string }[] }).errors[0]?.message,
      ).toContain(".git/continuum is not a folder");
    });

    test("a symlinked .git is plan/unsafe-path", async () => {
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      const root = await alphaRepo();
      await symlink(outside, join(root, ".git"));

      const result = await publish(root, ["--json"]);

      expect(result.exitCode).toBe(3);
      expect(await readdir(outside)).toEqual([]);
      await rm(outside, { recursive: true, force: true });
    });
  },
);

const TIE_DEC = "DEC-20261129-bbbb";
const TIE_CONFIG = `${CONFIG_YAML}requiredReviewers:
  - { id: qa, name: Test Lead, role: Tester, confluenceUser: test.lead }
tieBreaker: qa
`;
const withConflict = (base: string) =>
  `${base}  - id: OQ-002
    kind: reviewer-conflict
    question: Which limit applies?
    resolvedBy: ${TIE_DEC}
`;
const tieDecision = `schemaVersion: 1
id: ${TIE_DEC}
feature: alpha
what: The first limit applies
raisedBy: Elicit
decidedBy: Product Owner
why: It is the stricter one
provenance: confirmed
resolves: [OQ-002]
createdAt: 2026-11-29T10:00:00Z
`;

describe("continuum publish — tie-breaker (REV-06)", () => {
  const publishedFindings = async (config: string) => {
    const root = await repos.create({
      [CONFIG]: config,
      [CONTRACT]: withConflict(CONTRACT_YAML),
      [DECISION_FILE]: DECISION_YAML,
      [`${ALPHA}/decisions/${TIE_DEC}.yaml`]: tieDecision,
    });
    const result = await publish(root);
    expect(result.stderr).toBe("");
    return (await readVersion(root, "v1")).readiness;
  };

  test("a reviewer-conflict decided by someone else is recorded as a Gate finding", async () => {
    const without = await publishedFindings(CONFIG_YAML);
    const withTieBreaker = await publishedFindings(TIE_CONFIG);

    expect(withTieBreaker.passed).toBe(false);
    expect(withTieBreaker.findings).toBe(without.findings + 1);
  });
});
