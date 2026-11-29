import { describe, expect, test } from "vitest";
import {
  CANONICAL_ALGORITHM,
  CanonicalizationError,
  MAX_CANONICAL_DEPTH,
  canonicalize,
} from "../../src/version/canonical.ts";

const NGUYEN_NFC = "Nguyễn";
const NGUYEN_NFD = "Nguyễn";
const NBSP = "\u00A0";
const IDEOGRAPHIC_SPACE = "\u3000";
const LINE_SEPARATOR = "\u2028";
const PARAGRAPH_SEPARATOR = "\u2029";

/** `levels` arrays nested inside each other, innermost holding `leaf`. */
function nestArrays(levels: number, leaf: unknown): unknown {
  let value: unknown = leaf;
  for (let i = 0; i < levels; i += 1) value = [value];
  return value;
}

describe("CANONICAL_ALGORITHM", () => {
  test("names the algorithm c14n-v1", () => {
    expect(CANONICAL_ALGORITHM).toBe("c14n-v1");
  });
});

describe("canonicalize — structure", () => {
  test("sorts object keys recursively and emits compact JSON", () => {
    // Arrange
    const value = { b: 1, a: { d: [3, 1], c: null } };

    // Act
    const result = canonicalize(value);

    // Assert
    expect(result).toBe('{"a":{"c":null,"d":[3,1]},"b":1}');
  });

  test("sorts keys by UTF-16 code unit order, not locale order", () => {
    const value = { é: 1, z: 2, Z: 3, "😀": 4, "｡": 5 };

    const result = canonicalize(value);

    expect(result).toBe('{"Z":3,"z":2,"é":1,"😀":4,"｡":5}');
  });

  test("serialises scalars as JSON", () => {
    expect(canonicalize(true)).toBe("true");
    expect(canonicalize(false)).toBe("false");
    expect(canonicalize(null)).toBe("null");
    expect(canonicalize(1.5)).toBe("1.5");
    expect(canonicalize(1e21)).toBe("1e+21");
    expect(canonicalize('say "hi"\\')).toBe('"say \\"hi\\"\\\\"');
  });

  test("serialises -0 as 0", () => {
    expect(canonicalize(-0)).toBe("0");
    expect(canonicalize({ n: -0 })).toBe(canonicalize({ n: 0 }));
  });

  test("omits undefined object values", () => {
    expect(canonicalize({ a: 1, b: undefined })).toBe('{"a":1}');
  });

  test("accepts objects with a null prototype", () => {
    const value = Object.assign(Object.create(null) as Record<string, unknown>, { k: "v" });

    expect(canonicalize(value)).toBe('{"k":"v"}');
  });

  test("keeps repeated (non-cyclic) references", () => {
    const shared = { x: 1 };

    expect(canonicalize({ a: shared, b: shared })).toBe('{"a":{"x":1},"b":{"x":1}}');
  });
});

