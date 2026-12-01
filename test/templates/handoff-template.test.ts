// The restriction (CLI-01) keeps subprocesses out of src/; this test runs bash only to check the
// shipped shell template's syntax and to run the fetch script against a stub curl.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { run } from "../../src/cli/main.ts";

// P4-16: the CI handoff template is not active in this repo (CI is off by the founder's choice),
// so it is shown by static checks, plus runs of the fetch script against a stub `curl`.

const DIR = join(import.meta.dirname, "../../templates/ci/github");
const WORKFLOW_TEXT = readFileSync(join(DIR, "continuum-handoff.yml"), "utf8");
const SCRIPT_TEXT = readFileSync(join(DIR, "fetch-comments.sh"), "utf8");

interface Step {
  readonly name?: string;
  readonly uses?: string;
  readonly shell?: string;
  readonly run?: string;
  readonly with?: Record<string, unknown>;
  readonly env?: Record<string, string>;
}
interface Job {
  readonly name?: string;
  readonly if?: string;
  readonly env?: Record<string, string>;
  readonly steps: readonly Step[];
}
interface Workflow {
  readonly on: Record<string, { readonly paths?: readonly string[] }>;
  readonly permissions: Record<string, string>;
  readonly jobs: Record<string, Job>;
}

const workflow = parse(WORKFLOW_TEXT) as Workflow;
const jobs = Object.values(workflow.jobs);
const prJob = workflow.jobs["contract-ready"] as Job;
const pushJob = workflow.jobs["jira-transition"] as Job;
const runsOf = (job: Job): string[] => job.steps.flatMap((step) => step.run ?? []);
const allRuns = jobs.flatMap(runsOf);
/** Every shell line of the run blocks and the fetch script, with `\` continuations joined. */
const shellLines = [...allRuns, SCRIPT_TEXT].flatMap((text) =>
  text
    .replace(/\\\n\s*/g, " ")
    .split("\n")
    .map((line) => line.trim()),
);
const continuumLines = shellLines
  .map((line) => line.replace(/^if ! /, ""))
  .filter((line) => line.startsWith("continuum "));
const curlLines = shellLines.filter((line) => line.startsWith("curl "));
const BEARER_HEADER =
  /--header @<\(printf 'Authorization: Bearer %s\\n' "\$(CONFLUENCE|JIRA)_TOKEN"\)/;

/** The help text of a real command path, or null when it is not a command. */
async function helpOf(path: readonly string[]): Promise<string | null> {
  let out = "";
  const code = await run([...path, "--help"], {
    cwd: process.cwd(),
    writeOut: (text) => (out += text),
    writeErr: () => undefined,
  });
  return code === 0 && out.startsWith(`Usage: ${["continuum", ...path].join(" ")}`) ? out : null;
}

