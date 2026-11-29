// The restriction (CLI-01) keeps subprocesses out of the CLI; this test is the one place that
// has to run the CLI as a child process, as a Host Agent would.
// eslint-disable-next-line no-restricted-imports
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { minimalContractYaml } from "../helpers/temp-repo.ts";

// SC4 / CTRT-09: Workflow state lives only in repo files. Wiping everything a host could keep
// (HOME, XDG dirs, TMPDIR) changes no output, and the CLI writes nothing outside the repo.

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const TSX = join(ROOT, "node_modules", ".bin", "tsx");
const BIN = join(ROOT, "src", "cli", "bin.ts");
/** A native binary to test instead of tsx + src/cli/bin.ts (CI sets it for the built binary). */
const NATIVE_BIN = process.env.CONTINUUM_BIN;
const [CLI_COMMAND, CLI_PREFIX]: readonly [string, readonly string[]] =
  NATIVE_BIN === undefined || NATIVE_BIN === "" ? [TSX, [BIN]] : [NATIVE_BIN, []];
const IS_TSX = CLI_COMMAND === TSX;
const CLI_TIMEOUT_MS = 30_000;
const SCENARIO_TIMEOUT_MS = 120_000;
const FEATURE = "demo";
const FEATURE_DIR = `.continuum/features/${FEATURE}`;
const HOST_DIRS = ["home", "config", "data", "cache", "tmp"] as const;

const READY_CONTRACT = `${minimalContractYaml(FEATURE).replace("requirements: []\n", "")}requirements:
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
`;
const DECISION = `schemaVersion: 1
id: DEC-20261129-aaaa
feature: ${FEATURE}
what: Sessions last 30 minutes
raisedBy: Tester
decidedBy: BA
why: Matches the security policy
relatesTo: [REQ-001]
createdAt: 2026-11-29T10:00:00Z
provenance: stated
`;

interface CliRun {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

const created: string[] = [];
afterEach(async () => {
  await Promise.all(created.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

type HostDirs = Readonly<Record<(typeof HOST_DIRS)[number], string>>;

/** Fresh empty directories standing in for everything a Host Agent could keep on the machine. */
async function makeHost(base: string): Promise<HostDirs> {
  const entries = await Promise.all(
    HOST_DIRS.map(async (name) => {
      const dir = join(base, name);
      await mkdir(dir, { recursive: true });
      return [name, dir] as const;
    }),
  );
  return Object.fromEntries(entries) as HostDirs;
}

const hostEnv = (host: HostDirs): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  HOME: host.home,
  XDG_CONFIG_HOME: host.config,
  XDG_DATA_HOME: host.data,
  XDG_CACHE_HOME: host.cache,
  TMPDIR: host.tmp,
});

function cli(repo: string, host: HostDirs, args: readonly string[]): Promise<CliRun> {
  return new Promise((resolve, reject) => {
    execFile(
      CLI_COMMAND,
      [...CLI_PREFIX, ...args],
      { cwd: repo, env: hostEnv(host), timeout: CLI_TIMEOUT_MS },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve({ code: 0, stdout, stderr });
        } else if (typeof error.code === "number") {
          resolve({ code: error.code, stdout, stderr });
        } else {
          reject(new Error(`could not run the CLI: ${error.message}`, { cause: error }));
        }
      },
    );
  });
}

async function expectExit(run: Promise<CliRun>, code: number): Promise<CliRun> {
  const result = await run;
  expect(result.code, result.stdout + result.stderr).toBe(code);
  return result;
}

async function write(repo: string, file: string, text: string): Promise<void> {
  const path = join(repo, ...file.split("/"));
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, "utf8");
}

/** init, a ready Contract, publish, a Decision, an edit, publish again. */
async function build(repo: string, host: HostDirs): Promise<void> {
  await expectExit(cli(repo, host, ["init", "--feature", FEATURE]), 0);
  await write(repo, `${FEATURE_DIR}/contract.yaml`, READY_CONTRACT);
  await expectExit(cli(repo, host, ["publish", FEATURE]), 0);
  await write(repo, `${FEATURE_DIR}/decisions/DEC-20261129-aaaa.yaml`, DECISION);
  await write(
    repo,
    `${FEATURE_DIR}/contract.yaml`,
    READY_CONTRACT.replace("30 minutes without", "20 minutes without"),
  );
  await expectExit(cli(repo, host, ["publish", FEATURE]), 0);
}

/** `check --json` and `status --json`. */
async function capture(repo: string, host: HostDirs): Promise<readonly CliRun[]> {
  return [
    await cli(repo, host, ["check", "--json"]),
    await cli(repo, host, ["status", FEATURE, "--json"]),
  ];
}

/** The `tsx` runner (a dev tool, not the CLI) keeps its IPC sockets in `$TMPDIR/tsx-<uid>/`. */
const TSX_RUNNER_DIR = /^tsx-\d+(\/|$)/;

/** Everything under the fake host dir; through tsx only, its own folder in TMPDIR is ignored. */
async function listAll(host: HostDirs, name: (typeof HOST_DIRS)[number]): Promise<string[]> {
  const entries = await readdir(host[name], { recursive: true });
  const isRunnerFile = IS_TSX && name === "tmp";
  return entries.filter((entry) => !(isRunnerFile && TSX_RUNNER_DIR.test(entry)));
}

async function expectHostEmpty(host: HostDirs): Promise<void> {
  for (const name of HOST_DIRS) expect(await listAll(host, name), name).toEqual([]);
}

describe("SC4: Workflow state survives wiping every host-side directory", () => {
  test(
    "the same commands give identical output after HOME, XDG_* and TMPDIR are deleted and recreated",
    async () => {
      // Arrange: a repo and a fake host, then publish twice with a Decision between
      const base = await tempDir("continuum-c4-host-");
      const repo = await tempDir("continuum-c4-repo-");
      const host = await makeHost(base);
      await build(repo, host);
      const before = await capture(repo, host);
      await expectHostEmpty(host);

      // Act: wipe the host, and replay the whole scenario in a fresh repo with a fresh host
      await rm(base, { recursive: true, force: true });
      const wiped = await makeHost(base);
      const afterWipe = await capture(repo, wiped);
      const freshRepo = await tempDir("continuum-c4-repo-");
      await build(freshRepo, wiped);
      const replayed = await capture(freshRepo, wiped);

      // Assert: same output on the surviving repo and in the replay; nothing leaked to the host
      expect(before).toHaveLength(2);
      expect(before.map((run) => run.code)).not.toContain(4);
      expect(afterWipe).toEqual(before);
      expect(replayed).toEqual(before);
      await expectHostEmpty(wiped);
    },
    SCENARIO_TIMEOUT_MS,
  );
});
