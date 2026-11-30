import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { collectSkillFiles, embedSkills, render } from "../../scripts/embed-skills.ts";
import { FIXTURE_SKILLS_DIR } from "../adapters/fixture-skills.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const GENERATED = join(REPO_ROOT, "src", "embedded", "skills.generated.ts");
const ENTRY_LINE = /^ {2}("(?:[^"\\]|\\.)*"): ("(?:[^"\\]|\\.)*"),$/;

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

/** Decodes the entries of a rendered module without evaluating it. */
function entriesOf(source: string): [string, string][] {
  return source.split("\n").flatMap((line) => {
    const match = ENTRY_LINE.exec(line);
    return match === null
      ? []
      : [[JSON.parse(match[1] ?? "") as string, JSON.parse(match[2] ?? "") as string]];
  });
}

describe("render", () => {
  test("sorts entries by path whatever the input order", () => {
    // Arrange
    const files = [
      { path: "b/SKILL.md", text: "b" },
      { path: "a/references/z.md", text: "z" },
      { path: "a/SKILL.md", text: "a" },
    ];

    // Act
    const keys = entriesOf(render(files)).map(([key]) => key);

    // Assert
    expect(keys).toEqual(["a/SKILL.md", "a/references/z.md", "b/SKILL.md"]);
  });

  test("is byte-identical across runs and independent of input order", () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR);

    expect(render([...files].reverse())).toBe(render(files));
  });

  test("round-trips awkward text byte for byte through JSON.stringify", () => {
    // Arrange: backticks, ${…}, quotes, backslashes, Vietnamese, CRLF, emoji, no final newline
    const text = "a `b` ${c} \"d\" 'e' \\n \\\\ Tiếng Việt\r\n😀 end";

    // Act
    const entries = entriesOf(render([{ path: "s/SKILL.md", text }]));

    // Assert
    expect(entries).toEqual([["s/SKILL.md", text]]);
  });

  test("renders an empty skills folder as an empty object", () => {
    expect(render([])).toContain("export const SKILLS: Readonly<Record<string, string>> = {};");
  });
});

describe("collectSkillFiles", () => {
  test("returns every file under each skill folder with `/` paths, sorted", () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => f.path);

    expect(files).toEqual([
      "continuum-ba/SKILL.md",
      "continuum-ba/references/steps.md",
      "continuum-elicit/SKILL.md",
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
  test("writes the rendered module, and writes nothing when a file is not UTF-8", () => {
    // Arrange
    const dir = tempDir();
    const out = join(dir, "out", "skills.generated.ts");
    put(dir, "skills/s/SKILL.md", "hello");

    // Act
    embedSkills(join(dir, "skills"), out);

    // Assert
    expect(readFileSync(out, "utf8")).toBe(render([{ path: "s/SKILL.md", text: "hello" }]));
    put(dir, "skills/t/SKILL.md", Uint8Array.from([0xc3, 0x28]));
    const before = readFileSync(out, "utf8");
    expect(() => {
      embedSkills(join(dir, "skills"), out);
    }).toThrow();
    expect(readFileSync(out, "utf8")).toBe(before);
  });
});

describe("skills.generated.ts", () => {
  test("equals a fresh embed-skills run over skills/ (drift check)", () => {
    // Arrange
    const fresh = render(collectSkillFiles(join(REPO_ROOT, "skills")));

    // Act
    const committed = readFileSync(GENERATED, "utf8");

    // Assert
    expect(committed).toBe(fresh);
  });
});
