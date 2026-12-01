// The restriction (CLI-01) keeps subprocesses out of src/; this test runs bash only to check the
// shipped shell template's syntax and to run the fetch script against a stub curl.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parse } from "yaml";
import { run } from "../../src/cli/main.ts";
import { outOfScope, parseChangedPaths } from "../../src/handoff/scope.ts";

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
  readonly permissions?: Record<string, string>;
  readonly env?: Record<string, string>;
  readonly steps: readonly Step[];
}
interface Workflow {
  readonly on: Record<
    string,
    { readonly paths?: readonly string[]; readonly inputs?: Record<string, unknown> } | null
  >;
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
const gitDiffLines = shellLines.filter((line) => /\bgit diff\b/.test(line));
/** The body of a shell function `name() { ... }` in a run block, for running it in a test. */
function shellFunction(text: string, name: string): string {
  const start = text.indexOf(`${name}() {`);
  const end = text.indexOf("\n}\n", start);
  if (start < 0 || end < 0) throw new Error(`no function ${name}`);
  return text.slice(start, end + "\n}".length);
}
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
    expect(Object.keys(workflow.on).sort()).toEqual(["pull_request", "push", "workflow_dispatch"]);
    expect(WORKFLOW_TEXT).not.toMatch(/pull_request_target:/);
    expect(workflow.on["pull_request"]?.paths).toEqual([".continuum/**"]);
  });

  test("the PR job is the required check continuum/contract-ready", () => {
    expect(prJob.name).toBe(
      "${{ github.event_name == 'pull_request' && 'continuum/contract-ready' || 'continuum/contract-ready-preview' }}",
    );
    expect(prJob.if).toBe(
      "github.event_name == 'pull_request' || (github.event_name == 'workflow_dispatch' && github.ref == format('refs/heads/{0}', github.event.repository.default_branch))",
    );
    expect(pushJob.if).toBe("github.event_name == 'push'");
  });

  test("only a pull_request run carries the required check name; a manual run is a preview", () => {
    expect(prJob.name).toContain(
      "github.event_name == 'pull_request' && 'continuum/contract-ready'",
    );
    expect(prJob.if).toContain(
      "github.ref == format('refs/heads/{0}', github.event.repository.default_branch)",
    );
    expect(WORKFLOW_TEXT.match(/'continuum\/contract-ready'/g)).toHaveLength(1);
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
        ref: "${{ github.event.pull_request.head.sha || format('refs/pull/{0}/head', inputs.pr) }}",
        "persist-credentials": false,
      });
      expect(prJob.steps[0]?.env?.["EVENT_BASE_SHA"]).toBe(
        "${{ github.event.pull_request.base.sha }}",
      );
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
      expect(prText).toContain('git diff --no-renames --name-only "$BASE_SHA...$HEAD_SHA"');
      const plan = continuumLines.find(
        (line) => line.startsWith("continuum handoff plan") && !line.includes("--json"),
      );
      expect(plan).toContain('--changed-files "$RUNNER_TEMP/changed-files.txt"');
      expect(prText).toContain(plan);
    });
  });

  test("every git diff lists both paths of a rename: --no-renames or --name-status (review H2)", () => {
    expect(gitDiffLines).toHaveLength(2);
    for (const line of gitDiffLines) expect(line).toMatch(/ --no-renames | --name-status /);
  });

  describe("re-checking after the last Sign-off (review M3)", () => {
    test("the header says who enables auto-merge and who re-runs the check", () => {
      const header = WORKFLOW_TEXT.slice(0, WORKFLOW_TEXT.indexOf("\nname: "));
      expect(header).toContain("Who does what after the PR is opened (review M3)");
      expect(header).toContain("gh pr merge <number> --auto --merge");
      expect(header).toMatch(/This workflow never does: its token is read-only/);
      expect(header).toMatch(/re-runs the PR's `continuum\/contract-ready` job/);
      expect(header).toContain("gh workflow run continuum-handoff.yml -f pr=<number>");
    });

    test("a workflow_dispatch run takes a PR number and runs the PR job read-only", () => {
      expect(workflow.on["workflow_dispatch"]?.inputs).toMatchObject({
        pr: { required: true, type: "number" },
      });
      expect(prJob.permissions).toEqual({ contents: "read", "pull-requests": "read" });
      expect(Object.values(workflow.permissions)).toEqual(["read"]);
      expect(WORKFLOW_TEXT).not.toMatch(/: write\b|gh pr merge [^<]|gh run rerun [^<]/);
    });

    test("the manual run reads the same base and head SHAs from the open PR", () => {
      const shas = prJob.steps[0];
      expect(shas?.name).toBe("Read the PR's base and head SHAs");
      expect(shas?.env).toMatchObject({
        EVENT_BASE_SHA: "${{ github.event.pull_request.base.sha }}",
        EVENT_HEAD_SHA: "${{ github.event.pull_request.head.sha }}",
      });
      const text = shas?.run ?? "";
      expect(text).toContain('gh api "repos/$GITHUB_REPOSITORY/pulls/$PR_NUMBER"');
      expect(text).toContain('if [ "$state" != "open" ]; then');
      expect(text).toContain("^[1-9][0-9]{0,9}$");
      expect(text).toContain("^(BASE|HEAD)_SHA=[0-9a-f]{40}$");
      // A preview run never reports a check on the PR head itself.
      expect(text).toContain('grep -qx "HEAD_SHA=$GITHUB_SHA" "$RUNNER_TEMP/shas.env"');
      const verify = prJob.steps.find(
        (step) => step.name === "Check that the checkout is the PR head",
      );
      expect(verify?.run).toContain('test "$(git rev-parse HEAD)" = "$HEAD_SHA"');
      // The trusted reads after it are the same lines as on pull_request: one job, one path.
      expect(runsOf(prJob).join("\n")).toContain('git show "$BASE_SHA:.continuum/config.yaml"');
    });
  });

  test("every action is pinned to a full commit SHA with a version comment (review L1)", () => {
    const uses = [...WORKFLOW_TEXT.matchAll(/^\s*(?:- )?uses: (.+)$/gm)].map((m) => m[1] ?? "");
    expect(uses.length).toBeGreaterThan(0);
    for (const line of uses)
      expect(line).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
  });

  test("the Jira transition is chosen by name from GET transitions, never by a fixed ID", () => {
    const pushText = runsOf(pushJob).join("\n");
    expect(pushText).toContain('"$JIRA_BASE_URL/rest/api/2/issue/$key/transitions"');
    expect(pushText).toContain("select(.name == $name) | .id");
    expect(pushText).toContain('id=$(jira "$transitions" | transition_id "$name" "$key")');
    expect(pushText).not.toMatch(/\{\s*"?id"?:\s*"?\d/);
  });

  test("names only placeholder hosts", () => {
    const text = `${WORKFLOW_TEXT}\n${SCRIPT_TEXT}`;
    for (const [, host] of text.matchAll(/https:\/\/([A-Za-z0-9.-]+)/g)) {
      expect(host).toMatch(/\.example\.invalid$/);
    }
  });
});

describe.skipIf(process.platform === "win32")("the template's shell, run", () => {
  let work = "";
  afterEach(() => {
    if (work !== "") rmSync(work, { recursive: true, force: true });
    work = "";
  });
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
      cwd,
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    });

  test("a file moved into .continuum/ from outside fails the scope check (review H2 probe)", () => {
    work = mkdtempSync(join(tmpdir(), "continuum-h2-"));
    git(work, "init", "-q", "-b", "main");
    git(work, "config", "user.email", "probe@example.invalid");
    git(work, "config", "user.name", "probe");
    mkdirSync(join(work, "src"));
    mkdirSync(join(work, ".continuum/features/a"), { recursive: true });
    writeFileSync(join(work, "src/auth.ts"), "export const a = 1;\nexport const b = 2;\n");
    writeFileSync(join(work, ".continuum/features/a/contract.yaml"), "x\n");
    git(work, "add", "-A");
    git(work, "commit", "-q", "-m", "base");
    const base = git(work, "rev-parse", "HEAD").trim();
    git(work, "mv", "src/auth.ts", ".continuum/features/a/junk.ts");
    git(work, "commit", "-q", "-m", "pr");
    const head = git(work, "rev-parse", "HEAD").trim();
    const range = `${base}...${head}`;
    // What git's default rename detection would show, and what the template takes.
    const renamed = git(work, "diff", "--name-only", range);
    expect(outOfScope(parseChangedPaths(renamed))).toEqual([]);
    for (const line of gitDiffLines) {
      const flags = line.split(/\s+/).filter((t) => t.startsWith("--"));
      const listed = git(work, "-c", "diff.renames=copies", "diff", ...flags, range);
      expect(outOfScope(parseChangedPaths(listed)), line).toEqual(["src/auth.ts"]);
    }
  });

  function bashWith(fn: string, script: string, cwd: string, input = "") {
    try {
      const out = execFileSync("bash", ["-c", `set -euo pipefail\n${fn}\n${script}`], {
        cwd,
        input,
        encoding: "utf8",
        stdio: "pipe",
      });
      return { code: 0, out, err: "" };
    } catch (error) {
      const e = error as { status: number; stdout: string; stderr: string };
      return { code: e.status, out: e.stdout, err: e.stderr };
    }
  }

  test.each([prJob, pushJob].map((job, i) => [i === 0 ? "PR" : "push", job] as const))(
    "the %s job refuses a symlinked or missing review.yaml before yq (review L2)",
    (_name, job) => {
      const fn = shellFunction(runsOf(job).join("\n"), "page_id_of");
      work = mkdtempSync(join(tmpdir(), "continuum-l2-"));
      const bin = join(work, "bin");
      mkdirSync(bin);
      // A stub yq that prints the page ID it was asked for, so a call is visible.
      writeFileSync(join(bin, "yq"), '#!/usr/bin/env bash\necho "yq-called $*"\n');
      chmodSync(join(bin, "yq"), 0o755);
      const state = (f: string) => join(work, ".continuum/features", f, "state");
      for (const f of ["plain", "linked", "dir"]) mkdirSync(state(f), { recursive: true });
      writeFileSync(join(state("plain"), "review.yaml"), "pageId: '700100'\n");
      writeFileSync(join(work, "secret.txt"), "pageId: 'not-for-you'\n");
      symlinkSync(join(work, "secret.txt"), join(state("linked"), "review.yaml"));
      mkdirSync(join(state("dir"), "review.yaml"));
      const env = `export PATH="${bin}:$PATH"`;
      const ok = bashWith(fn, `${env}\npage_id_of plain`, work);
      expect(ok.code).toBe(0);
      expect(ok.out).toContain("yq-called -r .pageId .continuum/features/plain/state/review.yaml");
      for (const f of ["linked", "dir", "absent"]) {
        const refused = bashWith(fn, `${env}\npage_id_of ${f}`, work);
        expect(refused.code, f).not.toBe(0);
        expect(refused.out, f).not.toContain("yq-called");
        expect(refused.err, f).toContain("not a regular file");
      }
    },
  );

  test("transition_id gives one ID, and refuses none or two matches (review L3)", () => {
    const fn = shellFunction(runsOf(pushJob).join("\n"), "transition_id");
    const fixture = readFileSync(
      join(import.meta.dirname, "../fixtures/atlassian/dc/jira-transitions.json"),
      "utf8",
    );
    const one = bashWith(fn, 'transition_id "Ready for Dev" PAY-101', process.cwd(), fixture);
    expect(one).toMatchObject({ code: 0, out: "21\n" });
    const twice = JSON.stringify({
      transitions: [
        { id: "21", name: "Ready for Dev" },
        { id: "31", name: "Ready for Dev" },
      ],
    });
    const two = bashWith(fn, 'transition_id "Ready for Dev" PAY-101', process.cwd(), twice);
    expect(two.code).not.toBe(0);
    expect(two.out).toBe("");
    expect(two.err).toContain('PAY-101: 2 transitions named "Ready for Dev"');
    const none = bashWith(fn, 'transition_id "Done" PAY-101', process.cwd(), fixture);
    expect(none.code).not.toBe(0);
    expect(none.err).toContain('PAY-101: 0 transitions named "Done"');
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

  /** A `curl` that serves page 1 with a next link (`NEXT_LINK`) and then page 2, for lists. */
  const PAGING_CURL = `#!/usr/bin/env bash
out=""
url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --header|--proto) shift 2;;
    --output) out="$2"; shift 2;;
    -*) shift;;
    *) url="$1"; shift;;
  esac
done
printf 'URL %s\\n' "$url" >> "$STUB_LOG"
case "$url" in
  *start=200*) printf '{"results":[{"id":"3"}],"limit":200,"size":1,"_links":{"base":"b"}}' > "$out";;
  *child/comment*|*/version?*) printf '{"results":[{"id":"1"},{"id":"2"}],"limit":200,"size":2,"_links":{"base":"b","next":"%s"}}' "$NEXT_LINK" > "$out";;
  *) printf '{"id":"700100"}' > "$out";;
esac
`;

  function runPaging(next: string) {
    work = mkdtempSync(join(tmpdir(), "continuum-paging-"));
    const bin = join(work, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "curl"), PAGING_CURL);
    chmodSync(join(bin, "curl"), 0o755);
    const log = join(work, "log.txt");
    writeFileSync(log, "");
    const env: NodeJS.ProcessEnv = {
      PATH: `${bin}:${process.env["PATH"] ?? ""}`,
      STUB_LOG: log,
      NEXT_LINK: next,
      CONFLUENCE_TOKEN: TOKEN,
    };
    try {
      execFileSync("bash", [join(DIR, "fetch-comments.sh"), BASE, "700100", "ev"], {
        cwd: work,
        env,
        stdio: "pipe",
      });
      return { code: 0, log: readFileSync(log, "utf8") };
    } catch (error) {
      return { code: (error as { status: number }).status, log: readFileSync(log, "utf8") };
    }
  }

  test("follows _links.next and writes one response with every result and no next link (review L4)", () => {
    const result = runPaging("/rest/api/content/700100/child/comment?start=200&limit=200");
    expect(result.code).toBe(0);
    expect(result.log).toContain(
      `URL ${BASE}/rest/api/content/700100/child/comment?start=200&limit=200`,
    );
    for (const name of ["comments.json", "versions.json"]) {
      const merged = JSON.parse(readFileSync(join(work, "ev", name), "utf8")) as {
        results: { id: string }[];
        size: number;
        _links: Record<string, string>;
      };
      expect(merged.results.map((r) => r.id)).toEqual(["1", "2", "3"]);
      expect(merged.size).toBe(3);
      expect(merged._links).toEqual({ base: "b" });
    }
  });

  test.each([
    ["another page", "/rest/api/content/999/child/comment?start=200"],
    ["another host", "https://elsewhere.example.invalid/rest/api/content/700100/x"],
    ["a path climbing out", "/rest/api/content/700100/../../admin"],
  ])("refuses a next link to %s (review L4)", (_name, next) => {
    const result = runPaging(next);
    expect(result.code).not.toBe(0);
    expect(result.log).not.toContain("admin");
    expect(result.log).not.toContain("999");
    expect(result.log).not.toContain("elsewhere");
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
