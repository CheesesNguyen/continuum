import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { afterEach, beforeEach, describe, expect, test } from "vitest";
import { z } from "zod";
import { writeFileAtomic } from "../../src/io/atomic-write.ts";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml, readYamlFile, stringifyYaml } from "../../src/io/yaml.ts";

const FILE = "contract.yaml";
const Anything = z.unknown();
const Ac = z.strictObject({ id: z.string(), trigger: z.string().min(1) });
const Requirement = z.strictObject({
  id: z.string(),
  story: z.strictObject({ who: z.string(), why: z.string() }).optional(),
  acceptanceCriteria: z.array(Ac),
});
const Contract = z.strictObject({ requirements: z.array(Requirement) });

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

describe("loadYaml — safe parsing", () => {
  test("returns the parsed value when the document is valid", () => {
    // Arrange
    const text = "requirements:\n  - id: REQ-001\n    acceptanceCriteria: []\n";

    // Act
    const result = loadYaml(text, Contract, FILE);

    // Assert
    expect(result).toEqual({
      ok: true,
      value: { requirements: [{ id: "REQ-001", acceptanceCriteria: [] }] },
    });
  });

  test("reports a syntax error with the parser's line and column", () => {
    const text = "a:\n  b: 1\n c: 2\n";

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors[0]).toMatchObject({
      file: FILE,
      line: 3,
      column: 1,
      path: "",
      code: "yaml-syntax",
    });
  });

  test("rejects a duplicate key and points at the second occurrence", () => {
    const text = "id: REQ-001\ntitle: x\nid: REQ-002\n";

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 3, column: 1, code: "yaml-duplicate-key" });
  });

  test.each([
    ["a language-specific tag", "a: !!js/function 'return 1'\n"],
    ["a local custom tag", "a: !foo x\n"],
    ["a YAML 1.1 set tag", "a: !!set { x }\n"],
  ])("rejects %s as unsafe", (_label, text) => {
    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors[0]).toMatchObject({ line: 1, column: 4, code: "yaml-unsafe" });
  });

  test("rejects an alias bomb as unsafe", () => {
    const text = [
      "a: &a [x, x, x, x, x, x, x, x, x]",
      "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]",
      "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]",
      "d: &d [*c, *c, *c, *c, *c, *c, *c, *c, *c]",
      "",
    ].join("\n");

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]?.code).toBe("yaml-unsafe");
    expect(errors[0]?.message).toMatch(/alias/i);
  });

  test("rejects an alias to an undefined anchor without throwing", () => {
    const errors = errorsOf(loadYaml("a: &x 1\nb: *y\n", Anything, FILE));

    expect(errors[0]?.code).toBe("yaml-syntax");
  });

  test("rejects multi-document input", () => {
    const errors = errorsOf(loadYaml("a: 1\n---\nb: 2\n", Anything, FILE));

    expect(errors[0]).toMatchObject({ line: 2, column: 1, code: "yaml-syntax" });
    expect(errors[0]?.message).toMatch(/multiple documents/i);
  });

  test("accepts a single document that starts with a document marker", () => {
    expect(loadYaml("---\na: 1\n", Anything, FILE)).toEqual({ ok: true, value: { a: 1 } });
  });

  test("rejects a non-string mapping key", () => {
    const errors = errorsOf(loadYaml("? [a, b]\n: 1\n", Anything, FILE));

    expect(errors[0]?.code).toBe("yaml-syntax");
  });

  test("keeps yes, no, on, off and dates as strings (YAML 1.2 core schema)", () => {
    const text = "a: yes\nb: no\nc: on\nd: off\ne: 2026-11-29\nf: true\ng: 012\n";

    const result = loadYaml(text, Anything, FILE);

    expect(result).toEqual({
      ok: true,
      value: { a: "yes", b: "no", c: "on", d: "off", e: "2026-11-29", f: true, g: 12 },
    });
  });

  test("treats an unknown directive as a syntax error", () => {
    const errors = errorsOf(loadYaml("%FOO bar\n---\na: 1\n", Anything, FILE));

    expect(errors[0]).toMatchObject({ line: 1, column: 1, code: "yaml-syntax" });
  });
});

