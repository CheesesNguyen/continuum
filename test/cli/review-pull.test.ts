import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { CommentLedger } from "../../src/schemas/comment-ledger.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum review pull`, `review edits` and `review map` (P4-12, REV-02, REV-03, SC1, SC2).
// Every name is invented.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-12-01T08:00:00Z");
const FEATURE = ".continuum/features/alpha";
const LEDGER = `${FEATURE}/review/comments.yaml`;
const DEC = "DEC-20261130-8c7f";

const CONFIG = `schemaVersion: 1
language: en
review:
  edition: dc
  spaceKey: PAY
requiredReviewers:
  - id: business-owner
    name: Business Owner
    confluenceUser: owner.example
  - id: tester
    name: Test Lead
    role: Tester
    confluenceUser: tester.example
`;

const CONTRACT = `schemaVersion: 1
feature:
  id: alpha
  title: Alpha
requirements:
  - id: REQ-001
    kind: constraint
    title: Reset links expire
    provenance: stated
    acceptanceCriteria:
      - id: REQ-001.AC-01
        pattern: ubiquitous
        response: reject a reset link older than 30 minutes
        provenance: stated
messages: []
supportingMaterial: []
openQuestions:
  - id: OQ-001
    kind: question
    question: Should a used link stay valid?
    raisedBy: Tester
    resolvedBy: null
`;

const DECISION = `schemaVersion: 1
id: ${DEC}
feature: alpha
what: Links expire after 30 minutes.
raisedBy: Reviewer
decidedBy: BA
why: Matches the policy.
createdAt: 2026-11-30T10:00:00Z
provenance: confirmed
`;

