import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import { ReviewPlan } from "../../src/schemas/review-plan.ts";
import { ReviewState } from "../../src/schemas/review-state.ts";
import { captureOutput } from "../helpers/capture.ts";
import { minimalContractYaml, tempRepos } from "../helpers/temp-repo.ts";

// `continuum review publish` and `review record` (P4-11, REV-01, SC1): the review plan the BA
// Workflow Skill carries out through mcp-atlassian, and the bookkeeping of its result.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-12-01T08:00:00Z");
const LATER = new Date("2026-12-01T09:30:00Z");
const ALPHA = ".continuum/features/alpha";
const STATE_FILE = `${ALPHA}/state/review.yaml`;
const BODY = ".continuum/.work/review/page-body.xhtml";

const REVIEW_CONFIG = `schemaVersion: 1
language: en
review:
  edition: dc
  spaceKey: PAY
  parentPageId: "700000"
requiredReviewers:
  - id: business-owner
    name: Business Owner
    confluenceUser: owner.example
  - id: tester
    name: Test Lead
    role: Tester
    confluenceUser: tester.example
`;

const V1_RESULT = {
  contractVersion: "v1",
  pageId: "700001",
  pageVersion: 1,
  publishedBy: "ba.example",
};

async function cli(root: string, args: readonly string[], now = NOW, stdin = "") {
  const io = captureOutput(root);
  const context: CliContext = {
    ...io.context,
    now: () => now,
    readStdin: () => Promise.resolve(stdin),
  };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

/** A repo with config `config` and feature alpha published as v1 (and v2 when `twice`). */
async function publishedRepo(config = REVIEW_CONFIG, twice = false): Promise<string> {
  const root = await repos.create({
    ".continuum/config.yaml": config,
    [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
  });
  await expect(cli(root, ["publish", "alpha"])).resolves.toMatchObject({ exitCode: 0 });
  if (twice) {
    const contract = join(root, ALPHA, "contract.yaml");
    const text = await readFile(contract, "utf8");
    await writeFile(contract, text.replace("title: alpha", "title: Alpha two"), "utf8");
    await expect(cli(root, ["publish", "alpha"])).resolves.toMatchObject({ exitCode: 0 });
  }
  return root;
}

const read = (root: string, file: string) => readFile(join(root, ...file.split("/")), "utf8");
const slashes = (path: string) => path.split("\\").join("/");

interface Envelope {
  ok: boolean;
  data: Record<string, unknown> | null;
  errors: { rule: string; message: string; file?: string }[];
}
const envelope = (stdout: string) => JSON.parse(stdout) as Envelope;
const rules = (stdout: string) => envelope(stdout).errors.map((e) => e.rule);

async function readState(root: string) {
  const loaded = loadYaml(await read(root, STATE_FILE), ReviewState, STATE_FILE);
  if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
  return loaded.value;
}

async function record(root: string, input: Record<string, unknown>, now = NOW) {
  await writeFile(join(root, "result.json"), JSON.stringify(input), "utf8");
  return cli(root, ["review", "record", "alpha", "--input", "result.json", "--json"], now);
}

const hashOf = async (root: string, version: string) =>
  /^contentHash: (\S+)$/m.exec(await read(root, `${ALPHA}/versions/${version}.yaml`))?.[1] ?? "";

function publishPlanOf(stdout: string) {
  const plan = ReviewPlan.parse(envelope(stdout).data?.["plan"]);
  if (plan.kind !== "review-publish") throw new Error("expected a publish plan");
  return plan;
}

const publishArgs = ["review", "publish", "alpha", "--as", "ba.example", "--json"];

describe("review publish", () => {
  test("first publish: writes the body and prints a create plan with restrict and label", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, publishArgs);

    // Assert
    expect(result.exitCode).toBe(0);
    const { ok, data, errors } = envelope(result.stdout);
    expect({ ok, errors }).toEqual({ ok: true, errors: [] });
    const plan = publishPlanOf(result.stdout);
    expect(plan.version).toBe("v1");
    expect(plan.contentHash).toBe(await hashOf(root, "v1"));
    expect(plan.steps.map((step) => step.op)).toEqual([
      "page.upsert",
      "page.restrict",
      "page.label",
    ]);
    expect(plan.steps[0]?.args).toMatchObject({
      mode: "create",
      spaceKey: "PAY",
      parentId: "700000",
    });
    expect(plan.steps[0]?.args).not.toHaveProperty("versionComment");
    expect(plan.steps[1]?.args).toMatchObject({ editUsers: ["ba.example"], read: "keep" });
    expect(plan.bodyFile.path).toBe(`${slashes(root)}/${BODY}`);
    expect(data?.["bodyFile"]).toBe(plan.bodyFile.path);
    const body = await read(root, BODY);
    expect(body).toContain("continuum sign-off alpha v1 sha256:");
    expect(body).toContain("<h2>Sign-off</h2>");
  });

  test("after a recorded publish: updates the bound page with a version comment", async () => {
    // Arrange
    const root = await publishedRepo(REVIEW_CONFIG, true);
    await record(root, V1_RESULT);

    // Act
    const result = await cli(root, publishArgs);

    // Assert
    expect(result.exitCode).toBe(0);
    const plan = publishPlanOf(result.stdout);
    expect(plan.version).toBe("v2");
    expect(plan.steps.map((step) => step.op)).toEqual(["page.upsert", "page.restrict"]);
    expect(plan.steps[0]?.args).toMatchObject({
      mode: "update",
      pageId: "700001",
      versionComment: "continuum/alpha/v2",
    });
    expect(plan.steps[1]?.args).toMatchObject({ pageId: "700001" });
  });

  test("text output names the body file and lists one line per step", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["review", "publish", "alpha", "--as", "ba.example"]);

    // Assert
    expect(result.exitCode).toBe(0);
    const lines = result.stdout.split("\n");
    expect(lines[0]).toBe(
      "review plan for alpha v1 (the BA Workflow Skill carries it out through the Atlassian MCP server; continuum never calls Confluence):",
    );
    expect(lines[1]).toBe(`  written by continuum: ${slashes(root)}/${BODY}`);
    expect(lines[2]).toMatch(/^ {2}upsert: page\.upsert mode=create spaceKey=PAY /);
    expect(lines[3]).toMatch(
      /^ {2}restrict: page\.restrict pageId=<upsert> editUsers=ba\.example /,
    );
    expect(lines[4]).toMatch(/^ {2}label: page\.label /);
  });

  test("the same repo gives byte-identical output and body", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const first = await cli(root, publishArgs);
    const firstBody = await read(root, BODY);
    const second = await cli(root, publishArgs);

    // Assert
    expect(second.stdout).toBe(first.stdout);
    expect(await read(root, BODY)).toBe(firstBody);
  });

  test("no review section in config.yaml: exit 3, usage/no-review-config, nothing written", async () => {
    // Arrange
    const root = await publishedRepo("schemaVersion: 1\nlanguage: vi\n");

    // Act
    const result = await cli(root, publishArgs);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/no-review-config"]);
    await expect(read(root, BODY)).rejects.toThrow();
  });

  test("no published version: exit 3, usage/no-version", async () => {
    // Arrange
    const root = await repos.create({
      ".continuum/config.yaml": REVIEW_CONFIG,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
    });

    // Act
    const result = await cli(root, publishArgs);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/no-version"]);
  });

  test("an unsafe publisher name: exit 3, plan/unsafe-argument, nothing written", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["review", "publish", "alpha", "--as", "ba x", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    const [error] = envelope(result.stdout).errors;
    expect(error?.rule).toBe("plan/unsafe-argument");
    expect(error?.message).toContain('"ba x"');
    await expect(read(root, BODY)).rejects.toThrow();
  });

  test("an invalid file in the feature: exit 2, nothing written", async () => {
    // Arrange
    const root = await publishedRepo();
    await writeFile(join(root, ALPHA, "contract.yaml"), "schemaVersion: 1\n", "utf8");

    // Act
    const result = await cli(root, publishArgs);

    // Assert
    expect(result.exitCode).toBe(2);
    await expect(read(root, BODY)).rejects.toThrow();
  });

  test.runIf(process.platform !== "win32")(
    "a planted body symlink: exit 3, plan/unsafe-path, the target untouched",
    async () => {
      // Arrange
      const root = await publishedRepo();
      const target = join(root, "secret.txt");
      await writeFile(target, "SECRET\n", "utf8");
      await mkdir(join(root, ".continuum", ".work", "review"), { recursive: true });
      await symlink(target, join(root, ...BODY.split("/")));

      // Act
      const result = await cli(root, publishArgs);

      // Assert
      expect(result.exitCode).toBe(3);
      expect(rules(result.stdout)).toEqual(["plan/unsafe-path"]);
      expect(await readFile(target, "utf8")).toBe("SECRET\n");
    },
  );

  test("without --as: a usage error", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["review", "publish", "alpha", "--json"]);

    // Assert
    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/invalid-arguments"]);
  });
});

