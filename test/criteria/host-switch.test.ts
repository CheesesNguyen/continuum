// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real `git init` only
// to give each temp repo a real git dir with no remote, so every sync is skipped.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import { BA_TRANSITIONS, isBaStep } from "../../src/workflow/ba-steps.ts";
import { captureOutput } from "../helpers/capture.ts";
import { copyFixtureFeature, writeRepoFiles } from "../helpers/temp-repo.ts";

// Host Switch, state half (Phase 3, P3-08, HOST-03; SC1 "same", SC2 state, SC4). All the state
// a switch carries is in `.continuum/`: the CLI reads no host folder, writes nothing outside
// `.continuum/` and `<gitdir>/continuum/`, and a Workflow continued under the other host ends
// exactly where a single-host run ends. Both hosts install the same skill instructions.

const made: string[] = [];
afterEach(async () => {
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const TIMEOUT_MS = 60_000;
const NOW = new Date("2026-12-01T03:04:05Z");
const FEATURE = "directory-search";
const FIXTURE = fileURLToPath(
  new URL("../fixtures/features/directory-search/resolved/", import.meta.url),
);
const DRAFT = ".continuum/.work/decision-draft.yaml";
const DECISION_DRAFT = [
  "what: Gợi ý hiển thị tối đa 10 kết quả",
  "raisedBy: BA",
  "decidedBy: Business owner",
  "why: Giữ danh sách gợi ý ngắn gọn",
  "relatesTo: [REQ-001]",
  "provenance: stated",
  "",
].join("\n");
const CONTRACT = `.continuum/features/${FEATURE}/contract.yaml`;
/**
 * One Open Question the BA has not resolved yet, appended to the fixture's fully resolved
 * draft, so a switch carries a real open item (every fixture Open Question is resolved).
 */
const OPEN_QUESTION_ID = "OQ-019";
const OPEN_QUESTION = [
  `  - id: ${OPEN_QUESTION_ID}`,
  "    kind: question",
  "    question: Gợi ý có hiển thị ảnh đại diện của liên hệ không?",
  "    relatesTo:",
  "      - REQ-001",
  "    raisedBy: Reviewer A",
  "",
].join("\n");
/** A BA's own CLAUDE.md, so the Claude Code install adds its pointer line. */
const USER_CLAUDE_MD = "# Notes\n";

type Host = "claude-code" | "kiro";
const HOST_PATHS: Readonly<Record<Host, readonly string[]>> = {
  "claude-code": [".claude", "CLAUDE.md"],
  kiro: [".kiro"],
};
const BOTH_ORDERS: [Host, Host][] = [
  ["claude-code", "kiro"],
  ["kiro", "claude-code"],
];

function git(dir: string, ...args: string[]): void {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", args, { cwd: dir, stdio: "ignore", env });
}

/**
 * A fresh git repo with no remote after `continuum init`; with `claudeMd`, it also holds the
 * BA's own CLAUDE.md.
 */
async function repo(claudeMd = true): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "continuum-switch-"));
  made.push(root);
  git(root, "init", "-q", "-b", "main");
  if (claudeMd) await writeFile(join(root, "CLAUDE.md"), USER_CLAUDE_MD, "utf8");
  expect(await cli(root, ["init"])).toContain(" → 0\n");
  return root;
}

/** Runs one command; returns `args → exit` then stdout and stderr, for exact comparison. */
async function cli(root: string, args: readonly string[]): Promise<string> {
  const io = captureOutput(root);
  const context: CliContext = {
    ...io.context,
    now: () => NOW,
    randomHex4: () => "5a17",
    readStdin: () => Promise.resolve(""),
  };
  const exitCode = await run(args, context);
  return `${args.join(" ")} → ${String(exitCode)}\n${io.stdout()}${io.stderr()}`;
}

async function install(root: string, host: Host): Promise<void> {
  expect(await cli(root, ["install", host, "--json"])).toContain(" → 0\n");
}

async function uninstall(root: string, host: Host): Promise<void> {
  await Promise.all(
    HOST_PATHS[host].map((path) => rm(join(root, path), { recursive: true, force: true })),
  );
}

/** Writes the Contract draft from the public fixture and a Decision draft, as the agent would. */
async function writeDrafts(root: string): Promise<void> {
  await copyFixtureFeature(root, FIXTURE, FEATURE);
  await appendFile(join(root, CONTRACT), OPEN_QUESTION, "utf8");
  await writeRepoFiles(root, { [DRAFT]: DECISION_DRAFT });
}

/** The Workflow up to decompose: start, a Contract draft, a Decision, step decompose. */
async function firstHalf(root: string): Promise<string[]> {
  const started = await cli(root, ["start", FEATURE, "--synced", "--json"]);
  await writeDrafts(root);
  return [
    started,
    await cli(root, ["decision", "add", FEATURE, "--input", DRAFT, "--json"]),
    await cli(root, ["step", FEATURE, "decompose", "--json"]),
  ];
}

