import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { CONFIG_YAML, tempRepos } from "../helpers/temp-repo.ts";

// `continuum ready <feature> [version] --evidence <dir> [--trusted-config <file>]` (REV-05, SC3,
// HND-01): Contract Ready from raw Confluence DC REST evidence fetched by CI or the DEV. The
// Required Reviewers, tie-breaker and review config come from the base branch (review M1).

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-03-01T08:00:00Z");
const CONFIG = ".continuum/config.yaml";
const FEATURE = ".continuum/features/checkout";
const CONTRACT = `${FEATURE}/contract.yaml`;
const REVIEW_STATE = `${FEATURE}/state/review.yaml`;
const FIXTURES = new URL("../fixtures/atlassian/dc/", import.meta.url);
const FIXTURE_LINE = "continuum sign-off checkout v3 sha256:0123456789abcdef";

const REVIEWERS_YAML = `review: { edition: dc, spaceKey: CNTM }
requiredReviewers:
  - { id: business-owner, name: Reviewer One, confluenceUser: reviewer.one }
  - { id: tester, name: Reviewer Two, role: Tester, confluenceUser: reviewer.two }
`;
const REVIEW_CONFIG = `${CONFIG_YAML}${REVIEWERS_YAML}`;

const contractYaml = (openQuestions = "openQuestions: []", extra = "") => `schemaVersion: 1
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
supportingMaterial: []${extra}
${openQuestions}
`;

type Json = Record<string, unknown>;

async function fixture(name: string): Promise<Json> {
  return JSON.parse(await readFile(new URL(`${name}.json`, FIXTURES), "utf8")) as Json;
}

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

interface ReadyData {
  readonly feature: string;
  readonly version: string;
  readonly ready: boolean;
  readonly trusted: boolean;
  readonly verified: string[];
  readonly reasons: string[];
}

async function jsonReady(root: string, args: readonly string[]) {
  const result = await cli(root, ["ready", ...args, "--json"]);
  const envelope = JSON.parse(result.stdout) as {
    ok: boolean;
    data: ReadyData | null;
    errors: { rule: string; message: string }[];
  };
  const rules = envelope.errors.map((e) => e.rule);
  return { ...result, envelope, data: envelope.data, rules };
}

/** The published version's hash, read from versions/<version>.yaml. */
async function hashOf(root: string, version: string): Promise<string> {
  const text = await readFile(join(root, FEATURE, "versions", `${version}.yaml`), "utf8");
  return /^contentHash: (\S+)$/m.exec(text)?.[1] ?? "";
}

const linePrefix = (hash: string) => hash.slice(0, "sha256:".length + 16);

interface Publication {
  readonly version: string;
  readonly pageVersion: number;
}

async function writeReviewState(root: string, publications: readonly Publication[]) {
  const entries = await Promise.all(
    publications.map(
      async (p) =>
        `  - { contractVersion: ${p.version}, contentHash: "${await hashOf(root, p.version)}", pageVersion: ${String(p.pageVersion)}, recordedAt: "2026-03-10T09:01:00Z" }`,
    ),
  );
  const text = `schemaVersion: 1
feature: checkout
pageId: "700100"
publishedBy: ba.person
publications:
${entries.join("\n")}
`;
  await writeFile(join(root, REVIEW_STATE), text, "utf8");
}

/** The comment fixture with its line rewritten for `version`, posted at `createdDate`. */
async function signedComments(
  root: string,
  version: string,
  options: { readonly createdDate?: string; readonly name?: string } = {},
): Promise<Json> {
  const hash = await hashOf(root, version);
  const text = JSON.stringify(await fixture(options.name ?? "comments-signed-off")).replaceAll(
    FIXTURE_LINE,
    `continuum sign-off checkout ${version} ${linePrefix(hash)}`,
  );
  const value = JSON.parse(text) as Json;
  if (options.createdDate === undefined) return value;
  for (const comment of value["results"] as Json[]) {
    (comment["history"] as Json)["createdDate"] = options.createdDate;
  }
  return value;
}