async function cli(root: string, args: readonly string[], stdin = "") {
  const io = captureOutput(root);
  const context: CliContext = {
    ...io.context,
    now: () => NOW,
    readStdin: () => Promise.resolve(stdin),
  };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

interface Envelope {
  ok: boolean;
  data: Record<string, unknown> | null;
  errors: { rule: string; message: string }[];
}
const envelope = (stdout: string) => JSON.parse(stdout) as Envelope;
const rules = (stdout: string) => envelope(stdout).errors.map((e) => e.rule);
const read = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");

/** A repo with alpha published as v1, recorded as page 700001 version 1. */
async function reviewedRepo(): Promise<string> {
  const root = await repos.create({
    ".continuum/config.yaml": CONFIG,
    [`${FEATURE}/contract.yaml`]: CONTRACT,
    [`${FEATURE}/decisions/${DEC}.yaml`]: DECISION,
  });
  await cli(root, ["publish", "alpha"]);
  const result = {
    contractVersion: "v1",
    pageId: "700001",
    pageVersion: 1,
    publishedBy: "ba.example",
  };
  await writeFile(join(root, "result.json"), JSON.stringify(result), "utf8");
  const recorded = await cli(root, ["review", "record", "alpha", "--input", "result.json"]);
  expect(recorded.exitCode).toBe(0);
  return root;
}

const hashOf = async (root: string) =>
  /^contentHash: (\S+)$/m.exec(await read(root, `${FEATURE}/versions/v1.yaml`))?.[1] ?? "";

async function pull(root: string, input: unknown, extra: readonly string[] = ["--json"]) {
  await writeFile(join(root, "comments.json"), JSON.stringify(input), "utf8");
  return cli(root, ["review", "pull", "alpha", "--input", "comments.json", ...extra]);
}

const COMMENTS = {
  pageId: "700001",
  comments: [
    { id: "800001", location: "footer", author: "Reviewer One", text: "Why 30 minutes?" },
    {
      id: "800002",
      location: "inline",
      author: "Reviewer Two",
      text: "Too short",
      selection: "reject a reset link older than 30 minutes",
    },
  ],
};

async function loadLedger(root: string) {
  const loaded = loadYaml(await read(root, LEDGER), CommentLedger, LEDGER);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
  return loaded.value;
}

describe("review pull", () => {
  test("writes the ledger and prints the unresolved comment list for the Slot Brief", async () => {
    // Arrange
    const root = await reviewedRepo();

    // Act
    const result = await pull(root, COMMENTS, []);

    // Assert
    expect(result.exitCode).toBe(0);
    const ledger = await loadLedger(root);
    expect(ledger.comments.map((c) => [c.ref, c.kind, c.anchor, c.onVersion])).toEqual([
      ["C1", "footer", null, "v1"],
      ["C2", "inline", "REQ-001.AC-01", "v1"],
    ]);
    expect(result.stdout).toContain(
      "C1 (Reviewer One, footer, on v1, not placed): Why 30 minutes?",
    );
    expect(result.stdout).toContain("C2 (Reviewer Two, inline, on v1, REQ-001.AC-01): Too short");
  });

  test("pulling the same input again changes nothing", async () => {
    const root = await reviewedRepo();
    await pull(root, COMMENTS);
    const first = await read(root, LEDGER);

    const second = await pull(root, COMMENTS);

    expect(second.exitCode).toBe(0);
    expect(await read(root, LEDGER)).toBe(first);
  });

  test("a Sign-off comment without a username is seen with the author unconfirmed, and writes no record", async () => {
    // Arrange
    const root = await reviewedRepo();
    const line = `continuum sign-off alpha v1 ${(await hashOf(root)).slice(0, 23)}`;
    const input = {
      pageId: "700001",
      comments: [{ id: "800009", location: "footer", author: "Some Name", text: line }],
    };

    // Act
    const result = await pull(root, input, []);

    // Assert
    expect(result.exitCode).toBe(0);
    expect((await loadLedger(root)).comments[0]?.kind).toBe("signoff");
    expect(result.stdout).toContain("author unconfirmed");
    expect(result.stdout).not.toContain("Ready");
  });

  test("a Sign-off comment with a configured username writes an unverified record, once", async () => {
    // Arrange
    const root = await reviewedRepo();
    const line = `continuum sign-off alpha v1 ${(await hashOf(root)).slice(0, 23)}`;
    const input = {
      pageId: "700001",
      comments: [
        {
          id: "800009",
          location: "footer",
          author: "Test Lead",
          username: "tester.example",
          text: line,
        },
      ],
    };

    // Act
    await pull(root, input);
    const again = await pull(root, input);

    // Assert
    expect(again.exitCode).toBe(0);
    const record = await read(root, `${FEATURE}/signoffs/tester--v1.yaml`);
    expect(record).toContain("verification: unverified");
    expect(envelope(again.stdout).data?.["signoffRecords"]).toEqual([]);
  });

  test("a Sign-off by display name only, or by the publisher's username, writes no record", async () => {
    // Arrange
    const root = await reviewedRepo();
    const line = `continuum sign-off alpha v1 ${(await hashOf(root)).slice(0, 23)}`;
    const input = {
      pageId: "700001",
      comments: [
        { id: "800008", location: "footer", author: "Test Lead", text: line },
        { id: "800009", location: "footer", author: "BA", username: "ba.example", text: line },
      ],
    };

    // Act
    const result = await pull(root, input);

    // Assert
    expect(envelope(result.stdout).data?.["signoffRecords"]).toEqual([]);
    await expect(read(root, `${FEATURE}/signoffs/tester--v1.yaml`)).rejects.toThrow();
  });

  test("control characters in a comment never reach the terminal raw", async () => {
    const root = await reviewedRepo();
    const input = {
      pageId: "700001",
      comments: [{ id: "800007", location: "footer", author: "Mallory", text: "hi\u001b[2Jthere" }],
    };

    const result = await pull(root, input, []);

    expect(result.stdout).not.toContain("\u001b");
    expect(result.stdout).toContain("\\u{1B}");
  });

  test("a truncated input is refused with a message to page through or paste (SPIKES answer 2)", async () => {
    const root = await reviewedRepo();

    const result = await pull(root, { ...COMMENTS, truncated: true });

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["review/comments-truncated"]);
    expect(envelope(result.stdout).errors[0]?.message).toContain("paste");
    await expect(read(root, LEDGER)).rejects.toThrow();
  });

  test("N2: comments of another page are refused, nothing written", async () => {
    const root = await reviewedRepo();

    const result = await pull(root, { ...COMMENTS, pageId: "799999" });

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["review/page-changed"]);
    await expect(read(root, LEDGER)).rejects.toThrow();
  });

  test("an input with an unknown key is refused as invalid", async () => {
    const root = await reviewedRepo();

    const result = await pull(root, { ...COMMENTS, extra: 1 });

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["schema/invalid"]);
  });

  test("reads the input from stdin with -", async () => {
    const root = await reviewedRepo();

    const result = await cli(
      root,
      ["review", "pull", "alpha", "--input", "-"],
      JSON.stringify(COMMENTS),
    );

    expect(result.exitCode).toBe(0);
    expect((await loadLedger(root)).comments).toHaveLength(2);
  });

  test("a missing input file: exit 2, file/missing", async () => {
    const root = await reviewedRepo();

    const result = await cli(root, ["review", "pull", "alpha", "--input", "nope.json", "--json"]);

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["file/missing"]);
  });

  test("a feature with no state/review.yaml: exit 3, usage/no-review-state", async () => {
    const root = await repos.create({
      ".continuum/config.yaml": CONFIG,
      [`${FEATURE}/contract.yaml`]: CONTRACT,
    });
    await cli(root, ["publish", "alpha"]);

    const result = await pull(root, COMMENTS);

    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/no-review-state"]);
  });

  test("an input inside a symlinked .work folder: exit 3, plan/unsafe-path", async () => {
    const root = await reviewedRepo();
    await writeFile(join(root, "real.json"), JSON.stringify(COMMENTS), "utf8");
    await mkdir(join(root, ".continuum", ".work"), { recursive: true });
    await symlink(join(root, "real.json"), join(root, ".continuum", ".work", "c.json"));

    const result = await cli(root, [
      "review",
      "pull",
      "alpha",
      "--input",
      ".continuum/.work/c.json",
      "--json",
    ]);

    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["plan/unsafe-path"]);
  });
});

