import { mkdir, symlink } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { exitCodeFor } from "../../src/cli/commands/check.ts";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import type { Finding } from "../../src/gate/report.ts";
import { captureOutput } from "../helpers/capture.ts";
import {
  CONFIG_YAML,
  copyFixtureFeature,
  copySyntheticFeature,
  minimalContractYaml,
  tempRepos,
  writeRepoFiles,
} from "../helpers/temp-repo.ts";

const repos = tempRepos();
afterEach(repos.cleanup);

const FIXTURES = fileURLToPath(new URL("../fixtures/features/", import.meta.url));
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

async function repoWithFixture(fixture: string, featureId: string, contractFile?: string) {
  const root = await repos.create({ [CONFIG]: CONFIG_YAML });
  await copyFixtureFeature(root, join(FIXTURES, fixture), featureId, contractFile);
  return root;
}

describe("continuum check — real fixtures", () => {
  test.each([
    ["directory-search/resolved", "directory-search", undefined],
    ["directory-search/as-found", "directory-search", undefined],
    ["room-booking-series", "room-booking-series", "v1.contract.yaml"],
    ["room-booking-series", "room-booking-series", "v2.contract.yaml"],
  ])("%s (%s %s) has no integrity findings and exits 0", async (fixture, id, contractFile) => {
    // Arrange
    const root = await repoWithFixture(fixture, id, contractFile);

    // Act
    const result = await check(root);

    // Assert
    expect(result).toEqual({
      exitCode: 0,
      stdout: "1 feature checked: no problems\n",
      stderr: "",
    });
  });
});

describe("continuum check — every format", () => {
  test("a feature with one valid file of every format exits 0", async () => {
    // Arrange
    const root = await repos.create({ [CONFIG]: CONFIG_YAML });
    await copySyntheticFeature(root);

    // Act
    const result = await check(root);

    // Assert
    expect(result).toEqual({
      exitCode: 0,
      stdout: "1 feature checked: no problems\n",
      stderr: "",
    });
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
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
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
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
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
      [`${ALPHA}/contract.yaml`]: minimalContractYaml("alpha"),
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