/** The page-versions fixture with every saver set to ba.person (only the BA saved the page). */
async function baOnlyVersions(): Promise<Json> {
  const value = await fixture("page-versions");
  value["results"] = (value["results"] as Json[]).map((v) => ({
    ...v,
    by: { type: "known", username: "ba.person" },
  }));
  return value;
}

async function writeEvidence(
  root: string,
  comments: unknown,
  versions?: unknown,
  page?: unknown,
): Promise<string> {
  const dir = join(root, "evidence");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "page.json"), JSON.stringify(page ?? (await fixture("page-version"))));
  await writeFile(join(dir, "comments.json"), JSON.stringify(comments));
  await writeFile(join(dir, "versions.json"), JSON.stringify(versions ?? (await baOnlyVersions())));
  return "evidence";
}

async function writeTrusted(root: string, text = REVIEW_CONFIG): Promise<string> {
  await writeFile(join(root, "base-config.yaml"), text, "utf8");
  return "base-config.yaml";
}

/** A repo with checkout published as v1 and recorded on page 700100 as page version 7. */
async function publishedRepo(contract = contractYaml(), config = REVIEW_CONFIG) {
  const root = await repos.create({ [CONFIG]: config, [CONTRACT]: contract });
  const published = await cli(root, ["publish", "checkout"]);
  if (published.exitCode !== 0) throw new Error(`publish failed: ${published.stdout}`);
  await writeReviewState(root, [{ version: "v1", pageVersion: 7 }]);
  return root;
}

