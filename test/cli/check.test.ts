import { mkdir, readFile, symlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { collectFindings, exitCodeFor } from "../../src/cli/commands/check.ts";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import type { Finding } from "../../src/gate/report.ts";
import { loadRepo } from "../../src/io/repo.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  CONFIG_YAML,
  copyFixtureFeature,
  copySyntheticFeature,
  minimalContractYaml,
  SYNTHETIC_FEATURE,
  tempRepos,
  writeRepoFiles,
} from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(repos.cleanup);

const FIXTURES = fileURLToPath(new URL("../fixtures/features/", import.meta.url));
const SYNTHETIC_DIR = fileURLToPath(new URL("../fixtures/synthetic/", import.meta.url));
const CONFIG = ".continuum/config.yaml";
const ALPHA = ".continuum/features/alpha";

async function check(
  root: string,
  args: readonly string[] = [],
  cwd = root,
  overrides: Partial<CliContext> = {},
) {
  const io = captureOutput(cwd);
  const exitCode = await run(["check", ...args], { ...io.context, ...overrides });
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

/** A Contract for feature `id` that passes the Readiness Gate: one complete Requirement. */
function readyContractYaml(id: string): string {
  return minimalContractYaml(id).replace(
    "requirements: []",
    [
      "requirements:",
      "  - id: REQ-001",
      "    kind: constraint",
      "    priority: P1",
      "    independentTest: Send one request and read the log",
      "    provenance: stated",
      "    acceptanceCriteria:",
      "      - id: REQ-001.AC-01",
      "        pattern: ubiquitous",
      "        response: log every request",
      "        provenance: stated",
    ].join("\n"),
  );
}

async function repoWithFixture(fixture: string, featureId: string, contractFile?: string) {
  const root = await repos.create({ [CONFIG]: CONFIG_YAML });
  await copyFixtureFeature(root, join(FIXTURES, fixture), featureId, contractFile);
  return root;
}

describe("continuum check — real fixtures", () => {
  test("directory-search resolved passes the Readiness Gate and exits 0", async () => {
    // Arrange
    const root = await repoWithFixture("directory-search/resolved", "directory-search");

    // Act
    const result = await check(root);

    // Assert
    expect(result).toEqual({
      exitCode: 0,
      stdout: "1 feature checked: no problems\n",
      stderr: "",
    });
  });

  test.each([
    ["directory-search/as-found", "directory-search", undefined, 53],
    ["room-booking-series", "room-booking-series", "v1.contract.yaml", 10],
    ["room-booking-series", "room-booking-series", "v2.contract.yaml", 13],
  ])(
    "%s (%s %s) is valid but fails the Readiness Gate with %i findings; exit 1",
    async (fixture, id, contractFile, count) => {
      // Arrange
      const root = await repoWithFixture(fixture, id, contractFile);

      // Act
      const result = await check(root, ["--json"]);

      // Assert
      const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
      expect(result.exitCode).toBe(1);
      expect(errors).toHaveLength(count);
      expect(errors.every((e) => e.kind === "gate" && e.rule.startsWith("gate/"))).toBe(true);
    },
  );
});

describe("continuum check — Readiness Gate", () => {
  const contractWithGap = readyContractYaml("alpha").replace(
    "openQuestions: []",
    ["openQuestions:", "  - id: OQ-001", "    kind: question", "    question: Open?", ""].join(
      "\n",
    ),
  );

  test("prints Gate failures as lines with item and position; exit 1", async () => {
    // Arrange
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contractWithGap,
    });

    // Act
    const result = await check(root);

    // Assert
    expect(result).toEqual({
      exitCode: 1,
      stdout: [
        `${ALPHA}/contract.yaml:19:5 gate/open-questions: OQ-001: unresolved question, needs resolvedBy`,
        "1 feature checked: 1 problem",
        "",
      ].join("\n"),
      stderr: "",
    });
  });

  test("reports Gate failures in the --json envelope with kind gate and the item ID", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contractWithGap,
    });

    const result = await check(root, ["--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: false,
      data: { features: ["alpha"] },
      errors: [
        {
          rule: "gate/open-questions",
          kind: "gate",
          file: `${ALPHA}/contract.yaml`,
          line: 19,
          column: 5,
          itemId: "OQ-001",
          message: "OQ-001: unresolved question, needs resolvedBy",
        },
      ],
    });
  });

  test("the init --feature skeleton is valid but not Ready: exit 1, Contract has no Requirement", async () => {
    // Arrange: the real skeleton, written by `continuum init`
    const root = await repos.create();
    const io = captureOutput(root);
    expect(await run(["init", "--feature", "demo"], io.context)).toBe(0);

    // Act
    const result = await check(root);

    // Assert
    expect(result).toEqual({
      exitCode: 1,
      stdout: [
        ".continuum/features/demo/contract.yaml:5:1 gate/requirement-coverage: demo: Contract has no Requirement",
        "1 feature checked: 1 problem",
        "",
      ].join("\n"),
      stderr: "",
    });
  });

  test("does not run the Gate on a feature whose folder itself has an invalid finding", async () => {
    // Arrange: over the CLI an invalid folder name always comes with an invalid contract.yaml, so
    // the folder is renamed after loading to isolate integrity/feature-folder-name (file = dir).
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contractWithGap,
    });
    const loaded = await loadRepo(root);
    const repo = {
      ...loaded,
      features: loaded.features.map((f) => ({
        ...f,
        id: "Bad_Name",
        dir: ".continuum/features/Bad_Name",
      })),
    };

    // Act
    const findings = collectFindings(repo);

    // Assert
    expect(findings.map((f) => f.rule)).toContain("integrity/feature-folder-name");
    expect(findings.some((f) => f.kind === "gate")).toBe(false);
  });

  test("does not run the Gate on a feature with invalid files; exit 2", async () => {
    // Arrange: a valid-but-not-ready Contract next to a broken Decision
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contractWithGap,
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: "garbage: true\n",
    });

    // Act
    const result = await check(root, ["--json"]);

    // Assert
    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(2);
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some((e) => e.kind === "gate")).toBe(false);
  });

  test("still runs the Gate on a valid feature when another feature is invalid", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contractWithGap,
      ".continuum/features/beta/contract.yaml": "broken: [\n",
    });

    const result = await check(root, ["--json"]);

    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(2);
    expect(errors.filter((e) => e.kind === "gate").map((e) => e.itemId)).toEqual(["OQ-001"]);
  });
});

