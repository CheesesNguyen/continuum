import { readdir, readFile } from "node:fs/promises";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  COVERING_PLAN,
  DEV_PLAN,
  DEV_STATE,
  ESC_FILE,
  ESC_ID,
  FEATURE,
  FEATURE_DIR,
  devRepoFiles,
  escalationYaml,
  fileOf,
} from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum escalation answer` and `continuum trace` (P5-12): SC3's BA leg and SC6.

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
    randomHex4: () => "beef",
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

const DRAFT = [
  "what: A used reset link stops working at once.",
  "raisedBy: DEV",
  "decidedBy: BA",
  "why: Single-use links are safer.",
  "provenance: confirmed",
  "",
].join("\n");
const NEW_DECISION = "DEC-20261201-beef";
const NEW_DECISION_FILE = `${FEATURE_DIR}/decisions/${NEW_DECISION}.yaml`;

const decisionFiles = async (root: string) =>
  (await readdir(fileOf(root, `${FEATURE_DIR}/decisions`)).catch(() => [] as string[])).sort();

describe("escalation answer", () => {
  test("writes a Decision with answers and returns the BA plan", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      DRAFT,
    );

    expect(result.exitCode).toBe(0);
    expect(result.envelope.data).toMatchObject({
      id: NEW_DECISION,
      file: NEW_DECISION_FILE,
      answers: [ESC_ID],
      plan: { kind: "escalation-answer", branch: `ba/${FEATURE}`, answers: [ESC_ID] },
    });
    const written = await readFile(fileOf(root, NEW_DECISION_FILE), "utf8");
    expect(written).toContain(`answers:\n  - ${ESC_ID}`);
    expect(written).toContain(`feature: ${FEATURE}`);
  });

  test("text output names the Decision and prints the plan", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      DRAFT,
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`recorded ${NEW_DECISION}: ${NEW_DECISION_FILE}`);
    expect(result.stdout).toContain("git plan");
    expect(result.stdout).toContain(`ba/${FEATURE}`);
  });

  test("reads the draft from a file", async () => {
    const root = await repos.create(await devRepoFiles({ extra: { "draft.yaml": DRAFT } }));

    const result = await cli(root, [
      "escalation",
      "answer",
      FEATURE,
      ESC_ID,
      "--input",
      "draft.yaml",
    ]);

    expect(result.exitCode).toBe(0);
    expect(await decisionFiles(root)).toEqual([`${NEW_DECISION}.yaml`]);
  });

  test("accepts a draft that already names the same Escalation", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      `${DRAFT}answers: [${ESC_ID}]\n`,
    );

    expect(result.exitCode).toBe(0);
  });

  test("refuses a draft that names another Escalation", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      `${DRAFT}answers: [ESC-20261201-ffff]\n`,
    );

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/invalid-arguments");
    expect(await decisionFiles(root)).toEqual([]);
  });

  test("refuses a malformed Escalation ID and writes nothing", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(
      root,
      ["escalation", "answer", FEATURE, "ESC-1", "--input", "-"],
      DRAFT,
    );

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/invalid-arguments");
    expect(await decisionFiles(root)).toEqual([]);
  });

  test("refuses an invalid draft with exit 2 and writes nothing", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await json(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      "what: only this\n",
    );

    expect(result.exitCode).toBe(2);
    expect(result.envelope.ok).toBe(false);
    expect(await decisionFiles(root)).toEqual([]);
  });

  test("refuses a draft whose relatesTo names an unknown item", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(
      root,
      ["escalation", "answer", FEATURE, ESC_ID, "--input", "-"],
      `${DRAFT}relatesTo: [REQ-099.AC-01]\n`,
    );

    expect(result.exitCode).toBe(2);
    expect(await decisionFiles(root)).toEqual([]);
  });

  test("refuses a missing input file with exit 2", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(root, [
      "escalation",
      "answer",
      FEATURE,
      ESC_ID,
      "--input",
      "nope.yaml",
    ]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("file/missing");
  });

  test("refuses an unknown feature with exit 3", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await cli(root, ["escalation", "answer", "nope", ESC_ID, "--input", "-"], DRAFT);

    expect(result.exitCode).toBe(3);
  });
});

const SPEC = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
cases:
  - id: TC-001
    acs: [REQ-001.AC-01]
    kind: happy
    title: A known email receives the reset email
    steps: [Submit a known email]
    expected: [The email arrives]
    provenance: confirmed
`;

function stateWithFiles(): string {
  return [
    "schemaVersion: 1",
    "role: DEV",
    `feature: ${FEATURE}`,
    "workflow: dev",
    "currentStep: implement",
    "contractVersion: v1",
    "gateResults:",
    "  - gate: phase-review",
    "    step: implement",
    "    contractVersion: v1",
    "    outcome: passed",
    "    at: 2026-12-01T09:00:00Z",
    "    findings: 0",
    "    phase: P1",
    "    changedFiles: [src/reset.ts, src/mail.ts]",
    "",
  ].join("\n");
}

async function traceRepo(withSpec: boolean) {
  return repos.create(
    await devRepoFiles({
      state: stateWithFiles(),
      extra: {
        [DEV_PLAN]: COVERING_PLAN,
        ...(withSpec ? { [`${FEATURE_DIR}/test-spec.yaml`]: SPEC } : {}),
      },
    }),
  );
}

