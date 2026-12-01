import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import type { CliContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";
import { partText } from "../helpers/zip.ts";

// `continuum export docx <feature> [v<N>] [--json]` (P4-15, REV-07, SC6).

const repos = tempRepos();
afterEach(() => repos.cleanup());

const CONFIG_PATH = ".continuum/config.yaml";
const CONFIG = `schemaVersion: 1
language: en
requiredReviewers:
  - id: business-owner
    name: Linh Tran
    role: BA
    confluenceUser: linh.tran
`;
const CONTRACT_PATH = ".continuum/features/alpha/contract.yaml";
const CONTRACT = `schemaVersion: 1
feature:
  id: alpha
  title: Alpha feature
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
messages: []
supportingMaterial: []
openQuestions: []
`;
const NOW = new Date("2026-11-29T15:04:05Z");

async function cli(root: string, args: readonly string[]) {
  const io = captureOutput(root);
  const context: CliContext = { ...io.context, now: () => NOW };
  const exitCode = await run(args, context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

async function publishedRepo(): Promise<string> {
  const root = await repos.create({ [CONFIG_PATH]: CONFIG, [CONTRACT_PATH]: CONTRACT });
  expect((await cli(root, ["publish", "alpha"])).exitCode).toBe(0);
  return root;
}

interface Envelope {
  ok: boolean;
  data: { feature: string; version: string; file: string; bytes: number } | null;
  errors: { rule: string; message: string }[];
}

describe("continuum export docx", () => {
  test("writes the latest version to .continuum/.work/export/<feature>-v<N>.docx", async () => {
    const root = await publishedRepo();

    const result = await cli(root, ["export", "docx", "alpha"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe("exported .continuum/.work/export/alpha-v1.docx\n");
    const bytes = await readFile(join(root, ".continuum/.work/export/alpha-v1.docx"));
    expect(partText(bytes, "word/document.xml")).toContain("REQ-001.AC-01");
  });

  test("names a version and reports it in --json", async () => {
    const root = await publishedRepo();

    const result = await cli(root, ["export", "docx", "alpha", "v1", "--json"]);

    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(result.exitCode).toBe(0);
    expect(envelope.ok).toBe(true);
    expect(envelope.data).toMatchObject({
      feature: "alpha",
      version: "v1",
      file: ".continuum/.work/export/alpha-v1.docx",
    });
    expect(envelope.data?.bytes).toBeGreaterThan(1000);
  });

  test("two exports of the same version are byte-identical", async () => {
    const root = await publishedRepo();
    await cli(root, ["export", "docx", "alpha"]);
    const first = await readFile(join(root, ".continuum/.work/export/alpha-v1.docx"));

    await cli(root, ["export", "docx", "alpha"]);

    const second = await readFile(join(root, ".continuum/.work/export/alpha-v1.docx"));
    expect(Buffer.compare(first, second)).toBe(0);
  });

  test("a feature with no published version exits 3 with usage/no-version", async () => {
    const root = await repos.create({ [CONFIG_PATH]: CONFIG, [CONTRACT_PATH]: CONTRACT });

    const result = await cli(root, ["export", "docx", "alpha", "--json"]);

    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(result.exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/no-version");
  });

  test("an unknown version exits 3 with usage/unknown-version", async () => {
    const root = await publishedRepo();

    const result = await cli(root, ["export", "docx", "alpha", "v9", "--json"]);

    const envelope = JSON.parse(result.stdout) as Envelope;
    expect(result.exitCode).toBe(3);
    expect(envelope.errors[0]?.rule).toBe("usage/unknown-version");
  });

  test("draft is not a version to export", async () => {
    const root = await publishedRepo();

    const result = await cli(root, ["export", "docx", "alpha", "draft", "--json"]);

    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unknown-version");
  });

  test("an unknown feature exits 3", async () => {
    const root = await publishedRepo();

    const result = await cli(root, ["export", "docx", "nope", "--json"]);

    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("usage/unknown-feature");
  });

  test("an invalid file exits 2 and writes nothing", async () => {
    const root = await publishedRepo();
    await writeFile(join(root, CONTRACT_PATH), "not: [valid", "utf8");

    const result = await cli(root, ["export", "docx", "alpha"]);

    expect(result.exitCode).toBe(2);
    await expect(readFile(join(root, ".continuum/.work/export/alpha-v1.docx"))).rejects.toThrow();
  });

  test("refuses to write through a symlinked export folder with export/unsafe-path", async () => {
    const root = await publishedRepo();
    const outside = await repos.create();
    await mkdir(join(root, ".continuum/.work"), { recursive: true });
    await symlink(outside, join(root, ".continuum/.work/export"));

    const result = await cli(root, ["export", "docx", "alpha", "--json"]);

    expect(result.exitCode).toBe(3);
    expect((JSON.parse(result.stdout) as Envelope).errors[0]?.rule).toBe("export/unsafe-path");
    await expect(readFile(join(outside, "alpha-v1.docx"))).rejects.toThrow();
  });

  test("writes the text refusal on stderr without --json", async () => {
    const root = await repos.create({ [CONFIG_PATH]: CONFIG, [CONTRACT_PATH]: CONTRACT });

    const result = await cli(root, ["export", "docx", "alpha"]);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain("no published version");
  });
});
