import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
    expect(result).toEqual({
      exitCode: 0,
      stdout: `published v1 (${v1.contentHash}, readiness: passed)\n`,
      stderr: "",
    });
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
    expect(result.stdout).toBe(`published v2 (${v2.contentHash}, readiness: passed)\n`);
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

    expect(result).toEqual({
      exitCode: 0,
      stdout: "nothing to publish: draft equals v1\n",
      stderr: "",
    });
    expect(await versionFiles(root)).toEqual(["v1.yaml"]);
  });

  test("treats a reformatted draft (key order, quotes, flow style, comments) as unchanged", async () => {
    const root = await alphaRepo();
    await publish(root);
    await writeRepoFiles(root, { [CONTRACT]: REFORMATTED_YAML });

    const result = await publish(root);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("nothing to publish: draft equals v1\n");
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
    expect(result.stdout).toMatch(
      new RegExp(`^published v1 \\(sha256:[0-9a-f]{64}, readiness: ${expected} findings\\)\\n$`),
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
      data: { feature: "alpha", version: "v1", unchanged: true },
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
    const root = await alphaRepo();
    vi.spyOn(atomicWrite, "createFileExclusive").mockRejectedValueOnce(
      new atomicWrite.UnsafePathError("symlink", join(root, ALPHA, "versions")),
    );

    const result = await publish(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toMatch(/versions is a symlink; publish never writes there\n$/);
    expect(await versionFiles(root)).toEqual([]);
  });
  test("reports an unexpected write failure as an internal error (exit 4)", async () => {
    const root = await alphaRepo();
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
    expect(runs[winner]?.io.stdout()).toBe(`published v1 (${v1.contentHash}, readiness: passed)\n`);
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