describe("review record", () => {
  test("records the page, the publisher and the page version of v1", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await record(root, V1_RESULT);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout)).toEqual({
      ok: true,
      data: { feature: "alpha", recorded: true, file: STATE_FILE, version: "v1", pageVersion: 1 },
      errors: [],
    });
    expect(await readState(root)).toEqual({
      schemaVersion: 1,
      feature: "alpha",
      pageId: "700001",
      publishedBy: "ba.example",
      publications: [
        {
          contractVersion: "v1",
          contentHash: await hashOf(root, "v1"),
          pageVersion: 1,
          recordedAt: "2026-12-01T08:00:00Z",
        },
      ],
    });
  });

  test("the recorded state passes check", async () => {
    // Arrange
    const root = await publishedRepo();
    await record(root, V1_RESULT);

    // Act
    const result = await cli(root, ["check", "alpha", "--json"]);

    // Assert
    expect(rules(result.stdout).filter((rule) => !rule.startsWith("gate/"))).toEqual([]);
  });

  test("a create result with no page version: records nothing, prints a page.version plan (G1)", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await record(root, {
      contractVersion: "v1",
      pageId: "700001",
      publishedBy: "ba.example",
    });

    // Assert
    expect(result.exitCode).toBe(0);
    const { data } = envelope(result.stdout);
    expect(data?.["recorded"]).toBe(false);
    expect(data?.["plan"]).toEqual({
      schemaVersion: 1,
      kind: "review-version",
      feature: "alpha",
      version: "v1",
      steps: [{ id: "version", op: "page.version", args: { pageId: "700001" } }],
    });
    await expect(read(root, STATE_FILE)).rejects.toThrow();
  });

  test("a later page version of the same Contract Version (a re-publish) is appended", async () => {
    // Arrange
    const root = await publishedRepo();
    await record(root, V1_RESULT);

    // Act
    const result = await record(root, { ...V1_RESULT, pageVersion: 3 }, LATER);

    // Assert
    expect(result.exitCode).toBe(0);
    const state = await readState(root);
    expect(state.publications.map((p) => [p.contractVersion, p.pageVersion, p.recordedAt])).toEqual(
      [
        ["v1", 1, "2026-12-01T08:00:00Z"],
        ["v1", 3, "2026-12-01T09:30:00Z"],
      ],
    );
  });

  test("the same result twice changes nothing", async () => {
    // Arrange
    const root = await publishedRepo();
    await record(root, V1_RESULT);
    const before = await read(root, STATE_FILE);

    // Act
    const result = await record(root, V1_RESULT, LATER);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelope(result.stdout).data?.["recorded"]).toBe(false);
    expect(await read(root, STATE_FILE)).toBe(before);
  });

  test("a page version lower than the last one: exit 2, review/page-version-regressed", async () => {
    // Arrange
    const root = await publishedRepo(REVIEW_CONFIG, true);
    await record(root, { ...V1_RESULT, pageVersion: 4 });
    const before = await read(root, STATE_FILE);

    // Act
    const result = await record(root, { ...V1_RESULT, contractVersion: "v2", pageVersion: 3 });

    // Assert
    expect(result.exitCode).toBe(2);
    const [error] = envelope(result.stdout).errors;
    expect(error?.rule).toBe("review/page-version-regressed");
    expect(error?.file).toBe("result.json");
    expect(await read(root, STATE_FILE)).toBe(before);
  });

  test("the last page version again for another Contract Version: refused", async () => {
    // Arrange
    const root = await publishedRepo(REVIEW_CONFIG, true);
    await record(root, { ...V1_RESULT, pageVersion: 2 });

    // Act
    const result = await record(root, { ...V1_RESULT, contractVersion: "v2", pageVersion: 2 });

    // Assert
    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["review/page-version-regressed"]);
  });

  test("another page than the bound one: exit 2, review/page-changed", async () => {
    // Arrange
    const root = await publishedRepo();
    await record(root, V1_RESULT);

    // Act
    const result = await record(root, { ...V1_RESULT, pageId: "700002", pageVersion: 2 });

    // Assert
    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["review/page-changed"]);
  });

  test("another publisher than the recorded one: exit 2, review/publisher-changed", async () => {
    // Arrange
    const root = await publishedRepo();
    await record(root, V1_RESULT);

    // Act
    const result = await record(root, { ...V1_RESULT, pageVersion: 2, publishedBy: "other.ba" });

    // Assert
    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["review/publisher-changed"]);
  });

  test("a version with no versions/ file: exit 3, usage/unknown-version", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await record(root, { ...V1_RESULT, contractVersion: "v9" });

    // Assert
    expect(result.exitCode).toBe(3);
    expect(rules(result.stdout)).toEqual(["usage/unknown-version"]);
  });

  test("an input that does not fit ReviewResultInput: exit 2, schema/invalid", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await record(root, { ...V1_RESULT, pageId: "abc" });

    // Assert
    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["schema/invalid"]);
  });

  test("reads the result from stdin with --input -", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(
      root,
      ["review", "record", "alpha", "--input", "-"],
      NOW,
      JSON.stringify(V1_RESULT),
    );

    // Assert
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`recorded alpha v1 as page version 1: ${STATE_FILE}\n`);
  });

  test("a missing input file: exit 2, file/missing", async () => {
    // Arrange
    const root = await publishedRepo();

    // Act
    const result = await cli(root, ["review", "record", "alpha", "--input", "nope.json", "--json"]);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(rules(result.stdout)).toEqual(["file/missing"]);
  });

  test.runIf(process.platform !== "win32")(
    "an --input symlink inside .continuum/.work/: exit 3, plan/unsafe-path",
    async () => {
      // Arrange
      const root = await publishedRepo();
      await writeFile(join(root, "real.json"), "{}", "utf8");
      await mkdir(join(root, ".continuum", ".work"), { recursive: true });
      await symlink(join(root, "real.json"), join(root, ".continuum", ".work", "result.json"));

      // Act
      const result = await cli(root, [
        "review",
        "record",
        "alpha",
        "--input",
        ".continuum/.work/result.json",
        "--json",
      ]);

      // Assert
      expect(result.exitCode).toBe(3);
      expect(rules(result.stdout)).toEqual(["plan/unsafe-path"]);
    },
  );
});

