import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { findDenylistHits, isBinary, run } from "../../scripts/check-anonymised.ts";

// Synthetic terms only: this test must never read or contain the real denylist.
const TERM = "Ngân Hàng Ví Dụ";
const OTHER = "Công Ty Mẫu";

function file(text: string, path = "a.yaml") {
  return { path, text };
}

describe("findDenylistHits", () => {
  test("reports the 1-based line of a term on one line", () => {
    // Arrange
    const files = [file(`one\ntwo ${TERM} three\n`)];

    // Act
    const hits = findDenylistHits(files, [TERM]);

    // Assert
    expect(hits).toEqual([{ path: "a.yaml", line: 2, termIndex: 0 }]);
  });

  test("returns only path, line and termIndex, never the term or the text", () => {
    // Act
    const hits = findDenylistHits([file(TERM)], [TERM]);

    // Assert
    expect(Object.keys(hits[0] ?? {}).sort()).toEqual(["line", "path", "termIndex"]);
  });

  test.each([
    ["upper case", "NGÂN HÀNG VÍ DỤ"],
    ["diacritics stripped", "ngan hang vi du"],
    ["mixed case, diacritics stripped", "Ngan Hang Vi Du"],
    ["decomposed (NFD) text", TERM.normalize("NFD")],
  ])("matches a term written with %s", (_name, text) => {
    // Act
    const hits = findDenylistHits([file(`x: ${text}`)], [TERM]);

    // Assert
    expect(hits).toEqual([{ path: "a.yaml", line: 1, termIndex: 0 }]);
  });

  test("matches a term without diacritics against text with diacritics", () => {
    // Act
    const hits = findDenylistHits([file(`x: ${TERM}`)], ["ngan hang vi du"]);

    // Assert
    expect(hits).toHaveLength(1);
  });

  test("treats đ and Đ as d on both sides", () => {
    // Act
    const hits = findDenylistHits(
      [file("x: do van mau"), file("x: ĐỖ VĂN MẪU", "b.yaml")],
      ["Đỗ Văn Mẫu"],
    );

    // Assert
    expect(hits.map((hit) => hit.path)).toEqual(["a.yaml", "b.yaml"]);
  });

  test("finds a name wrapped across folded YAML lines and reports the line where it starts", () => {
    // Arrange
    const text = ["title: >-", "  Ngân Hàng", "  Ví Dụ", "other: x"].join("\n");

    // Act
    const hits = findDenylistHits([file(text)], [TERM]);

    // Assert
    expect(hits).toEqual([{ path: "a.yaml", line: 2, termIndex: 0 }]);
  });

  test("finds a wrapped name with CRLF line ends", () => {
    // Act
    const hits = findDenylistHits([file("a\r\nNgân Hàng\r\n    Ví Dụ\r\n")], [TERM]);

    // Assert
    expect(hits).toEqual([{ path: "a.yaml", line: 2, termIndex: 0 }]);
  });

  test("finds a name with double spaces, tabs and a non-breaking space", () => {
    // Act
    const hits = findDenylistHits([file("Ngân  Hàng\tVí  Dụ")], [TERM]);

    // Assert
    expect(hits).toHaveLength(1);
  });

  test("finds a wrapped name that only matches once diacritics are stripped", () => {
    // Arrange
    const text = "Đỗ Ví Dụ\n\nngan\n   hang vi du\n";

    // Act
    const hits = findDenylistHits([file(text)], [TERM]);

    // Assert
    expect(hits).toEqual([{ path: "a.yaml", line: 3, termIndex: 0 }]);
  });

  test("collapses whitespace inside the denylist term too", () => {
    // Act
    const hits = findDenylistHits([file(`x: ${TERM}`)], ["Ngân   Hàng  Ví Dụ"]);

    // Assert
    expect(hits).toHaveLength(1);
  });

  test("reports each line that holds the term, once per line", () => {
    // Arrange
    const text = `${TERM} and ${TERM}\nclean\n${TERM}\n`;

    // Act
    const hits = findDenylistHits([file(text)], [TERM]);

    // Assert
    expect(hits.map((hit) => hit.line)).toEqual([1, 3]);
  });

  test("keeps terms and files apart in the result", () => {
    // Arrange
    const files = [file("nothing here", "a.yaml"), file(`${TERM}\nfoo ${OTHER}`, "b.yaml")];

    // Act
    const hits = findDenylistHits(files, ["unused", TERM, OTHER]);

    // Assert
    expect(hits).toEqual([
      { path: "b.yaml", line: 1, termIndex: 1 },
      { path: "b.yaml", line: 2, termIndex: 2 },
    ]);
  });

  test("finds nothing for a partial name or an unrelated file", () => {
    // Act
    const hits = findDenylistHits([file("Ngân Hàng Ví"), file("hello", "b.yaml")], [TERM]);

    // Assert
    expect(hits).toEqual([]);
  });

  test("ignores blank terms instead of matching everywhere", () => {
    // Act
    const hits = findDenylistHits([file("anything at all")], ["", "   "]);

    // Assert
    expect(hits).toEqual([]);
  });
});