describe("continuum-handoff.yml", () => {
  test("parses as YAML with two jobs and a read-only GITHUB_TOKEN", () => {
    expect(Object.keys(workflow.jobs)).toEqual(["contract-ready", "jira-transition"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
  });

  test("runs on pull_request, never pull_request_target, for .continuum/ changes", () => {
    expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "push"]);
    expect(WORKFLOW_TEXT).not.toMatch(/pull_request_target:/);
    expect(workflow.on["pull_request"]?.paths).toEqual([".continuum/**"]);
  });

  test("the PR job is the required check continuum/contract-ready", () => {
    expect(prJob.name).toBe("continuum/contract-ready");
    expect(prJob.if).toBe("github.event_name == 'pull_request'");
    expect(pushJob.if).toBe("github.event_name == 'push'");
  });

  test("every run block is bash and starts with set -euo pipefail", () => {
    const steps = jobs.flatMap((job) => job.steps.filter((step) => step.run !== undefined));
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step.shell).toBe("bash");
      expect(step.run?.startsWith("set -euo pipefail\n")).toBe(true);
    }
  });

  test("secrets come only from secrets.*, only into a step env of the same name", () => {
    const refs = [...WORKFLOW_TEXT.matchAll(/\$\{\{\s*secrets\.([A-Za-z_]+)\s*\}\}/g)];
    expect(refs.map((match) => match[1]).sort()).toEqual([
      "CONFLUENCE_TOKEN",
      "CONFLUENCE_TOKEN",
      "JIRA_TOKEN",
    ]);
    const code = WORKFLOW_TEXT.split("\n").filter((line) => !line.trimStart().startsWith("#"));
    expect(code.join("\n").match(/secrets\./g)).toHaveLength(refs.length);
    for (const job of jobs) {
      expect(JSON.stringify(job.env ?? {})).not.toContain("secrets.");
      for (const step of job.steps) {
        expect(step.run ?? "").not.toContain("secrets.");
        for (const [name, value] of Object.entries(step.env ?? {})) {
          if (value.includes("secrets.")) expect(value).toBe(`\${{ secrets.${name} }}`);
        }
      }
    }
  });

  test("a token is never echoed: its only printf writes the Bearer header into a pipe", () => {
    const touching = shellLines.filter((line) => /\$\{?[A-Z_]*TOKEN\b/.test(line));
    for (const line of touching) {
      const isHeader = BEARER_HEADER.test(line);
      const isRequiredCheck = /^: "\$\{CONFLUENCE_TOKEN:\?[^$]*\}"$/.test(line);
      expect(isHeader || isRequiredCheck, line).toBe(true);
    }
    expect(`${WORKFLOW_TEXT}\n${SCRIPT_TEXT}`).not.toMatch(/set -x|set -o xtrace|bash -x/);
  });

  test("every curl uses --fail and https only; an API call sends a Bearer header from an env var", () => {
    expect(curlLines.length).toBeGreaterThanOrEqual(4);
    for (const line of curlLines) {
      expect(line).toMatch(/ --fail /);
      expect(line).toContain("--proto '=https'");
      expect(line).not.toMatch(/ -u | --user |token=/i);
    }
    const apiCalls = curlLines.filter((line) => line.includes("Authorization"));
    expect(apiCalls).toHaveLength(2);
    for (const line of apiCalls) expect(line).toMatch(BEARER_HEADER);
  });

  test("every continuum command and option in it exists in --help", async () => {
    expect(continuumLines.length).toBe(3);
    for (const line of continuumLines) {
      const tokens = line.split(/\s+/).slice(1);
      const path: string[] = [];
      for (const token of tokens) {
        if (!/^[a-z][a-z-]*$/.test(token) || (await helpOf([...path, token])) === null) break;
        path.push(token);
      }
      expect(path.length, line).toBeGreaterThan(0);
      const help = (await helpOf(path)) ?? "";
      for (const option of tokens.filter((token) => token.startsWith("--"))) {
        const listed = new RegExp(`(^|[\\s,])${option}(?![\\w-])`, "m");
        expect(help, `${line}: ${option}`).toMatch(listed);
      }
    }
  });

  describe("the base branch is the trust source (review M1)", () => {
    test("the PR job checks out the PR head only as data, without credentials", () => {
      const checkout = prJob.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkout?.with).toMatchObject({
        ref: "${{ github.event.pull_request.head.sha }}",
        "persist-credentials": false,
      });
      expect(prJob.env?.["BASE_SHA"]).toBe("${{ github.event.pull_request.base.sha }}");
    });

    test("config.yaml and the fetch script come from the base SHA, never the PR head", () => {
      const prText = runsOf(prJob).join("\n");
      expect(prText).toContain(
        'git show "$BASE_SHA:.continuum/config.yaml" > "$RUNNER_TEMP/trusted/config.yaml"',
      );
      expect(prText).toContain('git show "$BASE_SHA:.github/continuum/fetch-comments.sh"');
      expect(prText).toContain('bash "$RUNNER_TEMP/trusted/fetch-comments.sh"');
      expect(WORKFLOW_TEXT).not.toMatch(/bash "?\.github\/continuum/);
      const pushText = runsOf(pushJob).join("\n");
      expect(pushText).toContain('git show "$BEFORE_SHA:.continuum/config.yaml"');
      expect(pushJob.env?.["BEFORE_SHA"]).toBe("${{ github.event.before }}");
    });

    test("every ready and handoff plan line passes --trusted-config and --evidence", () => {
      for (const line of continuumLines) {
        expect(line).toMatch(/^continuum (ready|handoff plan) /);
        expect(line).toContain('--trusted-config "$RUNNER_TEMP/trusted/config.yaml"');
        expect(line).toContain('--evidence "$evidence"');
      }
      expect(WORKFLOW_TEXT).not.toMatch(/--trusted-config "?\.continuum/);
    });

    test("the PR job requires the only-.continuum/ scope through handoff plan", () => {
      const prText = runsOf(prJob).join("\n");
      expect(prText).toContain('git diff --name-only "$BASE_SHA...$HEAD_SHA"');
      const plan = continuumLines.find(
        (line) => line.startsWith("continuum handoff plan") && !line.includes("--json"),
      );
      expect(plan).toContain('--changed-files "$RUNNER_TEMP/changed-files.txt"');
      expect(prText).toContain(plan);
    });
  });

  test("the Jira transition is chosen by name from GET transitions, never by a fixed ID", () => {
    const pushText = runsOf(pushJob).join("\n");
    expect(pushText).toContain('"$JIRA_BASE_URL/rest/api/2/issue/$key/transitions"');
    expect(pushText).toContain("select(.name == $name) | .id");
    expect(pushText).not.toMatch(/\{\s*"?id"?:\s*"?\d/);
  });

  test("names only placeholder hosts", () => {
    const text = `${WORKFLOW_TEXT}\n${SCRIPT_TEXT}`;
    for (const [, host] of text.matchAll(/https:\/\/([A-Za-z0-9.-]+)/g)) {
      expect(host).toMatch(/\.example\.invalid$/);
    }
  });
});

describe.skipIf(process.platform === "win32")("fetch-comments.sh", () => {
  const TOKEN = "stub-token-0123456789";
  const BASE = "https://confluence.example.invalid";
  let work = "";
  afterEach(() => {
    if (work !== "") rmSync(work, { recursive: true, force: true });
    work = "";
  });

  test("starts with set -euo pipefail, and it and every run block pass bash -n", () => {
    expect(SCRIPT_TEXT.split("\n").find((line) => line.startsWith("set "))).toBe(
      "set -euo pipefail",
    );
    execFileSync("bash", ["-n", join(DIR, "fetch-comments.sh")]);
    for (const block of allRuns) execFileSync("bash", ["-n"], { input: block });
  });

  /** A `curl` that logs its argv, the header file it was given and its URL, and writes `{}`. */
  const STUB_CURL = `#!/usr/bin/env bash
printf 'ARGV %s\\n' "$*" >> "$STUB_LOG"
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --header) case "$2" in @*) printf 'HEADER %s\\n' "$(cat "\${2#@}")" >> "$STUB_LOG";; esac; shift 2;;
    --output) out="$2"; shift 2;;
    --proto) shift 2;;
    -*) shift;;
    *) url="$1"; shift;;
  esac
done
printf 'URL %s\\n' "$url" >> "$STUB_LOG"
printf '{}' > "$out"
`;

  function runScript(args: readonly string[], token: string | undefined) {
    work = mkdtempSync(join(tmpdir(), "continuum-fetch-"));
    const bin = join(work, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "curl"), STUB_CURL);
    chmodSync(join(bin, "curl"), 0o755);
    const log = join(work, "log.txt");
    writeFileSync(log, "");
    const env: NodeJS.ProcessEnv = { PATH: `${bin}:${process.env["PATH"] ?? ""}`, STUB_LOG: log };
    if (token !== undefined) env["CONFLUENCE_TOKEN"] = token;
    try {
      execFileSync("bash", [join(DIR, "fetch-comments.sh"), ...args], {
        cwd: work,
        env,
        stdio: "pipe",
      });
      return { code: 0, log: readFileSync(log, "utf8") };
    } catch (error) {
      return { code: (error as { status: number }).status, log: readFileSync(log, "utf8") };
    }
  }

  test("saves page, comments and versions with a Bearer header, the token never in argv", () => {
    const result = runScript([`${BASE}/`, "700100", "evidence"], TOKEN);
    expect(result.code).toBe(0);
    const lines = result.log.split("\n");
    const content = `${BASE}/rest/api/content/700100`;
    expect(lines.filter((line) => line.startsWith("URL "))).toEqual([
      `URL ${content}?expand=history,version`,
      `URL ${content}/child/comment?expand=body.storage,version,history,container,extensions.inlineProperties,extensions.resolution&depth=all&limit=200`,
      `URL ${content}/version?limit=200`,
    ]);
    expect(lines.filter((line) => line.startsWith("HEADER "))).toEqual(
      Array<string>(3).fill(`HEADER Authorization: Bearer ${TOKEN}`),
    );
    const argvLines = lines.filter((line) => line.startsWith("ARGV "));
    expect(argvLines).toHaveLength(3);
    for (const argv of argvLines) {
      expect(argv).not.toContain(TOKEN);
      expect(argv).toContain("--fail");
    }
    for (const name of ["page.json", "comments.json", "versions.json"]) {
      expect(readFileSync(join(work, "evidence", name), "utf8")).toBe("{}");
    }
  });

  test.each([
    ["no token", [BASE, "700100", "e"], undefined],
    ["a non-https URL", ["http://confluence.example.invalid", "700100", "e"], TOKEN],
    ["a URL with a query", [`${BASE}/?x=1`, "700100", "e"], TOKEN],
    ["a page ID that is not a content ID", [BASE, "70/../1", "e"], TOKEN],
    ["a missing argument", [BASE, "700100"], TOKEN],
  ] as const)("refuses %s before any fetch", (_name, args, token) => {
    const result = runScript(args, token);
    expect(result.code).not.toBe(0);
    expect(result.log).toBe("");
  });
});
