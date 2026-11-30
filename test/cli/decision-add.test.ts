import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { loadYaml, stringifyYaml } from "../../src/io/yaml.ts";
import { Decision } from "../../src/schemas/decision.ts";
import { captureOutput } from "../helpers/capture.ts";
import { copySyntheticFeature, SYNTHETIC_FEATURE, tempRepos } from "../helpers/temp-repo.ts";

// `continuum decision add <feature> --input <file|->` (F5, F6): one new Decision file with an
// ID and createdAt from the injected clock and random source.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

const NOW = new Date("2026-11-30T09:15:30.456Z");
const CONFIG = ".continuum/config.yaml";
const DECISIONS = `.continuum/features/${SYNTHETIC_FEATURE}/decisions`;
const NEW_FILE = `${DECISIONS}/DEC-20261130-abcd.yaml`;
const DRAFT_PATH = "draft.yaml";

const DRAFT = [
  "what: Links are valid for 30 minutes",
  "raisedBy: BA",
  "decidedBy: BA",
  "why: Matches the security policy",
  "relatesTo: [REQ-002]",
  "provenance: stated",
  "",
].join("\n");

interface Envelope {
  readonly ok: boolean;
  readonly data: Record<string, unknown> & { slots?: unknown[] };
  readonly errors: { rule: string; file?: string; line?: number }[];
}

const envelopeOf = (stdout: string): Envelope => JSON.parse(stdout) as Envelope;

async function syntheticRepo(files: Record<string, string> = {}): Promise<string> {
  const root = await repos.create({ [CONFIG]: "schemaVersion: 1\nlanguage: vi\n", ...files });
  await copySyntheticFeature(root);
  return root;
}

interface Options {
  readonly stdin?: string;
  readonly randoms?: string[];
  readonly readText?: CliContext["readText"];
}