describe("loadYaml — schema errors mapped to YAML nodes", () => {
  const TEXT = [
    "requirements:", // 1
    "  - id: REQ-001", // 2
    "    acceptanceCriteria:", // 3
    "      - id: REQ-001.AC-01", // 4
    "        trigger: the user clicks Search", // 5
    "  - id: REQ-002", // 6
    "    story:", // 7
    "      who: a guest", // 8
    "    acceptanceCriteria:", // 9
    "      - id: REQ-002.AC-01", // 10
    "        trigger: 42", // 11
    "",
  ].join("\n");

  test("maps an error at a nested array path to the line of that value", () => {
    // Act
    const errors = errorsOf(loadYaml(TEXT, Contract, FILE));

    // Assert
    const trigger = errors.find((e) => e.path === "requirements[1].acceptanceCriteria[0].trigger");
    expect(trigger).toMatchObject({ file: FILE, line: 11, column: 18, code: "schema" });
    expect(trigger?.message).toMatch(/expected string/);
  });

  test("points a missing key at its nearest existing parent", () => {
    const errors = errorsOf(loadYaml(TEXT, Contract, FILE));

    expect(errors).toContainEqual(
      expect.objectContaining({ path: "requirements[1].story.why", line: 7, column: 5 }),
    );
  });

  test("points each unrecognised key at that key", () => {
    const text = "requirements: []\nextra: 1\nother: 2\n";

    const errors = errorsOf(loadYaml(text, Contract, FILE));

    expect(errors.map((e) => [e.path, e.line, e.column])).toEqual([
      ["extra", 2, 1],
      ["other", 3, 1],
    ]);
  });

  test("reports an empty document against the root", () => {
    const errors = errorsOf(loadYaml("", Contract, FILE));

    expect(errors).toEqual([expect.objectContaining({ path: "", line: 1, column: 1 })]);
  });

  test("returns errors sorted by line, column and path, the same on every run", () => {
    const text = "zeta: 1\nrequirements:\n  - id: 7\n    acceptanceCriteria: x\nalpha: 2\n";

    const first = errorsOf(loadYaml(text, Contract, FILE));
    const second = errorsOf(loadYaml(text, Contract, FILE));

    expect(first.map((e) => `${String(e.line)}:${String(e.column)} ${e.path}`)).toEqual([
      "1:1 zeta",
      "3:9 requirements[0].id",
      "4:25 requirements[0].acceptanceCriteria",
      "5:1 alpha",
    ]);
    expect(second).toEqual(first);
  });
});

const SAMPLE = {
  feature: { id: "danh-ba", title: "Tìm kiếm danh bạ nhân viên" },
  requirements: [
    {
      id: "REQ-001",
      story: {
        who: "người dùng đã đăng nhập",
        what: "tìm đồng nghiệp theo tên: họ, tên đệm",
        why: "liên hệ nhanh",
      },
      notes: "Dòng một\nDòng hai có dấu: ắ ằ ẳ ẵ ặ\n",
      trailing: "giữ khoảng trắng  \nở cuối",
      leading: "  thụt đầu dòng",
      tricky: ["yes", "no", "null", "~", "123", "1.5", "- a", "a #b", "", "'q'", '"dq"'],
      numbers: [0, -1, 2.5],
      flags: [true, false, null],
      empty: { list: [], map: {} },
    },
  ],
};

describe("stringifyYaml", () => {
  test("writes block style with a 2-space indent and keys in input order", () => {
    const text = stringifyYaml({ b: 1, a: { c: [1, 2] } });

    expect(text).toBe("b: 1\na:\n  c:\n    - 1\n    - 2\n");
  });

  test("never folds long lines", () => {
    const long = "từ ".repeat(80).trim();

    expect(stringifyYaml({ long })).toBe(`long: ${long}\n`);
  });

  test("quotes strings only when needed", () => {
    expect(stringifyYaml({ plain: "hello world", special: "yes", colon: "a: b" })).toBe(
      'plain: hello world\nspecial: yes\ncolon: "a: b"\n',
    );
  });

  test("is stable: stringify(parse(stringify(x))) is byte-identical", () => {
    const once = stringifyYaml(SAMPLE);

    const twice = stringifyYaml(parse(once));

    expect(twice).toBe(once);
  });

  test("round-trips Vietnamese text with diacritics unchanged", () => {
    const result = loadYaml(stringifyYaml(SAMPLE), Anything, FILE);

    expect(result).toEqual({ ok: true, value: SAMPLE });
  });

  test("does not mutate the input value", () => {
    const value = { b: [{ x: 1 }], a: "z" };
    const snapshot = JSON.stringify(value);

    stringifyYaml(value);

    expect(JSON.stringify(value)).toBe(snapshot);
  });
});

describe("readYamlFile", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "continuum-yaml-"));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test("reads UTF-8 from disk and labels errors with the path", async () => {
    // Arrange
    const path = join(dir, "contract.yaml");
    await writeFileAtomic(path, stringifyYaml(SAMPLE));
    const bad = join(dir, "bad.yaml");
    await writeFileAtomic(bad, "a: 1\na: 2\n");

    // Act
    const good = await readYamlFile(path, Anything);
    const failed = await readYamlFile(bad, Anything);

    // Assert
    expect(good).toEqual({ ok: true, value: SAMPLE });
    expect(errorsOf(failed)[0]).toMatchObject({ file: bad, code: "yaml-duplicate-key" });
  });

  test("returns a single file-missing error instead of throwing", async () => {
    const path = join(dir, "nope", "contract.yaml");

    const result = await readYamlFile(path, Anything);

    expect(errorsOf(result)).toEqual([
      { file: path, line: 1, column: 1, path: "", message: "file not found", code: "file-missing" },
    ]);
  });

  test("rethrows I/O failures that are not a missing file", async () => {
    await expect(readYamlFile(dir, Anything)).rejects.toThrow();
  });
});