const BASE_TEXT = "# Alpha\n\n## REQ-001 Reset links expire\n\nLinks last 30 minutes.\n";

async function edits(root: string, edited: string, extra: readonly string[] = []) {
  await writeFile(join(root, "base.md"), BASE_TEXT, "utf8");
  await writeFile(join(root, "edited.md"), edited, "utf8");
  return cli(root, [
    "review",
    "edits",
    "alpha",
    "--base",
    "base.md",
    "--edited",
    "edited.md",
    "--editor",
    "Space Admin",
    "--page-version",
    "2",
    "--json",
    ...extra,
  ]);
}

describe("review edits", () => {
  test("appends one direct-edit entry per hunk and prints the suggestions", async () => {
    const root = await reviewedRepo();

    const result = await edits(root, BASE_TEXT.replace("30 minutes", "10 minutes"));

    expect(result.exitCode).toBe(0);
    const data = envelope(result.stdout).data;
    expect(data?.["added"]).toBe(1);
    const ledger = await loadLedger(root);
    expect(ledger.comments).toHaveLength(1);
    expect(ledger.comments[0]).toMatchObject({
      kind: "direct-edit",
      confluenceId: null,
      author: "Space Admin",
      anchor: "REQ-001",
      onVersion: "v1",
    });
  });

  test("the same edit again adds nothing", async () => {
    const root = await reviewedRepo();
    const edited = BASE_TEXT.replace("30 minutes", "10 minutes");
    await edits(root, edited);
    const first = await read(root, LEDGER);

    const again = await edits(root, edited);

    expect(envelope(again.stdout).data?.["added"]).toBe(0);
    expect(await read(root, LEDGER)).toBe(first);
  });

  test("two equal texts: no suggestions and no ledger file", async () => {
    const root = await reviewedRepo();

    const result = await edits(root, BASE_TEXT);

    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data?.["suggestions"]).toEqual([]);
    await expect(read(root, LEDGER)).rejects.toThrow();
  });

  test("L5: texts that differ over too many lines give a clear exit 3, not an internal error", async () => {
    // Arrange
    const root = await reviewedRepo();
    const many = (word: string) =>
      Array.from({ length: 2100 }, (_, i) => `${word} line ${String(i)}`).join("\n");
    await writeFile(join(root, "base.md"), many("old"), "utf8");
    await writeFile(join(root, "edited.md"), many("new"), "utf8");

    // Act
    const result = await cli(root, [
      "review",
      "edits",
      "alpha",
      "--base",
      "base.md",
      "--edited",
      "edited.md",
      "--editor",
      "Space Admin",
      "--page-version",
      "2",
      "--json",
    ]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/diff-too-large"]);
    expect(envelope(result.stdout).errors[0]?.message).toContain("by hand");
  });

  test("a page version that is not a number: exit 3, usage/invalid-arguments", async () => {
    const root = await reviewedRepo();
    await writeFile(join(root, "base.md"), BASE_TEXT, "utf8");

    const result = await cli(root, [
      "review",
      "edits",
      "alpha",
      "--base",
      "base.md",
      "--edited",
      "base.md",
      "--editor",
      "Space Admin",
      "--page-version",
      "x",
      "--json",
    ]);

    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/invalid-arguments"]);
  });

  test("a missing text file: exit 2, file/missing", async () => {
    const root = await reviewedRepo();

    const result = await cli(root, [
      "review",
      "edits",
      "alpha",
      "--base",
      "gone.md",
      "--edited",
      "gone.md",
      "--editor",
      "Space Admin",
      "--page-version",
      "2",
      "--json",
    ]);

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["file/missing"]);
  });
});

