import { describe, expect, test } from "vitest";
import { z } from "zod";
import type { LoadResult } from "../../src/io/yaml.ts";
import { loadYaml, MAX_YAML_DEPTH } from "../../src/io/yaml.ts";
import { withOverflowGuard } from "../../src/io/yaml-guards.ts";

const FILE = "contract.yaml";
const Anything = z.unknown();

function errorsOf<T>(result: LoadResult<T>) {
  if (result.ok) throw new Error("expected a failed load");
  return result.errors;
}

const flow = (depth: number) => `${"[".repeat(depth)}${"]".repeat(depth)}\n`;

function blockMaps(depth: number): string {
  const lines = Array.from({ length: depth }, (_, i) => `${"  ".repeat(i)}k${String(i + 1)}:`);
  return `${lines.join("\n")} leaf\n`;
}

describe("loadYaml — keys that collide after Unicode NFC normalisation", () => {
  test("rejects an NFD key that equals an earlier NFC key, at the second key", () => {
    // Arrange: "tên" written precomposed (NFC), then with a combining accent (NFD)
    const text = "t\u00EAn: a\nte\u0302n: b\n";

    // Act
    const errors = errorsOf(loadYaml(text, Anything, FILE));

    // Assert
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 2, column: 1, code: "yaml-duplicate-key" });
    expect(errors[0]?.message).toMatch(/NFC/);
  });

  test("checks nested maps too", () => {
    const text = "outer:\n  inner:\n    caf\u00E9: 1\n    cafe\u0301: 2\n";

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors[0]).toMatchObject({ line: 4, column: 5, code: "yaml-duplicate-key" });
  });

  test("allows the same key in different maps", () => {
    const text = "a:\n  t\u00EAn: 1\nb:\n  te\u0302n: 2\n";

    expect(loadYaml(text, Anything, FILE).ok).toBe(true);
  });
});

describe("loadYaml — nesting depth limit", () => {
  test("exports a limit of 64 levels", () => {
    expect(MAX_YAML_DEPTH).toBe(64);
  });

  test("accepts exactly the maximum depth", () => {
    expect(loadYaml(flow(MAX_YAML_DEPTH), Anything, FILE).ok).toBe(true);
    expect(loadYaml(blockMaps(MAX_YAML_DEPTH), Anything, FILE).ok).toBe(true);
  });

  test("rejects flow nesting one level too deep at the first node beyond the limit", () => {
    const errors = errorsOf(loadYaml(flow(MAX_YAML_DEPTH + 1), Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 1, column: MAX_YAML_DEPTH + 1, code: "yaml-unsafe" });
    expect(errors[0]?.message).toMatch(/64/);
  });

  test("rejects block nesting one level too deep at the first node beyond the limit", () => {
    const errors = errorsOf(loadYaml(blockMaps(MAX_YAML_DEPTH + 1), Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({
      line: MAX_YAML_DEPTH + 1,
      column: 2 * MAX_YAML_DEPTH + 1,
      code: "yaml-unsafe",
    });
  });

  test.each([2_000, 100_000])("rejects %i levels of flow nesting without throwing", (depth) => {
    const errors = errorsOf(loadYaml(flow(depth), Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 1, column: 65, code: "yaml-unsafe" });
  });

  test("rejects 2000 levels of block nesting without throwing", () => {
    const errors = errorsOf(loadYaml(blockMaps(2_000), Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 65, code: "yaml-unsafe" });
  });

  test("rejects nesting that only exceeds the limit through an alias, at the alias", () => {
    const half = 40;
    const text = `a: &a ${flow(half).trim()}\nb: ${"[".repeat(half)}*a${"]".repeat(half)}\n`;

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 2, column: half + 4, code: "yaml-unsafe" });
  });

  test("rejects an alias that refers to its own collection", () => {
    const errors = errorsOf(loadYaml("a: &a [*a]\n", Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 1, column: 8, code: "yaml-unsafe" });
  });

  test("reports an alias to an undefined anchor at the alias", () => {
    const errors = errorsOf(loadYaml("a: &x 1\nb: *y\n", Anything, FILE));

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ line: 2, column: 4, code: "yaml-syntax" });
  });

  test("still loads ordinary aliases", () => {
    const text = "base: &b { x: 1 }\ncopy: *b\n";

    expect(loadYaml(text, Anything, FILE)).toEqual({
      ok: true,
      value: { base: { x: 1 }, copy: { x: 1 } },
    });
  });
});

describe("withOverflowGuard", () => {
  test("turns a stack overflow into a yaml-unsafe error at 1:1", () => {
    // Arrange
    const overflow = (): LoadResult<never> => {
      throw new RangeError("Maximum call stack size exceeded");
    };

    // Act
    const errors = errorsOf(withOverflowGuard(FILE, overflow));

    // Assert
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ file: FILE, line: 1, column: 1, path: "" });
    expect(errors[0]?.code).toBe("yaml-unsafe");
    expect(errors[0]?.message).toMatch(/too deeply nested/);
  });

  test("rethrows errors that are not a stack overflow", () => {
    const bug = (): LoadResult<never> => {
      throw new TypeError("bug");
    };

    expect(() => withOverflowGuard(FILE, bug)).toThrow("bug");
  });

  test("passes a result through unchanged", () => {
    expect(withOverflowGuard(FILE, () => ({ ok: true, value: 1 }))).toEqual({ ok: true, value: 1 });
  });
});

describe("loadYaml — numbers outside the value domain", () => {
  test.each(["9007199254740993", "-9007199254740993", "0x20000000000001", "0o400000000000000001"])(
    "rejects the integer %s outside the safe range",
    (literal) => {
      const errors = errorsOf(loadYaml(`n: ${literal}\n`, Anything, FILE));

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ line: 1, column: 4, code: "yaml-unsafe" });
      expect(errors[0]?.message).toMatch(/safe integer/);
    },
  );

  test("accepts the largest safe integers", () => {
    const text = "max: 9007199254740991\nmin: -9007199254740991\n";

    expect(loadYaml(text, Anything, FILE)).toEqual({
      ok: true,
      value: { max: Number.MAX_SAFE_INTEGER, min: Number.MIN_SAFE_INTEGER },
    });
  });

  test.each([".nan", ".NaN", ".inf", "+.Inf", "-.inf", "1e400"])(
    "rejects the non-finite number %s",
    (literal) => {
      const errors = errorsOf(loadYaml(`list:\n  - ${literal}\n`, Anything, FILE));

      expect(errors).toHaveLength(1);
      expect(errors[0]).toMatchObject({ line: 2, column: 5, code: "yaml-unsafe" });
      expect(errors[0]?.message).toMatch(/finite/);
    },
  );

  test("keeps quoted non-finite and large-number text as strings", () => {
    const text = "a: '.nan'\nb: \"9007199254740993\"\n";

    expect(loadYaml(text, Anything, FILE)).toEqual({
      ok: true,
      value: { a: ".nan", b: "9007199254740993" },
    });
  });

  test("reports every problem in one pass, sorted by position", () => {
    const text = "a: .nan\nt\u00EAn: 1\nte\u0302n: 9007199254740993\n";

    const errors = errorsOf(loadYaml(text, Anything, FILE));

    expect(errors.map((e) => [e.line, e.column, e.code])).toEqual([
      [1, 4, "yaml-unsafe"],
      [3, 1, "yaml-duplicate-key"],
      [3, 7, "yaml-unsafe"],
    ]);
  });
});
