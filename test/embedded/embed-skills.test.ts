import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { collectSkillFiles, embedSkills, render } from "../../scripts/embed-skills.ts";
import { FIXTURE_SKILLS_DIR } from "../adapters/fixture-skills.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const GENERATED = join(REPO_ROOT, "src", "embedded", "skills.generated.ts");

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "continuum-embed-"));
  temps.push(dir);
  return dir;
}

function put(root: string, path: string, content: string | Uint8Array): void {
  const full = join(root, ...path.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** Decodes a rendered module by importing it, so Prettier's quoting and wrapping do not matter. */
async function entriesOf(source: string): Promise<[string, string][]> {
  const file = join(tempDir(), "skills.generated.ts");
  writeFileSync(file, source, "utf8");
  const mod = (await import(pathToFileURL(file).href)) as { SKILLS: Record<string, string> };
  return Object.entries(mod.SKILLS);
}

describe("render", () => {
  test("sorts entries by path whatever the input order", async () => {
    // Arrange
    const files = [
      { path: "b/SKILL.md", text: "b" },
      { path: "a/references/z.md", text: "z" },
      { path: "a/SKILL.md", text: "a" },
    ];

    // Act
    const keys = (await entriesOf(await render(files))).map(([key]) => key);

    // Assert
    expect(keys).toEqual(["a/SKILL.md", "a/references/z.md", "b/SKILL.md"]);
  });

  test("is byte-identical across runs and independent of input order", async () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR);

    expect(await render([...files].reverse())).toBe(await render(files));
  });

  test("round-trips awkward text byte for byte through the formatted module", async () => {
    // Arrange: backticks, ${…}, quotes, backslashes, Vietnamese, CRLF, emoji, no final newline
    const text = "a `b` ${c} \"d\" 'e' \\n \\\\ Tiếng Việt\r\n😀 end";

    // Act
    const entries = await entriesOf(await render([{ path: "s/SKILL.md", text }]));

    // Assert
    expect(entries).toEqual([["s/SKILL.md", text]]);
  });

  test("renders an empty skills folder as an empty object", async () => {
    expect(await render([])).toContain(
      "export const SKILLS: Readonly<Record<string, string>> = {};",
    );
  });
});

describe("collectSkillFiles", () => {
  test("returns every file under each skill folder with `/` paths, sorted", () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => f.path);

    expect(files).toEqual([
      "continuum-ba/SKILL.md",
      "continuum-ba/references/answering-from-code.md",
      "continuum-ba/references/git-plans.md",
      "continuum-ba/references/language.md",
      "continuum-ba/references/review-plans.md",
      "continuum-ba/references/slot-brief.md",
      "continuum-ba/references/steps.md",
      "continuum-decompose/SKILL.md",
      "continuum-decompose/references/contract-format.md",
      "continuum-decompose/references/ears.md",
      "continuum-decompose/references/restructuring.md",
      "continuum-decompose/references/self-review.md",
      "continuum-elicit/SKILL.md",
      "continuum-elicit/references/contract-format.md",
      "continuum-elicit/references/recording.md",
      "continuum-elicit/references/taxonomy.md",
      "continuum-resolve-review/SKILL.md",
      "continuum-resolve-review/references/comment-to-decision.md",
      "continuum-resolve-review/references/decision-format.md",
    ]);
  });

  test("returns nothing for an empty folder and for a missing one", () => {
    const dir = tempDir();

    expect(collectSkillFiles(dir)).toEqual([]);
    expect(collectSkillFiles(join(dir, "absent"))).toEqual([]);
  });

  test("ignores files directly in skills/ such as a README", () => {
    const dir = tempDir();
    put(dir, "README.md", "# about");
    put(dir, "s/SKILL.md", "x");

    expect(collectSkillFiles(dir).map((f) => f.path)).toEqual(["s/SKILL.md"]);
  });

  test("fails on invalid UTF-8, naming the file", () => {
    const dir = tempDir();
    put(dir, "s/SKILL.md", Uint8Array.from([0x61, 0xff, 0xfe, 0x62]));

    expect(() => collectSkillFiles(dir)).toThrow(/s\/SKILL\.md/);
  });
});

describe("embedSkills", () => {
  test("writes the rendered module, and writes nothing when a file is not UTF-8", async () => {
    // Arrange
    const dir = tempDir();
    const out = join(dir, "out", "skills.generated.ts");
    put(dir, "skills/s/SKILL.md", "hello");

    // Act
    await embedSkills(join(dir, "skills"), out);

    // Assert
    expect(readFileSync(out, "utf8")).toBe(
      await render([{ path: "s/SKILL.md", text: "hello" }], out),
    );
    put(dir, "skills/t/SKILL.md", Uint8Array.from([0xc3, 0x28]));
    const before = readFileSync(out, "utf8");
    await expect(embedSkills(join(dir, "skills"), out)).rejects.toThrow();
    expect(readFileSync(out, "utf8")).toBe(before);
  });
});

describe("skills.generated.ts", () => {
  test("equals a fresh embed-skills run over skills/ (drift check)", async () => {
    // Arrange
    const fresh = await render(collectSkillFiles(join(REPO_ROOT, "skills")));

    // Act
    const committed = readFileSync(GENERATED, "utf8");

    // Assert
    expect(committed).toBe(fresh);
  });

  test("decodes to every SKILL.md and reference file exactly", async () => {
    // Arrange
    const files = collectSkillFiles(join(REPO_ROOT, "skills"));

    // Act
    const decoded = Object.fromEntries(await entriesOf(readFileSync(GENERATED, "utf8")));

    // Assert
    expect(Object.keys(decoded)).toEqual(files.map((f) => f.path));
    for (const file of files) expect(decoded[file.path]).toBe(file.text);
  });

  test("is Prettier-formatted: formatting it again changes nothing", async () => {
    const text = readFileSync(GENERATED, "utf8");

    expect(await render(collectSkillFiles(join(REPO_ROOT, "skills")))).toBe(text);
  });
});