async function decisionAdd(root: string, args: string[], options: Options = {}) {
  const io = captureOutput(root);
  const randoms = options.randoms ?? ["abcd"];
  const context: CliContext = {
    ...io.context,
    now: () => NOW,
    randomHex4: () => randoms.shift() ?? randoms[0] ?? "abcd",
    readStdin: () => Promise.resolve(options.stdin ?? ""),
    ...(options.readText === undefined ? {} : { readText: options.readText }),
  };
  const exitCode = await run(["decision", "add", ...args], context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const listing = async (root: string) => (await readdir(join(root, DECISIONS))).sort();

describe("decision add: success", () => {
  test("writes one Decision with a date-matched createdAt that still passes check", async () => {
    // Arrange
    const root = await syntheticRepo({ [DRAFT_PATH]: DRAFT });
    const before = await listing(root);
    const check = captureOutput(root);
    const checkBefore = await run(["check", SYNTHETIC_FEATURE], check.context);

    // Act
    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"]);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(envelopeOf(result.stdout)).toEqual({
      ok: true,
      data: {
        feature: SYNTHETIC_FEATURE,
        id: "DEC-20261130-abcd",
        file: NEW_FILE,
        createdAt: "2026-11-30T09:15:30Z",
      },
      errors: [],
    });
    expect(await listing(root)).toEqual([...before, "DEC-20261130-abcd.yaml"].sort());
    const text = await readFile(join(root, NEW_FILE), "utf8");
    expect(loadYaml(text, Decision, NEW_FILE).ok).toBe(true);
    const checkAfter = await run(["check", SYNTHETIC_FEATURE], captureOutput(root).context);
    expect(checkAfter).toBe(checkBefore);
  });

  test("reads the draft from stdin with --input -", async () => {
    const root = await syntheticRepo();

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", "-"], { stdin: DRAFT });

    expect(result.exitCode).toBe(0);
    expect(await listing(root)).toContain("DEC-20261130-abcd.yaml");
  });

  test("accepts a JSON draft", async () => {
    const draft = JSON.stringify({
      what: "w",
      raisedBy: "BA",
      decidedBy: "BA",
      why: "y",
      provenance: "stated",
    });
    const root = await syntheticRepo({ [DRAFT_PATH]: draft });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(`recorded DEC-20261130-abcd: ${NEW_FILE}\n`);
  });

  test("is byte-identical for a fixed clock and random", async () => {
    const first = await syntheticRepo({ [DRAFT_PATH]: DRAFT });
    const second = await syntheticRepo({ [DRAFT_PATH]: DRAFT });
    const args = [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"];

    const one = await decisionAdd(first, args);
    const two = await decisionAdd(second, args);

    expect(two.stdout).toBe(one.stdout);
    expect(await readFile(join(second, NEW_FILE), "utf8")).toBe(
      await readFile(join(first, NEW_FILE), "utf8"),
    );
  });

  test("draws a new suffix on a clash, and gives decision/id-conflict after 8", async () => {
    const taken = stringifyYaml({
      schemaVersion: 1,
      id: "DEC-20261130-abcd",
      feature: SYNTHETIC_FEATURE,
      what: "w",
      raisedBy: "BA",
      decidedBy: "BA",
      why: "y",
      createdAt: "2026-11-30T08:00:00Z",
      provenance: "stated",
    });
    const root = await syntheticRepo({ [DRAFT_PATH]: DRAFT, [NEW_FILE]: taken });
    const args = [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"];

    const retried = await decisionAdd(root, args, { randoms: ["abcd", "abcd", "1234"] });
    const exhausted = await decisionAdd(root, args, { randoms: ["abcd"] });

    expect(envelopeOf(retried.stdout).data.id).toBe("DEC-20261130-1234");
    expect(exhausted.exitCode).toBe(3);
    expect(envelopeOf(exhausted.stdout).errors.map((e) => e.rule)).toEqual([
      "decision/id-conflict",
    ]);
  });
});

describe("decision add: refusals write nothing", () => {
  const cases: readonly [string, string, string][] = [
    ["an invalid draft", "what: only\n", "schema/invalid"],
    ["an unknown key", `${DRAFT}extra: 1\n`, "schema/invalid"],
    ["a generated key", `${DRAFT}id: DEC-20261130-abcd\n`, "schema/invalid"],
    ["a dangling relatesTo", DRAFT.replace("REQ-002]", "REQ-099]"), "integrity/dangling-reference"],
    ["a dangling resolves", `${DRAFT}resolves: [OQ-099]\n`, "integrity/dangling-reference"],
    [
      "a classification of an unknown version",
      `${DRAFT}classification: { from: v1, to: v9, items: [REQ-002.AC-01], outcome: change }\n`,
      "classification/unknown-version",
    ],
  ];

  test.each(cases)("%s exits 2 with %s and no new file", async (_what, draft, rule) => {
    const root = await syntheticRepo({ [DRAFT_PATH]: draft });
    const before = await listing(root);

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"]);

    const envelope = JSON.parse(result.stdout) as {
      ok: boolean;
      errors: { rule: string; file?: string }[];
    };
    expect(result.exitCode).toBe(2);
    expect(envelope.errors.map((e) => e.rule)).toContain(rule);
    expect(envelope.errors.every((e) => e.file === DRAFT_PATH)).toBe(true);
    expect(await listing(root)).toEqual(before);
  });

  test("locates a schema problem at its line in the input", async () => {
    const root = await syntheticRepo({
      [DRAFT_PATH]: DRAFT.replace("provenance: stated", "provenance: guessed"),
    });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"]);

    const [error] = envelopeOf(result.stdout).errors;
    expect(error?.line).toBe(6);
  });

  test("a feature whose files are already invalid exits 2 and reads no draft", async () => {
    const root = await syntheticRepo({
      [DRAFT_PATH]: DRAFT,
      [`${DECISIONS}/DEC-20261129-0bad.yaml`]: "what: broken\n",
    });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"]);

    expect(result.exitCode).toBe(2);
    expect(await listing(root)).toEqual(["DEC-20261129-0bad.yaml", "DEC-20261129-7f3a.yaml"]);
  });

  test("an unknown feature exits 3 with usage/unknown-feature", async () => {
    const root = await syntheticRepo({ [DRAFT_PATH]: DRAFT });

    const result = await decisionAdd(root, ["nope", "--input", DRAFT_PATH, "--json"]);

    expect(result.exitCode).toBe(3);
    expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("usage/unknown-feature");
  });

  test("a missing input file exits 2 with file/missing", async () => {
    const root = await syntheticRepo();

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", "nope.yaml", "--json"]);

    expect(result.exitCode).toBe(2);
    expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("file/missing");
  });

  test("an unreadable input file exits 2 with file/unreadable", async () => {
    const root = await syntheticRepo({ [DRAFT_PATH]: DRAFT });
    const readText = (path: string) =>
      path.endsWith(DRAFT_PATH)
        ? Promise.reject(Object.assign(new Error("denied"), { code: "EACCES" }))
        : readFile(path, "utf8");

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH, "--json"], {
      readText,
    });

    expect(result.exitCode).toBe(2);
    expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("file/unreadable");
  });

  test("requires --input", async () => {
    const root = await syntheticRepo();

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--json"]);

    expect(result.exitCode).toBe(3);
    expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("usage/invalid-arguments");
  });

  test("text mode prints findings on stdout with the input as file", async () => {
    const root = await syntheticRepo({ [DRAFT_PATH]: "what: only\n" });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", DRAFT_PATH]);

    expect(result.exitCode).toBe(2);
    expect(result.stdout).toContain(`${DRAFT_PATH}:1:1 schema/invalid`);
    expect(result.stdout).toContain("nothing recorded");
  });
});