describe("canonicalize — string normalisation", () => {
  test("normalises strings to NFC", () => {
    expect(canonicalize(NGUYEN_NFD)).toBe(canonicalize(NGUYEN_NFC));
    expect(canonicalize(NGUYEN_NFD)).toBe(`"${NGUYEN_NFC}"`);
  });

  test("converts CRLF and lone CR to LF", () => {
    expect(canonicalize("a\r\nb\rc")).toBe(canonicalize("a\nb\nc"));
  });

  test("strips trailing spaces and tabs on every line", () => {
    expect(canonicalize("a  \t\nb\t")).toBe(canonicalize("a\nb"));
  });

  test("removes leading and trailing blank lines but keeps indentation", () => {
    expect(canonicalize("\n \n  indented\n\n \t\n")).toBe(canonicalize("  indented"));
  });

  test("reduces a whitespace-only string to the empty string", () => {
    expect(canonicalize(" \r\n\t\n ")).toBe('""');
  });

  test("keeps interior blank lines", () => {
    expect(canonicalize("a\n\nb")).not.toBe(canonicalize("a\nb"));
    expect(canonicalize("a\n  \nb")).toBe(canonicalize("a\n\nb"));
  });

  test("strips trailing NBSP and other Unicode whitespace at line ends", () => {
    expect(canonicalize(`Ten${NBSP}`)).toBe(canonicalize("Ten"));
    expect(canonicalize(`a${IDEOGRAPHIC_SPACE}\u2009\nb\uFEFF`)).toBe(canonicalize("a\nb"));
  });

  test("keeps interior and leading NBSP", () => {
    expect(canonicalize(`a${NBSP}b`)).not.toBe(canonicalize("a b"));
    expect(canonicalize(`${NBSP}a`)).not.toBe(canonicalize("a"));
  });

  test("treats U+2028 and U+2029 as line breaks", () => {
    expect(canonicalize(`a${LINE_SEPARATOR}b${PARAGRAPH_SEPARATOR}c`)).toBe(
      canonicalize("a\nb\nc"),
    );
  });

  test("treats lines of Unicode whitespace as blank", () => {
    expect(canonicalize(`${NBSP}\nTen\n${IDEOGRAPHIC_SPACE}`)).toBe(canonicalize("Ten"));
    expect(canonicalize(`a\n${NBSP}\nb`)).toBe(canonicalize("a\n\nb"));
  });

  test("normalises object keys to NFC", () => {
    expect(canonicalize({ [NGUYEN_NFD]: 1 })).toBe(`{"${NGUYEN_NFC}":1}`);
  });
});

describe("canonicalize — rejected input", () => {
  test.each([
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["-Infinity", Number.NEGATIVE_INFINITY],
  ])("throws on %s", (_label, value) => {
    expect(() => canonicalize({ n: value })).toThrow(/non-finite number at \$\.n/);
  });

  test.each([
    ["bigint", 1n, /bigint/],
    ["Date", new Date(0), /Date/],
    ["function", () => 1, /function/],
    ["symbol", Symbol("s"), /symbol/],
    ["Map", new Map(), /Map/],
    ["top-level undefined", undefined, /undefined/],
  ])("throws a CanonicalizationError on %s", (_label, value, message) => {
    expect(() => canonicalize(value)).toThrow(CanonicalizationError);
    expect(() => canonicalize(value)).toThrow(message);
  });

  test("throws on undefined inside an array, naming the path", () => {
    expect(() => canonicalize({ list: [1, undefined] })).toThrow(/\$\.list\[1\]/);
  });

  test("throws when two keys collide after NFC normalisation", () => {
    const value = { [NGUYEN_NFC]: 1, [NGUYEN_NFD]: 2 };

    expect(() => canonicalize(value)).toThrow(CanonicalizationError);
    expect(() => canonicalize(value)).toThrow(/collide after NFC/);
  });

  test("escapes keys that are not simple identifiers in error paths", () => {
    expect(() => canonicalize({ "a.b": Number.NaN })).toThrow('at $["a.b"]');
    expect(() => canonicalize({ a: { "x y": [Number.NaN] } })).toThrow('at $.a["x y"][0]');
    expect(() => canonicalize({ tên: Number.NaN })).toThrow('at $["tên"]');
  });

  test(`accepts nesting up to MAX_CANONICAL_DEPTH (${String(MAX_CANONICAL_DEPTH)})`, () => {
    expect(MAX_CANONICAL_DEPTH).toBe(64);
    expect(canonicalize(nestArrays(MAX_CANONICAL_DEPTH, 1))).toMatch(/^\[+1\]+$/);
  });

  test("throws a CanonicalizationError with the path one level past the limit", () => {
    const tooDeep = { a: nestArrays(MAX_CANONICAL_DEPTH, 1) };

    expect(() => canonicalize(tooDeep)).toThrow(CanonicalizationError);
    expect(() => canonicalize(tooDeep)).toThrow(/nesting deeper than 64 at \$\.a(\[0\]){63}$/);
  });

  test("throws a CanonicalizationError, not a RangeError, on very deep input", () => {
    const veryDeep = nestArrays(100_000, null);

    expect(() => canonicalize(veryDeep)).toThrow(CanonicalizationError);
  });

  test("throws on a cyclic structure", () => {
    const value: Record<string, unknown> = {};
    value.self = value;

    expect(() => canonicalize(value)).toThrow(/cycle at \$\.self/);
  });
});
