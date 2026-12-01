import { mkdir, mkdtemp, readdir, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { SCHEMA_REGISTRY } from "../../src/schemas/registry.ts";
import { captureOutput } from "../helpers/capture.ts";

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "continuum-schema-"));
  dirs.push(dir);
  return dir;
}

const KEBAB_NAMES = [
  "contract",
  "decision",
  "escalation",
  "defect",
  "test-spec",
  "signoff-record",
  "workflow-state",
  "contract-version",
  "review-state",
  "comment-ledger",
  "dev-plan",
  "test-run",
  "config",
  "git-plan",
  "gate-findings",
  "test-results-input",
];

describe("continuum schema export", () => {
  test("prints one JSON object keyed by registry name, in registry order", async () => {
    const io = captureOutput(await tempDir());

    const exitCode = await run(["schema", "export"], io.context);

    expect(exitCode).toBe(0);
    expect(io.stdout().endsWith("}\n")).toBe(true);
    const parsed = JSON.parse(io.stdout()) as Record<string, Record<string, unknown>>;
    expect(Object.keys(parsed)).toEqual(SCHEMA_REGISTRY.map((entry) => entry.name));
    expect(io.stderr()).toBe("");
  });

  test("gives every schema a stable $id, title, description and the 2020-12 dialect", async () => {
    const io = captureOutput(await tempDir());

    await run(["schema", "export"], io.context);

    const parsed = JSON.parse(io.stdout()) as Record<string, Record<string, unknown>>;
    SCHEMA_REGISTRY.forEach((entry, index) => {
      const schema = parsed[entry.name];
      expect(schema?.["$schema"]).toBe("https://json-schema.org/draft/2020-12/schema");
      expect(schema?.["$id"]).toBe(
        `https://continuum.dev/schemas/v1/${KEBAB_NAMES[index] ?? ""}.schema.json`,
      );
      expect(schema?.["title"]).toBe(entry.name);
      expect(schema?.["description"]).toBe(entry.description);
    });
  });

  test("is byte-identical across runs", async () => {
    const dir = await tempDir();
    const first = captureOutput(dir);
    const second = captureOutput(dir);

    await run(["schema", "export"], first.context);
    await run(["schema", "export"], second.context);

    expect(second.stdout()).toBe(first.stdout());
  });

  test("with --out writes one <kebab-name>.schema.json per schema, matching stdout", async () => {
    const dir = await tempDir();
    const out = captureOutput(dir);
    const files = captureOutput(dir);
    await run(["schema", "export"], out.context);

    const exitCode = await run(["schema", "export", "--out", "schemas"], files.context);

    expect(exitCode).toBe(0);
    const written = (await readdir(join(dir, "schemas"))).sort();
    expect(written).toEqual(KEBAB_NAMES.map((name) => `${name}.schema.json`).sort());
    const all = JSON.parse(out.stdout()) as Record<string, unknown>;
    const contract = await readFile(join(dir, "schemas", "contract.schema.json"), "utf8");
    expect(contract).toBe(`${JSON.stringify(all["Contract"], null, 2)}\n`);
  });

  test("rejects an --out folder outside the current folder with exit 3 and writes nothing", async () => {
    const dir = await tempDir();
    const outside = await tempDir();
    const io = captureOutput(dir);

    const exitCode = await run(["schema", "export", "--out", outside], io.context);

    expect(exitCode).toBe(3);
    expect(io.stderr()).toContain("continuum:");
    expect(await readdir(outside)).toEqual([]);
  });

  test("rejects an --out folder reached through a symlink with exit 3", async () => {
    const dir = await tempDir();
    const outside = await tempDir();
    await mkdir(join(dir, "real"));
    await symlink(outside, join(dir, "link"));
    const io = captureOutput(dir);

    const exitCode = await run(["schema", "export", "--out", "link"], io.context);

    expect(exitCode).toBe(3);
    expect(await readdir(outside)).toEqual([]);
  });

  test("rejects an unknown option with exit 3", async () => {
    const io = captureOutput(await tempDir());

    const exitCode = await run(["schema", "export", "--bogus"], io.context);

    expect(exitCode).toBe(3);
  });

  test("--help says --out must be inside the current directory", async () => {
    const io = captureOutput(await tempDir());

    const exitCode = await run(["schema", "export", "--help"], io.context);

    expect(exitCode).toBe(0);
    const help = io.stdout().replace(/\s+/g, " ");
    expect(help).toContain("inside the current directory");
    expect(help).toContain("--json");
  });

  test("--json without --out still prints the bare schema object", async () => {
    const dir = await tempDir();
    const plain = captureOutput(dir);
    const json = captureOutput(dir);
    await run(["schema", "export"], plain.context);

    const exitCode = await run(["schema", "export", "--json"], json.context);

    expect(exitCode).toBe(0);
    expect(json.stdout()).toBe(plain.stdout());
  });

  test("--json with --out reports the written files in an envelope", async () => {
    const dir = await tempDir();
    const io = captureOutput(dir);

    const exitCode = await run(["schema", "export", "--out", "schemas", "--json"], io.context);

    expect(exitCode).toBe(0);
    const envelope = JSON.parse(io.stdout()) as {
      ok: boolean;
      data: { written: string[] };
      errors: unknown[];
    };
    expect(envelope.ok).toBe(true);
    expect(envelope.errors).toEqual([]);
    expect(envelope.data.written).toEqual(KEBAB_NAMES.map((name) => `schemas/${name}.schema.json`));
    expect(io.stdout().endsWith("}\n")).toBe(true);
  });

  test("--json reports an unsafe --out as an envelope on stdout with exit 3", async () => {
    const dir = await tempDir();
    const outside = await tempDir();
    const io = captureOutput(dir);

    const exitCode = await run(["schema", "export", "--out", outside, "--json"], io.context);

    expect(exitCode).toBe(3);
    const envelope = JSON.parse(io.stdout()) as {
      ok: boolean;
      data: unknown;
      errors: { rule: string }[];
    };
    expect(envelope.ok).toBe(false);
    expect(envelope.data).toBeNull();
    expect(envelope.errors[0]?.rule).toBe("usage/unsafe-out");
    expect(io.stderr()).toBe("");
    expect(await readdir(outside)).toEqual([]);
  });
});