describe("decision add: drafts in .continuum/.work/ (security)", () => {
  const WORK_DRAFT = ".continuum/.work/decision-draft.yaml";

  test("a plain draft in the work folder is read as usual", async () => {
    const root = await syntheticRepo({ [WORK_DRAFT]: DRAFT });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", WORK_DRAFT, "--json"]);

    expect(result.exitCode).toBe(0);
  });

  test.runIf(process.platform !== "win32")(
    "a symlinked decision-draft.yaml is refused (plan/unsafe-path) and never read",
    async () => {
      // Arrange: the link points at a valid draft outside the repo
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      await writeFile(join(outside, "draft.yaml"), DRAFT);
      const root = await syntheticRepo();
      await mkdir(join(root, ".continuum", ".work"), { recursive: true });
      await symlink(join(outside, "draft.yaml"), join(root, WORK_DRAFT));
      const before = await listing(root);

      // Act
      const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", WORK_DRAFT, "--json"]);

      // Assert
      expect(result.exitCode).toBe(3);
      const envelope = envelopeOf(result.stdout);
      expect(envelope.errors.map((e) => e.rule)).toEqual(["plan/unsafe-path"]);
      expect(await listing(root)).toEqual(before);
      await rm(outside, { recursive: true, force: true });
    },
  );

  test("any path that resolves into the work folder is checked, ./ or not", async () => {
    const root = await syntheticRepo();
    await mkdir(join(root, ".continuum", ".work", "decision-draft.yaml"), { recursive: true });

    const result = await decisionAdd(root, [
      SYNTHETIC_FEATURE,
      "--input",
      "./.continuum/.work/../.work/decision-draft.yaml",
      "--json",
    ]);

    expect(result.exitCode).toBe(3);
    expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("plan/unsafe-path");
  });

  test.runIf(process.platform !== "win32")(
    "a symlinked work folder is refused for a draft inside it",
    async () => {
      const outside = await mkdtemp(join(tmpdir(), "continuum-outside-"));
      await writeFile(join(outside, "decision-draft.yaml"), DRAFT);
      const root = await syntheticRepo();
      await symlink(outside, join(root, ".continuum", ".work"));

      const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", WORK_DRAFT, "--json"]);

      expect(result.exitCode).toBe(3);
      expect(envelopeOf(result.stdout).errors[0]?.rule).toBe("plan/unsafe-path");
      await rm(outside, { recursive: true, force: true });
    },
  );

  test("a draft outside the work folder is not subject to the check", async () => {
    const root = await syntheticRepo({ "drafts/d.yaml": DRAFT });

    const result = await decisionAdd(root, [SYNTHETIC_FEATURE, "--input", "drafts/d.yaml"]);

    expect(result.exitCode).toBe(0);
  });
});