describe("continuum ready — verified Sign-offs and the Gate", () => {
  test("Ready to merge only with valid evidence for every reviewer, a passing Gate and the base config", async () => {
    // Arrange
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const trusted = await writeTrusted(root);

    // Act
    const text = await cli(root, [
      "ready",
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toBe(
      "checkout v1: Contract Ready: Ready to merge\n  verified Sign-off: business-owner, tester\n",
    );
    expect(json.envelope.ok).toBe(true);
    expect(json.data).toMatchObject({
      feature: "checkout",
      version: "v1",
      ready: true,
      trusted: true,
      verified: ["business-owner", "tester"],
      reasons: [],
    });
  });

  test("without --trusted-config the result is advisory and never says Ready to merge", async () => {
    // Arrange
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));

    // Act
    const text = await cli(root, ["ready", "checkout", "--evidence", evidence]);
    const json = await jsonReady(root, ["checkout", "--evidence", evidence]);

    // Assert
    expect(text.exitCode).toBe(0);
    expect(text.stdout).not.toContain("Ready to merge");
    expect(text.stdout).toContain("advisory");
    expect(json.data?.trusted).toBe(false);
  });

  test("each failure lists its rule code per reviewer", async () => {
    // Arrange: only reviewer.one posted the line
    const root = await publishedRepo();
    const evidence = await writeEvidence(
      root,
      await signedComments(root, "v1", { name: "comments-mixed" }),
    );
    const trusted = await writeTrusted(root);

    // Act
    const text = await cli(root, [
      "ready",
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).toContain("checkout v1: Contract Ready: no\n");
    expect(text.stdout).toContain("  ready/evidence-no-line: tester: no comment by ");
    expect(json.envelope.ok).toBe(false);
    expect(json.rules).toEqual(["ready/evidence-no-line"]);
    expect(json.envelope.errors[0]?.message).toMatch(/^tester: /);
    expect(json.data?.verified).toEqual(["business-owner"]);
  });

  test("a failing Gate keeps the version not Ready even with every Sign-off", async () => {
    // Arrange
    const open = "openQuestions:\n  - { id: OQ-001, kind: question, question: How long? }";
    const root = await publishedRepo(contractYaml(open));
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const trusted = await writeTrusted(root);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.data?.ready).toBe(false);
    expect(json.data?.verified).toEqual(["business-owner", "tester"]);
    expect(json.data?.reasons).toContain("Readiness Gate fails on v1: 1 finding");
  });

  test("refuses MCP-shaped comments with ready/evidence-invalid (W0-1)", async () => {
    // Arrange: mcp-atlassian output has a display name and no history.createdBy.username
    const root = await publishedRepo();
    const hash = await hashOf(root, "v1");
    const mcp = [
      {
        id: "800001",
        author: "Reviewer One",
        body: `continuum sign-off checkout v1 ${linePrefix(hash)}`,
        created: "2026-03-11 17:00:00 +07",
      },
    ];
    const evidence = await writeEvidence(root, mcp);
    const trusted = await writeTrusted(root);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.rules).toEqual(["ready/evidence-invalid"]);
    expect(json.data?.ready).toBe(false);
  });

  test("evidence that is not JSON is ready/evidence-invalid", async () => {
    // Arrange
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    await writeFile(join(root, evidence, "comments.json"), "{ not json");

    // Act
    const json = await jsonReady(root, ["checkout", "--evidence", evidence]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.rules).toEqual(["ready/evidence-invalid"]);
    expect(json.envelope.errors[0]?.message).toContain("comments.json");
  });

  test("a missing evidence file is file/missing (exit 2)", async () => {
    // Arrange
    const root = await publishedRepo();
    await mkdir(join(root, "evidence"));

    // Act
    const json = await jsonReady(root, ["checkout", "--evidence", "evidence"]);

    // Assert
    expect(json.exitCode).toBe(2);
    expect(json.rules).toContain("file/missing");
  });

  test("signoffs/*.yaml written into the repo never count without evidence", async () => {
    // Arrange: unverified records for both reviewers, and comments with no Sign-off line
    const root = await publishedRepo();
    const hash = await hashOf(root, "v1");
    for (const id of ["business-owner", "tester"]) {
      await mkdir(join(root, FEATURE, "signoffs"), { recursive: true });
      await writeFile(
        join(root, FEATURE, "signoffs", `${id}--v1.yaml`),
        `schemaVersion: 1\nfeature: checkout\nreviewerId: ${id}\nreviewer: R\ncontractVersion: v1\ncontentHash: "${hash}"\nrecordedAt: "2026-03-11T10:00:00Z"\nverification: unverified\n`,
      );
    }
    const evidence = await writeEvidence(root, { results: [] });
    const trusted = await writeTrusted(root);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.data?.verified).toEqual([]);
    expect(json.rules).toEqual(["ready/evidence-no-line", "ready/evidence-no-line"]);
  });

  test("Clarification-only inheritance works with verified Sign-offs of the earlier version", async () => {
    // Arrange: v1 shown as page version 6 and signed on 2026-03-09; v2 adds supporting material
    // only (a Clarification) and replaced it as page version 7 on 2026-03-10
    const root = await publishedRepo();
    const material = "\n  - { id: SUP-001, kind: document, title: Session policy }";
    await writeFile(
      join(root, CONTRACT),
      contractYaml("openQuestions: []", "").replace(
        "supportingMaterial: []",
        `supportingMaterial:${material}`,
      ),
    );
    const second = await cli(root, ["publish", "checkout"]);
    expect(second.exitCode).toBe(0);
    await writeReviewState(root, [
      { version: "v1", pageVersion: 6 },
      { version: "v2", pageVersion: 7 },
    ]);
    const evidence = await writeEvidence(
      root,
      await signedComments(root, "v1", { createdDate: "2026-03-09T10:00:00.000Z" }),
    );
    const trusted = await writeTrusted(root);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(0);
    expect(json.data?.version).toBe("v2");
    expect(json.data?.ready).toBe(true);
    expect(json.data?.reasons).toEqual(["inherits Contract Ready from v1: Clarification only"]);
  });

  test("names a version explicitly, and refuses an unknown one", async () => {
    // Arrange
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));

    // Act
    const named = await jsonReady(root, ["checkout", "v1", "--evidence", evidence]);
    const unknown = await jsonReady(root, ["checkout", "v9", "--evidence", evidence]);

    // Assert
    expect(named.data?.version).toBe("v1");
    expect(unknown.exitCode).toBe(3);
    expect(unknown.rules).toEqual(["usage/unknown-version"]);
  });

  test("a feature with no state/review.yaml is a usage error", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: REVIEW_CONFIG, [CONTRACT]: contractYaml() });
    await cli(root, ["publish", "checkout"]);
    const evidence = await writeEvidence(root, { results: [] });

    // Act
    const json = await jsonReady(root, ["checkout", "--evidence", evidence]);

    // Assert
    expect(json.exitCode).toBe(3);
    expect(json.rules).toEqual(["usage/no-review-state"]);
  });
});

