import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

// `continuum handoff plan` and `continuum jira record` (P4-14, HND-01, HND-02, SC5).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-03-01T08:00:00Z");
const FEATURE = ".continuum/features/checkout";
const REVIEW_STATE = `${FEATURE}/state/review.yaml`;
const FIXTURES = new URL("../fixtures/atlassian/dc/", import.meta.url);
const FIXTURE_LINE = "continuum sign-off checkout v3 sha256:0123456789abcdef";
const CONFIG = `${CONFIG_YAML}review: { edition: dc, spaceKey: CNTM }
requiredReviewers:
  - { id: business-owner, name: Reviewer One, confluenceUser: reviewer.one }
  - { id: tester, name: Reviewer Two, role: Tester, confluenceUser: reviewer.two }
jira: { readyTransition: Ready for Dev }
`;
const CONTRACT = `schemaVersion: 1
feature:
  id: checkout
  title: Checkout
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
const ESCALATION = `schemaVersion: 1
id: ESC-20261129-a1b2
feature: checkout
raisedBy: DEV
ownerRole: BA
question: Should a used link stay valid?
origin: { step: implement }
contractVersion: v1
status: open
createdAt: 2026-11-29T09:40:00Z
`;
const DEFECT = `schemaVersion: 1
id: DEF-20261129-c3d4
feature: checkout
contractVersion: v1
acId: REQ-001.AC-01
testCaseId: TC-003
classification: requirement-gap
summary: An expired session is accepted.
observed: A session of 31 minutes was accepted.
expected: It is rejected.
status: open
createdAt: 2026-11-29T14:05:00Z
`;

type Json = Record<string, unknown>;
const fixture = async (name: string): Promise<Json> =>
  JSON.parse(await readFile(new URL(`${name}.json`, FIXTURES), "utf8")) as Json;

async function cli(root: string, args: readonly string[], stdin?: string) {
  const io = captureOutput(root);
  const context: CliContext = {
    ...io.context,
    now: () => NOW,
    ...(stdin === undefined ? {} : { readStdin: () => Promise.resolve(stdin) }),
  };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

async function hashOf(root: string): Promise<string> {
  const text = await readFile(join(root, FEATURE, "versions", "v1.yaml"), "utf8");
  return /^contentHash: (\S+)$/m.exec(text)?.[1] ?? "";
}

/** A published, recorded repo with evidence on disk; `signed` false leaves out the comments. */
async function readyRepo(options: { signed?: boolean; extra?: Record<string, string> } = {}) {
  const root = await repos.create({
    ".continuum/config.yaml": CONFIG,
    [`${FEATURE}/contract.yaml`]: CONTRACT,
    ...options.extra,
  });
  const published = await cli(root, ["publish", "checkout"]);
  if (published.exitCode !== 0) throw new Error(published.stdout);
  const hash = await hashOf(root);
  await writeFile(
    join(root, REVIEW_STATE),
    `schemaVersion: 1\nfeature: checkout\npageId: "700100"\npublishedBy: ba.person\npublications:\n  - { contractVersion: v1, contentHash: "${hash}", pageVersion: 7, recordedAt: "2026-03-10T09:01:00Z" }\n`,
  );
  const line = `continuum sign-off checkout v1 ${hash.slice(0, 23)}`;
  const name = options.signed === false ? "comments-signoff-wrong-hash" : "comments-signed-off";
  const comments = JSON.stringify(await fixture(name)).replaceAll(FIXTURE_LINE, line);
  const versions = await fixture("page-versions");
  versions["results"] = (versions["results"] as Json[]).map((v) => ({
    ...v,
    by: { type: "known", username: "ba.person" },
  }));
  await mkdir(join(root, "evidence"), { recursive: true });
  await writeFile(join(root, "evidence/page.json"), JSON.stringify(await fixture("page-version")));
  await writeFile(join(root, "evidence/comments.json"), comments);
  await writeFile(join(root, "evidence/versions.json"), JSON.stringify(versions));
  await writeFile(join(root, "base-config.yaml"), CONFIG);
  return root;
}

const PLAN = [
  "handoff",
  "plan",
  "checkout",
  "--evidence",
  "evidence",
  "--trusted-config",
  "base-config.yaml",
];

interface Envelope {
  ok: boolean;
  data: { steps: { id: string; op: string; args?: Json; argv?: string[] }[] } | null;
  errors: { rule: string; message: string }[];
}

describe("continuum handoff plan", () => {
  test("a Ready version gets git.merge-auto and a jira.transition by name from config", async () => {
    // Arrange
    const root = await readyRepo();
    await cli(root, ["jira", "record", "checkout", "--issue", "PAY-101"]);

    // Act
    const text = await cli(root, [...PLAN, "--pr", "42"]);
    const json = JSON.parse(
      (await cli(root, [...PLAN, "--pr", "42", "--json"])).stdout,
    ) as Envelope;

    // Assert
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain("merge: git.merge-auto gh pr merge 42 --auto --merge");
    expect(json.ok).toBe(true);
    expect(json.data?.steps.map((s) => s.op)).toEqual(["git.merge-auto", "jira.transition"]);
    expect(json.data?.steps[1]?.args).toEqual({ issueKey: "PAY-101", transition: "Ready for Dev" });
  });

  test("open Escalation and Defect files give jira.issue.upsert ops assigned by ownerRole", async () => {
    // Arrange
    const root = await readyRepo({
      extra: {
        [`${FEATURE}/escalations/ESC-20261129-a1b2.yaml`]: ESCALATION,
        [`${FEATURE}/defects/DEF-20261129-c3d4.yaml`]: DEFECT,
      },
    });

    // Act
    const json = JSON.parse((await cli(root, [...PLAN, "--json"])).stdout) as Envelope;

    // Assert
    const upserts = json.data?.steps.filter((s) => s.op === "jira.issue.upsert") ?? [];
    expect(upserts.map((s) => [s.args?.["recordId"], s.args?.["ownerRole"]])).toEqual([
      ["ESC-20261129-a1b2", "BA"],
      ["DEF-20261129-c3d4", "BA"],
    ]);
  });

  test("not Ready gives handoff/not-ready, exit 1 and no plan", async () => {
    // Arrange
    const root = await readyRepo({ signed: false });

    // Act
    const text = await cli(root, PLAN);
    const json = JSON.parse((await cli(root, [...PLAN, "--json"])).stdout) as Envelope;

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("handoff/not-ready");
    expect(text.stdout).not.toContain("git.merge-auto");
    expect(json.ok).toBe(false);
    expect(json.errors[0]?.rule).toBe("handoff/not-ready");
  });

  test("a changed file outside .continuum/ gives handoff/out-of-scope and no plan", async () => {
    // Arrange
    const root = await readyRepo();
    await writeFile(join(root, "changed.txt"), ".continuum/config.yaml\nsrc/app.ts\n");

    // Act
    const text = await cli(root, [...PLAN, "--changed-files", "changed.txt"]);

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("handoff/out-of-scope");
    expect(text.stdout).toContain('"src/app.ts"');
    expect(text.stdout).not.toContain("git.merge-auto");
  });

  test("a rename from outside .continuum/ in name-status output is out of scope", async () => {
    // Arrange
    const root = await readyRepo();
    await writeFile(join(root, "changed.txt"), "R100\tsrc/app.ts\t.continuum/moved.yaml\n");

    // Act
    const text = await cli(root, [...PLAN, "--changed-files", "changed.txt"]);

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("handoff/out-of-scope");
    expect(text.stdout).toContain('"src/app.ts"');
  });

  test("a PR number that is not a number is refused with plan/unsafe-argument", async () => {
    // Arrange
    const root = await readyRepo();

    // Act
    const text = await cli(root, [...PLAN, "--pr", "4;5", "--json"]);

    // Assert
    expect(text.exitCode).toBe(3);
    expect(text.stdout).toContain("plan/unsafe-argument");
  });

  test("makes no transition step without a recorded story", async () => {
    // Arrange
    const root = await readyRepo();

    // Act
    const text = await cli(root, PLAN);

    // Assert
    expect(text.stdout).not.toContain("jira.transition");
    expect(text.stdout).toContain("no Jira transition");
  });
});

describe("continuum jira record", () => {
  test("stores the issue key and a re-run changes nothing", async () => {
    // Arrange
    const root = await readyRepo();
    const args = ["jira", "record", "checkout", "--issue", "PAY-101"];

    // Act
    const first = await cli(root, args);
    const afterFirst = await readFile(join(root, REVIEW_STATE), "utf8");
    const second = await cli(root, args);
    const afterSecond = await readFile(join(root, REVIEW_STATE), "utf8");

    // Assert
    expect(first.exitCode).toBe(0);
    expect(first.stdout).toContain("recorded PAY-101");
    expect(afterFirst).toContain("jiraIssue: PAY-101");
    expect(second.exitCode).toBe(0);
    expect(second.stdout).toContain("already recorded");
    expect(afterSecond).toBe(afterFirst);
  });

  test("refuses another key than the recorded one, and a bad key", async () => {
    // Arrange
    const root = await readyRepo();
    await cli(root, ["jira", "record", "checkout", "--issue", "PAY-101"]);

    // Act
    const other = await cli(root, ["jira", "record", "checkout", "--issue", "PAY-202", "--json"]);
    const bad = await cli(root, ["jira", "record", "checkout", "--issue", "pay-1"]);

    // Assert
    expect(other.exitCode).toBe(3);
    expect(other.stdout).toContain("handoff/jira-issue-changed");
    expect(bad.exitCode).toBe(3);
  });

  test("refuses a feature that has no review state", async () => {
    // Arrange
    const root = await repos.create({
      ".continuum/config.yaml": CONFIG,
      [`${FEATURE}/contract.yaml`]: CONTRACT,
    });

    // Act
    const result = await cli(root, ["jira", "record", "checkout", "--issue", "PAY-101"]);

    // Assert
    expect(result.exitCode).toBe(3);
  });
});
