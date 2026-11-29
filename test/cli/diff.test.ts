import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos, writeRepoFiles } from "../helpers/temp-repo.ts";

// `continuum diff <feature> [from] [to] [--json]` (P1-18/P1-19, CTRT-08): information, not a Gate.

const repos = tempRepos();
afterEach(() => repos.cleanup());

const CONFIG = ".continuum/config.yaml";
const ALPHA = ".continuum/features/alpha";
const CONTRACT = `${ALPHA}/contract.yaml`;
const NOW = new Date("2026-11-29T15:04:05Z");
const DEC_DOWN = "DEC-20261129-aaaa";
const DEC_UP = "DEC-20261130-0001";

const V1_YAML = `schemaVersion: 1
feature:
  id: alpha
  title: Alpha
requirements:
  - id: REQ-001
    kind: constraint
    title: Sessions expire
    priority: P1
    independentTest: Sign in, wait, act
    provenance: stated
    acceptanceCriteria:
      - id: REQ-001.AC-01
        pattern: ubiquitous
        response: end a session after 30 minutes
        provenance: stated
      - id: REQ-001.AC-02
        pattern: state
        state: signed in
        response: show the timer
        provenance: stated
messages: []
supportingMaterial: []
openQuestions: []
`;

/** v2: AC-02 state and response edited, REQ-001 priority edited. */
const V2_YAML = V1_YAML.replace("state: signed in", "state: signed in on the web")
  .replace("show the timer", "show the session timer")
  .replace("priority: P1", "priority: P2");

/** The draft after v2: a new AC. */
const DRAFT_YAML = V2_YAML.replace(
  "messages: []",
  `      - id: REQ-001.AC-03
        pattern: ubiquitous
        response: log every expiry
        provenance: stated
messages: []`,
);

function classificationDecision(id: string, outcome: string, createdAt: string): string {
  return `schemaVersion: 1
id: ${id}
feature: alpha
what: Classify the AC-02 edit
raisedBy: BA
decidedBy: BA
why: Reviewed
createdAt: ${createdAt}
provenance: stated
classification:
  from: v1
  to: v2
  items: [REQ-001.AC-02]
  outcome: ${outcome}
`;
}

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

/** A repo with alpha published as v1 and v2, and the draft one AC further. */
async function publishedRepo(): Promise<string> {
  const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: V1_YAML });
  const contract = join(root, ...CONTRACT.split("/"));
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  await writeFile(contract, V2_YAML, "utf8");
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  await writeFile(contract, DRAFT_YAML, "utf8");
  return root;
}

interface Envelope {
  ok: boolean;
  data: { items: Record<string, unknown>[]; overall: string } | null;
  errors: { rule: string; message: string }[];
}

const lines = (...text: string[]): string => [...text, ""].join("\n");

describe("continuum diff — which versions", () => {
  test("with no versions given, compares the latest version with the draft", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      lines("alpha: v2 → draft", "REQ-001.AC-03 added → change", "overall: change"),
    );
  });

  test("compares two published versions, one line per item, then the overall outcome", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "v1", "v2"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      lines(
        "alpha: v1 → v2",
        "REQ-001 modified [priority] → clarification",
        "REQ-001.AC-02 modified [state, response] → change",
        "overall: change",
      ),
    );
  });

  test("with only from given, compares that version with the draft", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "v1"]);

    // Assert
    expect(result.stdout.split("\n")[0]).toBe("alpha: v1 → draft");
    expect(result.stdout).toContain("REQ-001.AC-03 added → change");
  });

  test("accepts draft by name on either side", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "draft", "v2"]);

    // Assert
    expect(result.stdout).toBe(
      lines("alpha: draft → v2", "REQ-001.AC-03 removed → change", "overall: change"),
    );
  });

  test("identical sides: no item lines and overall none, still exit 0", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "v2", "v2"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(lines("alpha: v2 → v2", "overall: none"));
  });
});