describe("continuum ready — trusted inputs come from the base branch (review M1)", () => {
  test("a PR head that repoints a reviewer at a second account is refused, even with honest evidence", async () => {
    // Arrange: the head config names ba.second for business-owner; ba.second really posted the line
    const head = REVIEW_CONFIG.replace("confluenceUser: reviewer.one", "confluenceUser: ba.second");
    const root = await publishedRepo(contractYaml(), head);
    const comments = await signedComments(root, "v1");
    for (const comment of comments["results"] as Json[]) {
      const history = comment["history"] as Json;
      const by = (history["createdBy"] as Json)["username"];
      if (by === "reviewer.one") {
        history["createdBy"] = { type: "known", username: "ba.second" };
        (comment["version"] as Json)["by"] = { type: "known", username: "ba.second" };
      }
    }
    const evidence = await writeEvidence(root, comments);
    const trusted = await writeTrusted(root);

    // Act
    const text = await cli(root, [
      "ready",
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).not.toContain("Ready to merge");
    expect(json.data?.ready).toBe(false);
    expect(json.rules[0]).toBe("ready/config-changed");
    expect(json.envelope.errors[0]?.message).toContain("requiredReviewers");
    // With the base reviewers, the second account's comment is not reviewer.one's Sign-off.
    expect(json.data?.verified).toEqual(["tester"]);
  });

  test("names each changed key: requiredReviewers, tieBreaker and review", async () => {
    // Arrange
    const head = `${CONFIG_YAML}review: { edition: dc, spaceKey: OTHER }
requiredReviewers:
  - { id: business-owner, name: Reviewer One, confluenceUser: reviewer.one }
  - { id: tester, name: Reviewer Two, role: Tester, confluenceUser: reviewer.two }
tieBreaker: tester
`;
    const root = await publishedRepo(contractYaml(), head);
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const trusted = await writeTrusted(root);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.rules).toEqual(["ready/config-changed", "ready/config-changed"]);
    expect(json.envelope.errors.map((e) => e.message).join("\n")).toMatch(/review\b/);
    expect(json.envelope.errors.map((e) => e.message).join("\n")).toContain("tieBreaker");
  });

  test("a change in other keys or in formatting is not a config change", async () => {
    // Arrange: the base has the same reviewers written in another style and a different language
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const base = `schemaVersion: 1
language: en
review:
  spaceKey: CNTM
  edition: dc
requiredReviewers:
  - id: business-owner
    name: Reviewer One
    confluenceUser: reviewer.one
  - { id: tester, name: Reviewer Two, role: Tester, confluenceUser: reviewer.two }
`;
    const trusted = await writeTrusted(root, base);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(0);
    expect(json.data?.ready).toBe(true);
  });

  test("the tie-breaker of the base config decides the Gate", async () => {
    // Arrange: a reviewer-conflict decided by "Product Owner"; the base names tester as tie-breaker
    const conflict =
      "openQuestions:\n  - id: OQ-001\n    kind: reviewer-conflict\n    question: Which limit applies?\n    resolvedBy: DEC-20260301-aaaa";
    const root = await repos.create({
      [CONFIG]: `${REVIEW_CONFIG}tieBreaker: tester\n`,
      [CONTRACT]: contractYaml(conflict),
      [`${FEATURE}/decisions/DEC-20260301-aaaa.yaml`]: `schemaVersion: 1
id: DEC-20260301-aaaa
feature: checkout
what: The first limit applies
raisedBy: Elicit
decidedBy: Product Owner
why: It is the stricter one
provenance: confirmed
resolves: [OQ-001]
createdAt: 2026-03-01T07:00:00Z
`,
    });
    await cli(root, ["publish", "checkout"]);
    await writeReviewState(root, [{ version: "v1", pageVersion: 7 }]);
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const trusted = await writeTrusted(root, `${REVIEW_CONFIG}tieBreaker: tester\n`);

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(1);
    expect(json.data?.reasons).toContain("Readiness Gate fails on v1: 1 finding");
  });

  test("an invalid trusted config is refused (exit 2)", async () => {
    // Arrange
    const root = await publishedRepo();
    const evidence = await writeEvidence(root, await signedComments(root, "v1"));
    const trusted = await writeTrusted(root, "schemaVersion: 1\nlanguage: fr\n");

    // Act
    const json = await jsonReady(root, [
      "checkout",
      "--evidence",
      evidence,
      "--trusted-config",
      trusted,
    ]);

    // Assert
    expect(json.exitCode).toBe(2);
    expect(json.rules).toContain("schema/invalid");
    expect(json.envelope.errors[0]).toMatchObject({ file: trusted });
  });
});

