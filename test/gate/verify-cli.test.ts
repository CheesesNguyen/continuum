import { cp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { stringifyYaml } from "../../src/io/yaml.ts";
import { captureOutput } from "../helpers/capture.ts";
import { failingContract, passingContract } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum verify` end to end on a base checkout and a PR head on disk (P5-11): trusted inputs
// come only from --base-dir and --trusted-config, symlinks are refused, --changed-files uses the
// Phase 4 parser, exit 0 only with no finding, and the --json envelope.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-11-30T10:00:00Z");
const FEATURE = "password-reset";
const DIR = `.continuum/features/${FEATURE}`;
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
const STATE = `schemaVersion: 1
role: DEV
feature: ${FEATURE}
workflow: dev
currentStep: finish
contractVersion: v1
gateResults:
${gate("P1")}
${gate("P2")}
`;
const CHANGED = `M\tsrc/reset.ts\nA\t${DIR}/state/dev.yaml\nA\t${DIR}/dev/plan.yaml\n`;

async function cli(cwd: string, args: readonly string[], stdin?: string) {
  const io = captureOutput(cwd);
  const context: CliContext = {
    ...io.context,
    now: () => NOW,
    ...(stdin === undefined ? {} : { readStdin: () => Promise.resolve(stdin) }),
  };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

interface Pair {
  readonly base: string;
  readonly head: string;
  readonly work: string;
}

/** A base with v1 published, and a head that copies it and finishes the DEV Workflow. */
async function pair(contract = CONTRACT): Promise<Pair> {
  const base = await repos.create({
    ".continuum/config.yaml": CONFIG,
    [`${DIR}/contract.yaml`]: contract,
  });
  const published = await cli(base, ["publish", FEATURE]);
  if (published.exitCode !== 0) throw new Error(published.stdout + published.stderr);
  const head = await repos.create();
  await cp(join(base, ".continuum"), join(head, ".continuum"), { recursive: true });
  await mkdir(join(head, DIR, "state"), { recursive: true });
  await mkdir(join(head, DIR, "dev"), { recursive: true });
  await writeFile(join(head, DIR, "state/dev.yaml"), STATE);
  await writeFile(join(head, DIR, "dev/plan.yaml"), PLAN);
  const work = await repos.create({ "changed.txt": CHANGED });
  return { base, head, work };
}

function verifyArgs(p: Pair, extra: readonly string[] = []): string[] {
  return [
    "verify",
    "--base-dir",
    p.base,
    "--trusted-config",
    join(p.base, ".continuum/config.yaml"),
    "--changed-files",
    join(p.work, "changed.txt"),
    "--branch",
    `dev/${FEATURE}`,
    "--pr-author",
    "dana-dev",
    ...extra,
  ];
}

type Envelope = {
  ok: boolean;
  data: { feature: string | null; changedPaths: number; passed: boolean } | null;
  errors: { rule: string; file?: string }[];
};
const parsed = (text: string): Envelope => JSON.parse(text) as Envelope;
const rulesOf = (text: string): string[] => parsed(text).errors.map((e) => e.rule);

describe("continuum verify", () => {
  test("a finished DEV pull request passes with exit 0", async () => {
    const p = await pair();
    const result = await cli(p.head, verifyArgs(p));
    expect(result.stdout).toBe(`verify: passed (feature ${FEATURE}, 3 changed paths)\n`);
    expect(result.exitCode).toBe(0);
  });

  test("--json writes the envelope", async () => {
    const p = await pair();
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(parsed(result.stdout)).toEqual({
      ok: true,
      data: { feature: FEATURE, changedPaths: 3, passed: true },
      errors: [],
    });
  });

  test("a failing rule exits 1 with its code in text and JSON", async () => {
    const p = await pair();
    await writeFile(join(p.head, DIR, "state/dev.yaml"), STATE.replace("finish", "implement"));
    const text = await cli(p.head, verifyArgs(p));
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("verify/gate-missing");
    expect(text.stdout).toContain("verify: 1 problem");
    const json = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(json.exitCode).toBe(1);
    expect(parsed(json.stdout).ok).toBe(false);
    expect(rulesOf(json.stdout)).toEqual(["verify/gate-missing"]);
  });

  test("a feature that is not on the base exits 1 and the summary says so", async () => {
    const p = await pair();
    await rm(join(p.base, DIR), { recursive: true });
    const changed = `A\t${DIR}/state/dev.yaml\nA\t${DIR}/dev/plan.yaml\n`;
    await writeFile(join(p.work, "changed.txt"), changed);
    const text = await cli(p.head, verifyArgs(p));
    expect(text.stdout).toContain("verify/not-handed-off");
    expect(text.stdout).toContain(
      `verify: 1 problem (feature ${FEATURE} is not on the base branch, 2 changed paths)\n`,
    );
    expect(text.exitCode).toBe(1);
    const json = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(rulesOf(json.stdout)).toEqual(["verify/not-handed-off"]);
    expect(parsed(json.stdout).data).toEqual({ feature: null, changedPaths: 2, passed: false });
    expect(json.exitCode).toBe(1);
  });

  test("a tester/ branch whose feature is not on the base names the feature", async () => {
    const p = await pair();
    await rm(join(p.base, DIR), { recursive: true });

    const result = await cli(p.head, [...verifyArgs(p), "--branch", `tester/${FEATURE}`]);

    expect(result.stdout).toContain(`(feature ${FEATURE} is not on the base branch, `);
    expect(result.exitCode).toBe(1);
  });

  test("a version that fails the Readiness Gate exits 1 and names the way out", async () => {
    const p = await pair(stringifyYaml(await failingContract()));
    const result = await cli(p.head, verifyArgs(p));
    expect(result.stdout).toContain("verify/readiness-failed");
    expect(result.stdout).toContain("the BA must publish a version that passes it");
    expect(result.stdout).toContain(`verify: 1 problem (feature ${FEATURE}, 3 changed paths)\n`);
    expect(result.exitCode).toBe(1);
  });

  test("--changed-files - reads stdin", async () => {
    const p = await pair();
    const args = verifyArgs(p).map((a) => (a === join(p.work, "changed.txt") ? "-" : a));
    const result = await cli(p.head, [...args, "--json"], "M\tsrc/a.ts\n");
    expect(parsed(result.stdout).data?.changedPaths).toBe(1);
    expect(result.exitCode).toBe(0);
  });

  test("a rename from the Tester folder counts both paths", async () => {
    const p = await pair();
    await writeFile(
      join(p.work, "changed.txt"),
      "R100\ttests/continuum/a.test.ts\tsrc/a.test.ts\n",
    );
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(rulesOf(result.stdout)).toEqual(["verify/tester-test-edited"]);
    expect(result.exitCode).toBe(1);
  });

  test("a missing --changed-files file exits 2", async () => {
    const p = await pair();
    await rm(join(p.work, "changed.txt"));
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(rulesOf(result.stdout)).toEqual(["file/missing"]);
    expect(result.exitCode).toBe(2);
  });

  test("an invalid --trusted-config exits 2", async () => {
    const p = await pair();
    await writeFile(
      join(p.work, "config.yaml"),
      "schemaVersion: 1\nlanguage: en\nskipGates: true\n",
    );
    const args = verifyArgs(p).map((a) =>
      a === join(p.base, ".continuum/config.yaml") ? join(p.work, "config.yaml") : a,
    );
    const result = await cli(p.head, [...args, "--json"]);
    expect(rulesOf(result.stdout)).toEqual(["schema/invalid"]);
    expect(result.exitCode).toBe(2);
  });

  test("a head with no .continuum/ is a usage error", async () => {
    const p = await pair();
    const empty = await repos.create({ ".git/HEAD": "ref: x\n" });
    const result = await cli(empty, verifyArgs(p, ["--json"]));
    expect(rulesOf(result.stdout)).toEqual(["usage/no-repo"]);
    expect(result.exitCode).toBe(3);
  });

  test("an invalid head file exits 2 and names the head", async () => {
    const p = await pair();
    await writeFile(join(p.head, DIR, "dev/plan.yaml"), "schemaVersion: 1\nbogus: [\n");
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(result.exitCode).toBe(2);
    expect(parsed(result.stdout).errors[0]?.file).toBe(`head:${DIR}/dev/plan.yaml`);
  });

  test("a missing --base-dir exits 2", async () => {
    const p = await pair();
    const args = verifyArgs(p).map((a) => (a === p.base ? join(p.work, "nope") : a));
    const result = await cli(p.head, [...args, "--json"]);
    expect(rulesOf(result.stdout)).toEqual(["file/missing"]);
    expect(result.exitCode).toBe(2);
  });
});

describe("continuum verify refuses symlinks", () => {
  test("--base-dir that is itself a symlink", async () => {
    const p = await pair();
    const link = join(p.work, "base-link");
    await symlink(p.base, link);
    const args = verifyArgs(p).map((a) => (a === p.base ? link : a));
    const result = await cli(p.head, [...args, "--json"]);
    expect(rulesOf(result.stdout)).toEqual(["file/ignored"]);
    expect(result.exitCode).toBe(2);
  });

  test.each([
    [".continuum", "base"],
    [`${DIR}/versions`, "base"],
    [`${DIR}/versions/v1.yaml`, "base"],
    [DIR, "head"],
    [`${DIR}/state`, "head"],
  ])("a symlink at %s in the %s tree", async (path, which) => {
    const p = await pair();
    const root = which === "base" ? p.base : p.head;
    const target = join(root, path);
    const moved = join(p.work, "moved");
    await cp(target, moved, { recursive: true });
    await rm(target, { recursive: true });
    await symlink(moved, target);
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    const envelope = parsed(result.stdout);
    expect(envelope.errors.map((e) => e.rule)).toContain("file/ignored");
    expect(envelope.errors[0]?.file?.startsWith(`${which}:`)).toBe(true);
    expect(result.exitCode).toBe(2);
  });

  test("a symlink in another feature's folder of the head", async () => {
    const p = await pair();
    await mkdir(join(p.head, ".continuum/features/other"), { recursive: true });
    await symlink(join(p.work, "changed.txt"), join(p.head, ".continuum/features/other/x.yaml"));
    const result = await cli(p.head, verifyArgs(p, ["--json"]));
    expect(rulesOf(result.stdout)).toEqual(["file/ignored"]);
    expect(result.exitCode).toBe(2);
  });
});