async function mapWith(root: string, text: string, extra: readonly string[] = ["--json"]) {
  return cli(root, ["review", "map", "alpha", "--input", "-", ...extra], text);
}

describe("review map", () => {
  test("applies the resolve-review comment map to the ledger", async () => {
    // Arrange
    const root = await reviewedRepo();
    await pull(root, COMMENTS);

    // Act
    const result = await mapWith(
      root,
      `C1 → ${DEC}, intended class: clarification\nC2 → OQ-001, open`,
    );

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data?.["changed"]).toBe(2);
    const ledger = await loadLedger(root);
    expect(ledger.comments.map((c) => c.resolution)).toEqual([DEC, "OQ-001"]);
  });

  test("the same map twice changes nothing; a resolved comment leaves the unresolved list", async () => {
    const root = await reviewedRepo();
    await pull(root, COMMENTS);
    await mapWith(root, `C1 → ${DEC}`);
    const first = await read(root, LEDGER);

    const again = await mapWith(root, `C1 → ${DEC}`);
    const repulled = await pull(root, COMMENTS, []);

    expect(envelope(again.stdout).data?.["changed"]).toBe(0);
    expect(await read(root, LEDGER)).toBe(first);
    expect(repulled.stdout).not.toContain("C1 (");
    expect(repulled.stdout).toContain("C2 (");
  });

  test("an unknown comment ref, Decision or Open Question refuses the whole map", async () => {
    const root = await reviewedRepo();
    await pull(root, COMMENTS);
    const before = await read(root, LEDGER);

    const result = await mapWith(root, `C1 → ${DEC}\nC9 → OQ-001\nC2 → DEC-20261130-0000`);

    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual([
      "review/comment-map-invalid",
      "review/comment-map-invalid",
    ]);
    expect(await read(root, LEDGER)).toBe(before);
  });

  test("without a ledger: exit 3, usage/no-ledger", async () => {
    const root = await reviewedRepo();

    const result = await mapWith(root, `C1 → ${DEC}`);

    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/no-ledger"]);
  });
});