const REVIEW_HELP = `Usage: continuum review [options] [command]

Publish a Contract Version to the Review Surface and record the result

Options:
  -h, --help                   display help for command

Commands:
  publish [options] <feature>  Write the page body of the latest Contract
                               Version and print the review plan that publishes
                               it to Confluence
  record [options] <feature>   Record the result of a review plan in
                               state/review.yaml
  pull [options] <feature>     Merge the comments fetched from the Review
                               Surface page into the comment ledger
  edits [options] <feature>    Turn a direct edit of the page into suggestions
                               in the comment ledger
  map [options] <feature>      Apply the resolve-review comment map to the
                               comment ledger
  help [command]               display help for command
`;

const REVIEW_PUBLISH_HELP = `Usage: continuum review publish [options] <feature>

Write the page body of the latest Contract Version and print the review plan
that publishes it to Confluence

Arguments:
  feature          the feature to publish for review

Options:
  --as <username>  the publisher's Confluence username: the only account that
                   may edit the page
  --json           write a { ok, data, errors } envelope on stdout
  -h, --help       display help for command

Needs review in config.yaml and a published version. Writes only
.continuum/.work/review/page-body.xhtml; the BA Workflow Skill carries out the
plan through the Atlassian MCP server, then runs review record. Exits 0 with a
plan; 2 when a file is invalid; 3 on a usage error or an unsafe path.
`;

const REVIEW_RECORD_HELP = `Usage: continuum review record [options] <feature>

Record the result of a review plan in state/review.yaml

Arguments:
  feature         the feature the plan was for

Options:
  --input <file>  the result (contractVersion, pageId, pageVersion, publishedBy)
                  as YAML or JSON, or - to read it from stdin
  --json          write a { ok, data, errors } envelope on stdout
  -h, --help      display help for command

Without pageVersion, records nothing and prints a plan that reads it. Refuses
(exit 2) another page or publisher than the recorded one and a page version not
above the last recorded one. Recording the same result again changes nothing.
`;

describe("review --help", () => {
  test.each([
    [["review", "--help"], REVIEW_HELP],
    [["review", "publish", "--help"], REVIEW_PUBLISH_HELP],
    [["review", "record", "--help"], REVIEW_RECORD_HELP],
  ])("%j prints byte-identical help and exits 0", async (argv, expected) => {
    // Act
    const first = await cli(process.cwd(), argv);
    const second = await cli(process.cwd(), argv);

    // Assert
    expect(first).toEqual({ exitCode: 0, stdout: expected, stderr: "" });
    expect(second.stdout).toBe(first.stdout);
  });
});