describe("continuum check — every format", () => {
  test("a feature with one valid file of every format has no invalid findings", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await copySyntheticFeature(root);

    // Act
    const result = await check(root, ["--json"]);

    // Assert: the synthetic Contract is a valid draft that is not Ready yet (exit 1, Gate only)
    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(1);
    expect(errors.map((e) => `${e.rule} ${e.itemId ?? ""}`)).toEqual([
      "gate/provenance REQ-002",
      "gate/requirement-coverage REQ-002",
      "gate/provenance REQ-002.AC-01",
      "gate/open-questions OQ-001",
    ]);
  });

  test("reports invalid Escalation, Defect, Sign-off, Workflow state and Test Spec files", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
      [`${ALPHA}/escalations/ESC-20261129-aaaa.yaml`]: "garbage: true\n",
      [`${ALPHA}/defects/DEF-20261129-aaaa.yaml`]: "garbage: true\n",
      [`${ALPHA}/signoffs/po--v1.yaml`]: "garbage: true\n",
      [`${ALPHA}/state/dev.yaml`]: "garbage: true\n",
      [`${ALPHA}/test-spec.yaml`]: "garbage: true\n",
    });

    const result = await check(root, ["--json"]);

    expect(result.exitCode).toBe(2);
    const files = (JSON.parse(result.stdout) as { errors: Finding[] }).errors.map((e) => e.file);
    expect(new Set(files)).toEqual(
      new Set([
        `${ALPHA}/defects/DEF-20261129-aaaa.yaml`,
        `${ALPHA}/escalations/ESC-20261129-aaaa.yaml`,
        `${ALPHA}/signoffs/po--v1.yaml`,
        `${ALPHA}/state/dev.yaml`,
        `${ALPHA}/test-spec.yaml`,
      ]),
    );
  });

  test("reports a .yml file and a symlink as file/ignored", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yml`]: "x: 1\n",
      "elsewhere/c.yaml": minimalContractYaml("beta"),
    });
    await mkdir(join(root, ".continuum", "features", "beta"));
    await symlink(
      join(root, "elsewhere", "c.yaml"),
      join(root, ".continuum", "features", "beta", "contract.yaml"),
    );

    const result = await check(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe(
      [
        `${ALPHA}/decisions/DEC-20261129-aaaa.yml:1:1 file/ignored: only files ending in .yaml are read; rename it to DEC-20261129-aaaa.yaml`,
        ".continuum/features/beta/contract.yaml:1:1 file/ignored: symlinks are not followed",
        "2 features checked: 2 problems",
        "",
      ].join("\n"),
    );
  });
});

describe("continuum check — review state and comment ledger (P4-05)", () => {
  const SYNTHETIC = `.continuum/features/${SYNTHETIC_FEATURE}`;
  const reviewFixture = (name: string) => readFile(join(SYNTHETIC_DIR, "review", name), "utf8");

  /** The synthetic feature plus both review files, bound to the computed v1 and v2 hashes. */
  async function reviewRepo(edit: (state: string) => string = (state) => state) {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await copySyntheticFeature(root);
    const hashOf = async (version: string) => {
      const text = await readFile(join(root, SYNTHETIC, "versions", `${version}.yaml`), "utf8");
      return /^contentHash: (\S+)$/m.exec(text)?.[1] ?? "";
    };
    const [v1, v2] = [await hashOf("v1"), await hashOf("v2")];
    const hashes = [v1, v2];
    const state = (await reviewFixture("review-state.yaml")).replace(
      /contentHash: \S+/g,
      () => `contentHash: ${hashes.shift() ?? ""}`,
    );
    await writeRepoFiles(root, {
      [`${SYNTHETIC}/state/review.yaml`]: edit(state),
      [`${SYNTHETIC}/review/comments.yaml`]: await reviewFixture("comments.yaml"),
    });
    return root;
  }

  test("valid review files add no finding: only the synthetic Gate findings remain", async () => {
    const root = await reviewRepo();

    const result = await check(root, ["--json"]);

    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(1);
    expect(errors.every((e) => e.kind === "gate")).toBe(true);
  });

  test("review/unknown-version: the review state names a version that was never published", async () => {
    const root = await reviewRepo((state) =>
      state.replace("contractVersion: v2", "contractVersion: v3"),
    );

    const result = await check(root, ["--json"]);

    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(2);
    expect(errors.filter((e) => e.kind === "invalid").map((e) => [e.rule, e.file])).toEqual([
      ["review/unknown-version", `${SYNTHETIC}/state/review.yaml`],
    ]);
  });

  test("reports an invalid review state and ledger as schema findings", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
      [`${ALPHA}/state/review.yaml`]: "garbage: true\n",
      [`${ALPHA}/review/comments.yaml`]: "garbage: true\n",
    });

    const result = await check(root, ["--json"]);

    expect(result.exitCode).toBe(2);
    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(new Set(errors.map((e) => `${e.rule} ${e.file}`))).toEqual(
      new Set([
        `schema/invalid ${ALPHA}/review/comments.yaml`,
        `schema/invalid ${ALPHA}/state/review.yaml`,
      ]),
    );
  });
});

describe("continuum check — hostile names never reach the terminal raw", () => {
  const RAW_CONTROL = new RegExp(
    String.raw`[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]`,
  );
  const ESC_NAME = "bad\u001b]0;evil\u0007\u001b[2J";

  test.runIf(process.platform !== "win32")(
    "a feature folder, an item ID and a Decision file name holding ESC give escaped lines",
    async () => {
      // Arrange
      const decision = [
        "schemaVersion: 1",
        `id: "DEC-20261129-aaaa"`,
        `feature: "alpha\\e[2J"`,
        "what: w",
        "raisedBy: BA",
        "decidedBy: PO",
        "why: y",
        "createdAt: 2026-11-29T10:00:00Z",
        "provenance: stated",
        "",
      ].join("\n");
      const root = await repos.create({
        [CONFIG]: CONFIG_YAML,
        [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
        [`${ALPHA}/decisions/${ESC_NAME}.yaml`]: decision,
        [`.continuum/features/${ESC_NAME}/contract.yaml`]: minimalContractYaml("x"),
      });

      // Act
      const text = await check(root);
      const json = await check(root, ["--json"]);

      // Assert
      expect(text.exitCode).toBe(2);
      expect(text.stdout).toContain(String.raw`bad\u{1B}]0;evil\u{07}\u{1B}[2J`);
      expect(text.stdout).not.toMatch(RAW_CONTROL);
      expect(json.stdout).not.toMatch(RAW_CONTROL);
      const parsed = JSON.parse(json.stdout) as { errors: Finding[] };
      expect(parsed.errors.map((e) => e.file)).toContain(`${ALPHA}/decisions/${ESC_NAME}.yaml`);
    },
  );
});

describe("exitCodeFor", () => {
  const finding = (kind: Finding["kind"]): Finding => ({
    rule: "r",
    kind,
    file: "f",
    message: "m",
  });

  test.each([
    [[], 0],
    [["gate"], 1],
    [["gate", "invalid"], 2],
    [["invalid"], 2],
  ] as const)("maps finding kinds %j to exit %i", (kinds, expected) => {
    expect(exitCodeFor(kinds.map(finding))).toBe(expected);
  });
});

describe("continuum check — findings", () => {
  test("reports YAML, schema and integrity problems one per line, sorted, then a summary; exit 2", async () => {
    // Arrange
    const contract = minimalContractYaml("alpha").replace("id: alpha", "id: beta");
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: contract,
      [`${ALPHA}/decisions/DEC-20261129-aaaa.yaml`]: "what: [unclosed\n",
      ".continuum/features/gamma/contract.yaml": minimalContractYaml("gamma").replace(
        "messages: []",
        "messages: nope",
      ),
    });

    // Act
    const result = await check(root);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toBe("");
    expect(result.stdout.split("\n")).toEqual([
      `${ALPHA}/contract.yaml:3:7 integrity/feature-id: feature.id is "beta" but the folder is "alpha"; they must match`,
      expect.stringMatching(
        new RegExp(`^${ALPHA}/decisions/DEC-20261129-aaaa\\.yaml:\\d+:\\d+ yaml/syntax: `),
      ),
      ".continuum/features/gamma/contract.yaml:6:11 schema/invalid: messages: Invalid input: expected array, received string",
      "2 features checked: 3 problems",
      "",
    ]);
  });

  test("reports a feature folder with no contract.yaml", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await mkdir(join(root, ".continuum", "features", "alpha"), { recursive: true });

    const result = await check(root);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toBe(
      `${ALPHA}/contract.yaml:1:1 file/missing: file not found\n1 feature checked: 1 problem\n`,
    );
  });

  test("checks config.yaml even when a feature is named", async () => {
    const root = await repos.create({
      [CONFIG]: "schemaVersion: 1\nlanguage: fr\n",
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
    });

    const result = await check(root, ["alpha"]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toMatch(/^\.continuum\/config\.yaml:2:11 schema\/invalid: language: /);
  });

  test("checks only the named feature", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: readyContractYaml("alpha"),
      ".continuum/features/beta/contract.yaml": "broken: [\n",
    });

    const result = await check(root, ["alpha"]);

    expect(result).toEqual({
      exitCode: 0,
      stdout: "1 feature checked: no problems\n",
      stderr: "",
    });
  });

  test("runs from any subdirectory of the repo", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: readyContractYaml("alpha"),
      "src/app/index.ts": "",
    });

    const result = await check(root, [], join(root, "src", "app"));

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("1 feature checked: no problems\n");
  });

  test("checks a repo with no features yet", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });

    const result = await check(root);

    expect(result).toEqual({
      exitCode: 0,
      stdout: "0 features checked: no problems\n",
      stderr: "",
    });
  });

  test("prints byte-identical output on two runs", async () => {
    const root = await repoWithFixture("directory-search/resolved", "directory-search");
    const extra = minimalContractYaml("zeta").replace("id: zeta", "id: other");
    await writeRepoFiles(root, { ".continuum/features/zeta/contract.yaml": extra });

    const first = await check(root, ["--json"]);
    const second = await check(root, ["--json"]);
    const firstText = await check(root);
    const secondText = await check(root);

    expect(second).toEqual(first);
    expect(secondText).toEqual(firstText);
    expect(firstText.exitCode).toBe(2);
  });
});

describe("continuum check --json", () => {
  test("writes the { ok, data, errors } envelope on stdout", async () => {
    // Arrange
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha").replace("id: alpha", "id: beta"),
    });

    // Act
    const result = await check(root, ["--json"]);

    // Assert
    expect(result.exitCode).toBe(2);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({
      ok: false,
      data: { features: ["alpha"] },
      errors: [
        {
          rule: "integrity/feature-id",
          kind: "invalid",
          file: `${ALPHA}/contract.yaml`,
          line: 3,
          column: 7,
          message: 'feature.id is "beta" but the folder is "alpha"; they must match',
        },
      ],
    });
  });

  test("reports ok true with no errors on a clean repo", async () => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: readyContractYaml("alpha"),
    });

    const result = await check(root, ["--json"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      '{\n  "ok": true,\n  "data": {\n    "features": [\n      "alpha"\n    ]\n  },\n  "errors": []\n}\n',
    );
  });
});

describe("continuum check — usage errors (exit 3)", () => {
  test("outside a repo with .continuum/", async () => {
    const root = await repos.create();

    const result = await check(root);

    expect(result).toEqual({
      exitCode: 3,
      stdout: "",
      stderr:
        "continuum: no .continuum/ folder found here or in any parent folder; run `continuum init` first\n",
    });
  });

  test.each(["missing", "Not_A_Slug"])("for the unknown feature %s", async (name) => {
    const root = await repos.create({
      [CONFIG]: CONFIG_YAML,
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
    });

    const result = await check(root, [name]);

    expect(result).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `continuum: unknown feature "${name}": no folder .continuum/features/${name}/\n`,
    });
  });

  test("writes a usage error as an envelope on stdout under --json", async () => {
    const root = await repos.create();

    const result = await check(root, ["--json"]);

    expect(result.exitCode).toBe(3);
    expect(JSON.parse(result.stdout)).toEqual({
      ok: false,
      data: null,
      errors: [
        {
          rule: "usage/no-repo",
          message:
            "no .continuum/ folder found here or in any parent folder; run `continuum init` first",
        },
      ],
    });
  });

  test("when .continuum is a file, not a directory", async () => {
    const root = await repos.create({ ".continuum": "oops" });

    const result = await check(root);

    expect(result).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `continuum: ${join(root, ".continuum")} exists but is not a directory; remove or rename it\n`,
    });
  });

  test("inside a nested git repository that has no .continuum/ of its own", async () => {
    const outer = await repos.create({
      ".git/HEAD": "x",
      [CONFIG]: CONFIG_YAML,
      "inner/.git/HEAD": "x",
    });

    const result = await check(outer, [], join(outer, "inner"));

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toMatch(/no \.continuum\/ folder found/);
  });

  test("writes a Commander usage error as an envelope under --json", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });

    const result = await check(root, ["--json", "--bogus"]);

    expect(result).toEqual({
      exitCode: 3,
      stdout: `${JSON.stringify(
        {
          ok: false,
          data: null,
          errors: [{ rule: "usage/invalid-arguments", message: "unknown option '--bogus'" }],
        },
        null,
        2,
      )}\n`,
      stderr: "",
    });
  });
});

describe("continuum check — internal errors (exit 4)", () => {
  const tooManyFiles = () =>
    Promise.reject(Object.assign(new Error("EMFILE: too many open files"), { code: "EMFILE" }));

  test("EMFILE is an internal error, never an invalid-file finding", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });

    const result = await check(root, [], root, { readText: tooManyFiles });

    expect(result).toEqual({
      exitCode: 4,
      stdout: "",
      stderr: "continuum: internal error: EMFILE: too many open files\n",
    });
  });

  test("writes an internal error as an envelope under --json", async () => {
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });

    const result = await check(root, ["--json"], root, { readText: tooManyFiles });

    expect(result.exitCode).toBe(4);
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({
      ok: false,
      data: null,
      errors: [{ rule: "internal/error", message: "EMFILE: too many open files" }],
    });
  });
});

describe("the work folder is never read (D36)", () => {
  test("check, status and diff ignore stray files in .continuum/.work/", async () => {
    // Arrange: a valid repo plus junk in the work folder, including a broken YAML file
    const root = await repos.create({
      ".continuum/config.yaml": CONFIG_YAML,
      ".continuum/features/alpha/contract.yaml": minimalContractYaml("alpha"),
      ".continuum/.work/.gitignore": "*\n",
      ".continuum/.work/decision-draft.yaml": "what: [broken\n",
      ".continuum/.work/features/beta/contract.yaml": "x: [\n",
    });
    const run3 = async (args: string[]) => {
      const io = captureOutput(root);
      const exitCode = await run(args, io.context);
      return { exitCode, stdout: io.stdout() };
    };

    // Act
    const check = await run3(["check", "--json"]);
    const status = await run3(["status", "--json"]);
    const diff = await run3(["diff", "alpha", "draft", "draft", "--json"]);

    // Assert: only the Gate finding on the empty Contract; no file finding anywhere
    const rules = (JSON.parse(check.stdout) as { errors: { rule: string; file: string }[] }).errors;
    expect(rules.filter((e) => e.file.includes(".work"))).toEqual([]);
    expect(check.exitCode).toBe(1);
    expect(status.exitCode).toBe(0);
    expect(JSON.parse(status.stdout)).toMatchObject({
      data: { features: [{ feature: "alpha" }] },
    });
    expect(diff.exitCode).toBe(0);
  });
});

describe("continuum check with a tie-breaker (REV-06)", () => {
  const DECISION_ID = "DEC-20261129-aaaa";
  const reviewers = (tieBreaker: string) => `${CONFIG_YAML}requiredReviewers:
  - { id: qa, name: Test Lead, role: Tester, confluenceUser: test.lead }
  - { id: po, name: Product Owner, confluenceUser: product.owner }
tieBreaker: ${tieBreaker}
`;
  const conflictContract = () =>
    readyContractYaml("alpha").replace(
      "openQuestions: []",
      [
        "openQuestions:",
        "  - id: OQ-001",
        "    kind: reviewer-conflict",
        "    question: Which limit applies?",
        `    resolvedBy: ${DECISION_ID}`,
      ].join("\n"),
    );
  const decision = `schemaVersion: 1
id: ${DECISION_ID}
feature: alpha
what: The first limit applies
raisedBy: Elicit
decidedBy: Product Owner
why: It is the stricter one
provenance: confirmed
resolves: [OQ-001]
createdAt: 2026-11-29T10:00:00Z
`;
  const repo = (tieBreaker: string) =>
    repos.create({
      [CONFIG]: reviewers(tieBreaker),
      [`${ALPHA}/contract.yaml`]: conflictContract(),
      [`${ALPHA}/decisions/${DECISION_ID}.yaml`]: decision,
    });

  test("a reviewer-conflict not decided by the tie-breaker fails check", async () => {
    // Arrange
    const root = await repo("qa");

    // Act
    const result = await check(root, ["--json"]);

    // Assert
    const errors = (JSON.parse(result.stdout) as { errors: Finding[] }).errors;
    expect(result.exitCode).toBe(1);
    expect(errors.map((error) => [error.rule, error.itemId])).toEqual([
      ["gate/tie-breaker", "OQ-001"],
    ]);
  });

  test("the same conflict decided by the tie-breaker passes", async () => {
    const root = await repo("po");

    const result = await check(root);

    expect(result.exitCode).toBe(0);
  });
});