describe("continuum diff — classification Decisions", () => {
  const decisionFile = (id: string) => `${ALPHA}/decisions/${id}.yaml`;

  test("names the Decision that decided an item", async () => {
    // Arrange
    const root = await publishedRepo();
    await writeRepoFiles(root, {
      [decisionFile(DEC_DOWN)]: classificationDecision(
        DEC_DOWN,
        "clarification",
        "2026-11-29T16:00:00Z",
      ),
    });

    // Act
    const result = await cli(root, ["diff", "alpha", "v1", "v2"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      `REQ-001.AC-02 modified [state, response] → clarification (${DEC_DOWN})`,
    );
    expect(result.stdout).toContain("overall: clarification");
  });

  test("a later escalation beats an earlier downgrade", async () => {
    // Arrange
    const root = await publishedRepo();
    await writeRepoFiles(root, {
      [decisionFile(DEC_DOWN)]: classificationDecision(
        DEC_DOWN,
        "clarification",
        "2026-11-29T16:00:00Z",
      ),
      [decisionFile(DEC_UP)]: classificationDecision(DEC_UP, "change", "2026-11-30T09:00:00Z"),
    });

    // Act
    const result = await cli(root, ["diff", "alpha", "v1", "v2"]);

    // Assert
    expect(result.stdout).toContain(
      `REQ-001.AC-02 modified [state, response] → change (${DEC_UP})`,
    );
  });

  test("a same-time tie is refused as an invalid file, like check reports it", async () => {
    // Arrange
    const root = await publishedRepo();
    const tied = "DEC-20261129-bbbb";
    await writeRepoFiles(root, {
      [decisionFile(DEC_DOWN)]: classificationDecision(
        DEC_DOWN,
        "clarification",
        "2026-11-29T16:00:00Z",
      ),
      [decisionFile(tied)]: classificationDecision(tied, "clarification", "2026-11-29T16:00:00Z"),
    });

    // Act
    const result = await cli(root, ["diff", "alpha", "v1", "v2", "--json"]);

    // Assert
    expect(result.exitCode).toBe(2);
    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(envelope.ok).toBe(false);
    expect(envelope.errors.map((e) => e.rule)).toEqual([
      "classification/same-time",
      "classification/same-time",
    ]);
  });
});

describe("continuum diff — --json", () => {
  test("writes { ok, data: Classification, errors } with the items in order", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "v1", "v2", "--json"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: true,
      data: {
        items: [
          {
            itemId: "REQ-001",
            change: "modified",
            aspects: ["priority"],
            outcome: "clarification",
          },
          {
            itemId: "REQ-001.AC-02",
            change: "modified",
            aspects: ["state", "response"],
            outcome: "change",
          },
        ],
        overall: "change",
      },
      errors: [],
    });
  });
});

describe("continuum diff — usage errors (exit 3)", () => {
  test.each([
    ["an unpublished version", ["v9"], '"v9"'],
    ["a malformed version", ["latest"], '"latest"'],
    ["an unpublished to", ["v1", "v3"], '"v3"'],
  ])("%s", async (_name, versions, quoted) => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const text = await cli(root, ["diff", "alpha", ...versions]);
    const json = await cli(root, ["diff", "alpha", ...versions, "--json"]);

    // Assert
    expect(text.exitCode).toBe(3);
    expect(text.stdout).toBe("");
    expect(text.stderr).toContain(quoted);
    expect(JSON.parse(json.stdout)).toMatchObject({
      ok: false,
      data: null,
      errors: [{ rule: "usage/unknown-version" }],
    });
  });

  test("an unknown feature", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "beta"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain('unknown feature "beta"');
  });

  test("no .continuum/ folder", async () => {
    // Arrange
    const root = await repos.create();

    // Act
    const result = await cli(root, ["diff", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/no-repo");
  });

  test("a feature with no published version has nothing to compare the draft with", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML, [CONTRACT]: V1_YAML });

    // Act
    const result = await cli(root, ["diff", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/no-version");
  });

  test("escapes control characters a version argument carries", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["diff", "alpha", "v1\u001b[31m"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stderr).not.toContain("\u001b");
  });
});

describe("continuum diff — invalid files (exit 2)", () => {
  test("refuses while a file of the feature does not load, listing the problem", async () => {
    // Arrange
    const root = await publishedRepo();
    const contract = join(root, ...CONTRACT.split("/"));
    await writeFile(contract, `${await readFile(contract, "utf8")}unknownKey: 1\n`, "utf8");

    // Act
    const result = await cli(root, ["diff", "alpha"]);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain("schema/invalid");
  });
});