describe("trace", () => {
  test("--json lists each AC with test cases, phase, files and gaps", async () => {
    const root = await traceRepo(true);

    const result = await json(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(0);
    const data = result.envelope.data as {
      testSpec: string;
      entries: { ac: string; testCases: string[]; phase?: string; files: string[] }[];
      gaps: { ac: string; gap: string }[];
    };
    expect(data.testSpec).toBe("present");
    expect(data.entries[0]).toEqual({
      requirement: "REQ-001",
      ac: "REQ-001.AC-01",
      testCases: ["TC-001"],
      phase: "P1",
      files: ["src/reset.ts", "src/mail.ts"],
    });
    expect(data.gaps).toContainEqual({ ac: "REQ-001.AC-02", gap: "no test case" });
    expect(data.gaps).toContainEqual({ ac: "REQ-002.AC-01", gap: "no code" });
  });

  test("text output golden for one AC", async () => {
    const root = await traceRepo(true);

    const result = await cli(root, ["trace", FEATURE, "REQ-001.AC-01"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      [
        "REQ-001 REQ-001.AC-01",
        "  test cases: TC-001",
        "  phase: P1",
        "  files: src/reset.ts, src/mail.ts",
        "",
      ].join("\n"),
    );
  });

  test("without a Test Spec says none yet and lists no test-case gap", async () => {
    const root = await traceRepo(false);

    const result = await cli(root, ["trace", FEATURE]);

    expect(result.stdout).toContain("Test Spec: none yet");
    expect(result.stdout).not.toContain("no test case");
    expect(result.stdout).toContain("gap: REQ-002.AC-01: no code");
  });

  test("an unknown ID exits 1 with trace/unknown-id", async () => {
    const root = await traceRepo(true);

    const result = await json(root, ["trace", FEATURE, "REQ-099"]);

    expect(result.exitCode).toBe(1);
    expect(result.envelope.errors[0]?.rule).toBe("trace/unknown-id");
  });

  test("a malformed ID exits 3", async () => {
    const root = await traceRepo(true);

    const result = await cli(root, ["trace", FEATURE, "banana"]);

    expect(result.exitCode).toBe(3);
  });

  test("with no DEV state traces the Test Spec's version, with no phase, files or code gap", async () => {
    const root = await repos.create(
      await devRepoFiles({
        v2: true,
        extra: { [`${FEATURE_DIR}/test-spec.yaml`]: SPEC, [DEV_PLAN]: COVERING_PLAN },
      }),
    );

    const result = await json(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(0);
    const data = result.envelope.data as { entries: unknown[]; gaps: { gap: string }[] };
    expect(data).toMatchObject({ devState: "none yet", contractVersion: "v1" });
    expect(data.entries[0]).toEqual({
      requirement: "REQ-001",
      ac: "REQ-001.AC-01",
      testCases: ["TC-001"],
      files: [],
    });
    expect(data.gaps.map((g) => g.gap)).not.toContain("no code");
  });

  test("with no DEV state and no Test Spec traces the latest version and says so", async () => {
    const root = await repos.create(await devRepoFiles({ v2: true }));

    const result = await cli(root, ["trace", FEATURE, "REQ-001.AC-01"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      [
        "DEV state: none yet; tracing Contract Version v2",
        "Test Spec: none yet",
        "REQ-001 REQ-001.AC-01",
        "  test cases: none",
        "  phase: none",
        "  files: none",
        "",
      ].join("\n"),
    );
  });

  test("a feature with no published version exits 3 with usage/no-version", async () => {
    const root = await repos.create(await devRepoFiles({ noVersion: true }));

    const result = await json(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/no-version");
  });

  test("a DEV state on a version that is not published is still dev/no-state", async () => {
    const root = await repos.create(
      await devRepoFiles({ state: stateWithFiles().replaceAll(": v1", ": v9") }),
    );

    const result = await json(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("dev/no-state");
  });

  test("with no DEV state, a Test Spec on an unpublished version is usage/unknown-version", async () => {
    const spec = SPEC.replace("contractVersion: v1", "contractVersion: v9");
    const root = await repos.create(
      await devRepoFiles({ extra: { [`${FEATURE_DIR}/test-spec.yaml`]: spec } }),
    );

    const result = await json(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(3);
    expect(result.envelope.errors[0]?.rule).toBe("usage/unknown-version");
  });

  test("--json with a DEV state has only the four keys", async () => {
    const root = await traceRepo(true);

    const result = await json(root, ["trace", FEATURE]);

    expect(Object.keys(result.envelope.data ?? {})).toEqual([
      "feature",
      "testSpec",
      "entries",
      "gaps",
    ]);
  });

  test("an invalid file exits 2 and traces nothing", async () => {
    const root = await repos.create(
      await devRepoFiles({ state: stateWithFiles(), extra: { [DEV_PLAN]: "phases: nope\n" } }),
    );

    const result = await cli(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("nothing traced");
  });

  test("a bad feature ID exits 3", async () => {
    const root = await traceRepo(true);

    const result = await cli(root, ["trace", "Bad Feature"]);

    expect(result.exitCode).toBe(3);
  });

  test("outside a repo exits 3", async () => {
    const root = await repos.create({});

    const result = await cli(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(3);
  });

  test("is read-only: an Escalation and the state are left as they were", async () => {
    const root = await repos.create(
      await devRepoFiles({
        state: stateWithFiles(),
        extra: { [ESC_FILE]: escalationYaml("open") },
      }),
    );

    const result = await cli(root, ["trace", FEATURE]);

    expect(result.exitCode).toBe(0);
    expect(await readFile(fileOf(root, DEV_STATE), "utf8")).toBe(stateWithFiles());
  });
});