/** The read-only commands whose output must not depend on the host. */
async function readings(root: string): Promise<string[]> {
  return [
    await cli(root, ["status", FEATURE, "--json"]),
    await cli(root, ["check", FEATURE, "--json"]),
  ];
}

/** The Workflow after decompose: step publish, then read everything back. */
async function secondHalf(root: string): Promise<string[]> {
  return [await cli(root, ["step", FEATURE, "publish", "--json"]), ...(await readings(root))];
}

async function walk(dir: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const path = `${prefix}${entry.name}`;
      return entry.isDirectory() ? walk(join(dir, entry.name), `${path}/`) : [path];
    }),
  );
  return nested.flat().sort();
}

/** Path → sha256 of every file under `dir`, `.git` included. */
async function tree(dir: string): Promise<Record<string, string>> {
  const entries = await Promise.all(
    (await walk(dir)).map(async (path) => {
      const bytes = await readFile(join(dir, ...path.split("/")));
      return [path, createHash("sha256").update(bytes).digest("hex")] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Every path added, removed or changed between two trees. */
function changedPaths(before: Record<string, string>, after: Record<string, string>): string[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...paths].filter((path) => before[path] !== after[path]).sort();
}

const state = (root: string) =>
  readFile(join(root, ".continuum/features", FEATURE, "state/ba.yaml"), "utf8");

interface StatusEnvelope {
  readonly data: {
    readonly features: readonly { readonly open?: { readonly openQuestions: number } }[];
  };
}

/** The Contract draft's Open Questions that no Decision resolves yet, in full. */
async function openQuestions(root: string) {
  const loaded = loadYaml(await readFile(join(root, CONTRACT), "utf8"), Contract, CONTRACT);
  if (!loaded.ok) throw new Error(`${CONTRACT} does not load`);
  return loaded.value.openQuestions.filter((question) => question.resolvedBy == null);
}

/**
 * The resume point: the current Step, the Gate results, the open items (the status counts and
 * the unresolved Open Questions themselves), the next legal Steps, and every byte of
 * `.continuum/`.
 */
async function resumePoint(root: string) {
  const ba = await state(root);
  expect(ba).toContain("gateResults:");
  const step = /^currentStep: (\S+)$/m.exec(ba)?.[1] ?? "";
  const output = await cli(root, ["status", FEATURE, "--json"]);
  expect(output).toContain(" → 0\n");
  const status = JSON.parse(output.slice(output.indexOf("\n") + 1)) as StatusEnvelope;
  const open = status.data.features[0]?.open;
  expect(open).toBeDefined();
  return {
    currentStep: step,
    gateResults: ba.slice(ba.indexOf("gateResults:")),
    open,
    openQuestions: await openQuestions(root),
    next: isBaStep(step) ? BA_TRANSITIONS[step] : [],
    continuum: await tree(join(root, ".continuum")),
  };
}

describe("Host Switch: the CLI reads no host folder", { timeout: TIMEOUT_MS }, () => {
  test.each(BOTH_ORDERS)(
    "deleting the %s install (keeping %s) changes no output against a repo that never had one",
    async (removed) => {
      // Arrange
      const switched = await repo();
      await install(switched, "claude-code");
      await install(switched, "kiro");
      const control = await repo(false);
      const firstSwitched = await firstHalf(switched);
      const firstControl = await firstHalf(control);
      const readBefore = await readings(switched);

      // Act
      await uninstall(switched, removed);
      const readAfter = await readings(switched);
      const rest = await secondHalf(switched);

      // Assert
      expect(firstSwitched).toEqual(firstControl);
      expect(readAfter).toEqual(readBefore);
      expect(readAfter).toEqual(await readings(control));
      expect(rest).toEqual(await secondHalf(control));
      expect(await state(switched)).toBe(await state(control));
    },
  );
});

describe(
  "Host Switch: Workflow commands write only .continuum/ and <gitdir>/continuum/",
  { timeout: TIMEOUT_MS },
  () => {
    test("no Workflow command changes a byte outside them, with both hosts installed", async () => {
      // Arrange
      const root = await repo();
      await install(root, "claude-code");
      await install(root, "kiro");
      const isAllowed = (path: string) =>
        path.startsWith(".continuum/") || path.startsWith(".git/continuum/");
      /** Each command with its exit: `check` fails the Gate (1) on the open OQ only. */
      const commands: [string[], number][] = [
        [["start", FEATURE, "--synced", "--json"], 0],
        [["decision", "add", FEATURE, "--input", DRAFT, "--json"], 0],
        [["step", FEATURE, "decompose", "--json"], 0],
        [["status", FEATURE, "--json"], 0],
        [["check", FEATURE, "--json"], 1],
        [["step", FEATURE, "publish", "--json"], 0],
        [["publish", FEATURE, "--json"], 0],
        [["diff", FEATURE, "v1", "v1", "--json"], 0],
      ];

      // Act
      const outside: string[] = [];
      for (const [index, [args, exit]] of commands.entries()) {
        if (index === 1) await writeDrafts(root);
        const before = await tree(root);
        expect(await cli(root, args)).toContain(`${args.join(" ")} → ${String(exit)}\n`);
        outside.push(...changedPaths(before, await tree(root)).filter((path) => !isAllowed(path)));
      }

      // Assert
      expect(outside).toEqual([]);
      expect(await state(root)).toContain("currentStep: publish");
    });
  },
);

describe("Host Switch: continuing under the other host", { timeout: TIMEOUT_MS }, () => {
  async function singleHost(host: Host) {
    const root = await repo();
    await install(root, host);
    const outputs = [...(await firstHalf(root)), ...(await secondHalf(root))];
    return { root, outputs };
  }

  async function switchedRun(from: Host, to: Host) {
    const root = await repo();
    await install(root, from);
    const first = await firstHalf(root);
    await uninstall(root, from);
    await writeFile(join(root, "CLAUDE.md"), USER_CLAUDE_MD, "utf8");
    await install(root, to);
    return { root, outputs: [...first, ...(await secondHalf(root))] };
  }

  test.each(BOTH_ORDERS)(
    "started under %s, continued under %s: same Step, Gates, open items and next Steps",
    async (from, to) => {
      // Arrange
      const single = await singleHost(from);

      // Act
      const switched = await switchedRun(from, to);

      // Assert
      expect(switched.outputs).toEqual(single.outputs);
      expect(await resumePoint(switched.root)).toEqual(await resumePoint(single.root));
      expect(await state(switched.root)).toBe(await state(single.root));
    },
  );

  test("the resume point is publish, with the readiness Gate recorded", async () => {
    // Arrange
    const switched = await switchedRun("kiro", "claude-code");

    // Act
    const point = await resumePoint(switched.root);

    // Assert
    expect(switched.outputs.map((output) => output.split("\n")[0])).toEqual([
      `start ${FEATURE} --synced --json → 0`,
      `decision add ${FEATURE} --input ${DRAFT} --json → 0`,
      `step ${FEATURE} decompose --json → 0`,
      `step ${FEATURE} publish --json → 0`,
      `status ${FEATURE} --json → 0`,
      `check ${FEATURE} --json → 1`,
    ]);
    expect(switched.outputs.at(-1)).toContain(`"rule": "gate/open-questions"`);
    expect(switched.outputs.at(-1)).toContain(`${OPEN_QUESTION_ID}: unresolved question`);
    expect(point.currentStep).toBe("publish");
    expect(point.open?.openQuestions).toBeGreaterThan(0);
    expect(point.openQuestions.map((question) => question.id)).toEqual([OPEN_QUESTION_ID]);
    expect(Object.keys(point.continuum)).toContain(`features/${FEATURE}/state/ba.yaml`);
    expect(point.gateResults).toContain("readiness");
    expect(point.next).toEqual(["resolve-review", "update"]);
  });

  test("a run under either single host ends in the same state", async () => {
    // Arrange
    const claude = await singleHost("claude-code");

    // Act
    const kiro = await singleHost("kiro");

    // Assert
    expect(kiro.outputs).toEqual(claude.outputs);
    expect(await state(kiro.root)).toBe(await state(claude.root));
  });
});

describe(
  "Host Switch: both hosts install the same skill instructions",
  { timeout: TIMEOUT_MS },
  () => {
    const ARGUMENT_HINT = /^argument-hint: .*\n/m;
    const isHostOwned = (path: string) =>
      path.endsWith("/.continuum-manifest.json") || path.endsWith("/references/host.md");

    async function skills(root: string, dir: string): Promise<Record<string, string>> {
      const base = join(root, dir);
      const paths = (await walk(base)).filter((path) => !isHostOwned(path));
      const entries = await Promise.all(
        paths.map(async (path) => {
          const text = await readFile(join(base, ...path.split("/")), "utf8");
          const body = path.endsWith("/SKILL.md") ? text.replace(ARGUMENT_HINT, "") : text;
          return [path, body] as const;
        }),
      );
      return Object.fromEntries(entries);
    }

    async function bothInstalled(): Promise<string> {
      const root = await repo();
      await install(root, "claude-code");
      await install(root, "kiro");
      return root;
    }

    test("every skill file matches, apart from argument-hint, host.md and the manifests", async () => {
      // Arrange
      const root = await bothInstalled();

      // Act
      const claude = await skills(root, ".claude/skills");
      const kiro = await skills(root, ".kiro/skills");

      // Assert
      expect(Object.keys(kiro)).toContain("continuum-ba/SKILL.md");
      expect(kiro).toEqual(claude);
    });

    test("each host gets its own host.md", async () => {
      // Arrange
      const root = await bothInstalled();
      const hostMd = "skills/continuum-ba/references/host.md";

      // Act
      const claude = await readFile(join(root, ".claude", hostMd), "utf8");
      const kiro = await readFile(join(root, ".kiro", hostMd), "utf8");

      // Assert
      expect(claude).not.toBe(kiro);
      expect(kiro).toContain("# Host: Kiro");
    });
  },
);