describe("isBinary", () => {
  test("is true when the content holds a NUL byte", () => {
    expect(isBinary(Buffer.from([0x61, 0x00, 0x62]))).toBe(true);
  });

  test("is false for text", () => {
    expect(isBinary(Buffer.from(TERM))).toBe(false);
  });
});

describe("run", () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "anon-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function denylist(lines: readonly string[]): Record<string, string> {
    const path = join(dir, "denylist.txt");
    writeFileSync(path, lines.join("\n"));
    return { CONTINUUM_DENYLIST: path };
  }

  function source(name: string, content: string | Buffer): string {
    const path = join(dir, "src", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    return path;
  }

  test("exits 2 with a usage message when no path is given", () => {
    // Act
    const result = run([], denylist([TERM]));

    // Assert
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Usage");
    expect(result.stdout).toBe("");
  });

  test("exits 2 when the denylist file is missing", () => {
    // Act
    const result = run([dir], { CONTINUUM_DENYLIST: join(dir, "missing.txt") });

    // Assert
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Denylist not found");
  });

  test("exits 2 when the denylist has no usable terms", () => {
    // Act
    const result = run([dir], denylist(["# only a comment", "", "   "]));

    // Assert
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("no usable terms");
  });

  test("exits 2 with a plain message, not a stack trace, for a path that does not exist", () => {
    // Act
    const result = run([join(dir, "nope")], denylist([TERM]));

    // Assert
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("Path not found");
    expect(result.stderr).not.toMatch(/\n\s+at /);
    expect(result.stdout).toBe("");
  });

  test("exits 0 and says how much it checked when nothing matches", () => {
    // Arrange
    const path = source("a.yaml", "nothing to see\n");

    // Act
    const result = run([path], denylist([TERM, OTHER]));

    // Assert
    expect(result.code).toBe(0);
    expect(result.stdout).toBe("Clean: no denylist term found (terms: 2, files: 1).\n");
  });

  test("exits 1 and prints the denylist line number, never the term or the matched text", () => {
    // Arrange
    const path = source("a.yaml", `first\nsecond ${TERM}\n`);
    const env = denylist(["# group", "", TERM]);

    // Act
    const result = run([path], env);

    // Assert
    expect(result.code).toBe(1);
    expect(result.stdout).toBe(`${path}:2: denylist entry #3\n`);
    const output = (result.stdout + result.stderr).toLowerCase();
    for (const word of TERM.toLowerCase().split(" ")) expect(output).not.toContain(word);
  });

  test("finds a wrapped name through the whole run", () => {
    // Arrange
    const path = source("a.yaml", "k: >-\n  Ngân Hàng\n  Ví Dụ\n");

    // Act
    const result = run([path], denylist([TERM]));

    // Assert
    expect(result.code).toBe(1);
    expect(result.stdout).toBe(`${path}:2: denylist entry #1\n`);
  });

  test("scans directories recursively in a stable order and skips node_modules", () => {
    // Arrange
    const deep = source("z/deep/b.md", `${TERM}\n`);
    const top = source("a.md", `${OTHER}\n`);
    source("node_modules/pkg/c.md", `${TERM}\n`);

    // Act
    const result = run([join(dir, "src")], denylist([TERM, OTHER]));

    // Assert
    expect(result.code).toBe(1);
    expect(result.stdout).toBe(`${top}:1: denylist entry #2\n${deep}:1: denylist entry #1\n`);
  });

  test("skips a binary file with a note and does not count it as a hit", () => {
    // Arrange
    const path = source("blob.bin", Buffer.concat([Buffer.from(TERM), Buffer.from([0])]));

    // Act
    const result = run([path], denylist([TERM]));

    // Assert
    expect(result.code).toBe(0);
    expect(result.stderr).toBe(`Skipped binary file: ${path}\n`);
  });
});