describe("continuum ready — PR-branch files cannot forge readiness (W2 review)", () => {
  const signedV1At = async (root: string, createdDate: string) =>
    writeEvidence(root, await signedComments(root, "v1", { createdDate }));
  const args = (evidence: string, trusted: string) => [
    "checkout",
    "--evidence",
    evidence,
    "--trusted-config",
    trusted,
  ];

  test("H1: a classification Decision on the PR that downgrades a Change gets no inherited Ready", async () => {
    // Arrange: v1 signed while shown; v2 rewrites the AC (a Change), and the BA's agent adds a
    // confirmed Decision classifying it as a Clarification
    const root = await publishedRepo();
    await writeFile(
      join(root, CONTRACT),
      contractYaml().replace(
        "end a session after 30 minutes without activity",
        "never end a session",
      ),
    );
    expect((await cli(root, ["publish", "checkout"])).exitCode).toBe(0);
    await mkdir(join(root, FEATURE, "decisions"), { recursive: true });
    await writeFile(
      join(root, FEATURE, "decisions", "DEC-20260301-abcd.yaml"),
      `schemaVersion: 1
id: DEC-20260301-abcd
feature: checkout
what: The rewording is a Clarification.
raisedBy: BA
decidedBy: BA
why: No test changes.
createdAt: 2026-03-01T08:00:00Z
provenance: confirmed
classification: { from: v1, to: v2, items: [REQ-001.AC-01], outcome: clarification }
`,
    );
    await writeReviewState(root, [
      { version: "v1", pageVersion: 6 },
      { version: "v2", pageVersion: 7 },
    ]);
    const evidence = await signedV1At(root, "2026-03-09T10:00:00.000Z");
    const trusted = await writeTrusted(root);

    // Act
    const text = await cli(root, ["ready", ...args(evidence, trusted)]);
    const json = await jsonReady(root, args(evidence, trusted));

    // Assert
    expect(text.exitCode).toBe(1);
    expect(text.stdout).not.toContain("Ready to merge");
    expect(json.data?.version).toBe("v2");
    expect(json.data?.ready).toBe(false);
    expect(json.data?.reasons).toContain("v2 has a Change from v1: it needs a fresh Sign-off");
  });

  test.each([
    ["in order", [6, 7]],
    ["reordered by hand", [7, 6]],
  ])(
    "M1: Sign-offs made before a re-publish stay stale with publications %s",
    async (_name, order) => {
      // Arrange: v1 recorded at page versions 6 and 7; both reviewers signed while 6 was shown
      const root = await publishedRepo();
      await writeReviewState(
        root,
        order.map((pageVersion) => ({ version: "v1", pageVersion })),
      );
      const evidence = await signedV1At(root, "2026-03-09T10:00:00.000Z");
      const trusted = await writeTrusted(root);

      // Act
      const json = await jsonReady(root, args(evidence, trusted));
      const check = await cli(root, ["check", "checkout"]);

      // Assert: in order, both are stale; reordered, the state file itself is refused (exit 2)
      if (order[0] === 6) {
        expect(json.exitCode).toBe(1);
        expect(json.rules).toEqual(["ready/evidence-stale", "ready/evidence-stale"]);
        expect(check.exitCode).toBe(0);
      } else {
        expect(json.exitCode).toBe(2);
        expect(json.rules).toEqual(["review/page-version-order"]);
        expect(check.exitCode).toBe(2);
        expect(check.stdout).toContain("review/page-version-order");
      }
      expect(json.envelope.ok).toBe(false);
    },
  );
});
