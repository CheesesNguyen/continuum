import { describe, expect, test } from "vitest";
import { MAX_YAML_DEPTH } from "../../src/io/limits.ts";
import { findPlainJsonProblem } from "../../src/io/plain-json.ts";
import { stringifyYaml } from "../../src/io/yaml.ts";

class Point {
  constructor(readonly x: number) {}
}

function nested(depth: number): unknown {
  let value: unknown = "leaf";
  for (let i = 0; i < depth; i += 1) value = [value];
  return value;
}

describe("findPlainJsonProblem", () => {
  test("accepts plain JSON values, including null-prototype objects", () => {
    // Arrange
    const bare = Object.assign(Object.create(null) as object, { a: 1 });
    const value = { s: "x", n: -1.5, b: false, z: null, list: [1, { bare }], deep: nested(63) };

    // Act
    const problem = findPlainJsonProblem(value);

    // Assert
    expect(problem).toBeUndefined();
  });

  test("ignores object properties whose value is undefined, as JSON does", () => {
    expect(findPlainJsonProblem({ a: undefined, b: 1 })).toBeUndefined();
  });

  test.each([
    ["a Date", { when: new Date(0) }, ["when"], /Date/],
    ["undefined inside an array", { list: [1, undefined] }, ["list", 1], /undefined/],
    ["a hole in a sparse array", { list: new Array<unknown>(2) }, ["list", 0], /undefined/],
    ["NaN", { n: Number.NaN }, ["n"], /NaN/],
    ["Infinity", { n: [Number.POSITIVE_INFINITY] }, ["n", 0], /Infinity/],
    ["a bigint", { n: 1n }, ["n"], /bigint/],
    ["a function", { f: () => 1 }, ["f"], /function/],
    ["a symbol", { s: Symbol("x") }, ["s"], /symbol/],
    ["a class instance", { p: new Point(1) }, ["p"], /Point/],
    ["a Map", { m: new Map() }, ["m"], /Map/],
    ["undefined at the root", undefined, [], /undefined/],
  ])("reports %s with its path", (_label, value, path, reason) => {
    const problem = findPlainJsonProblem(value);

    expect(problem?.path).toEqual(path);
    expect(problem?.reason).toMatch(reason);
  });

  test("reports nesting deeper than the limit", () => {
    const problem = findPlainJsonProblem(nested(MAX_YAML_DEPTH + 1));

    expect(problem?.path).toHaveLength(MAX_YAML_DEPTH);
    expect(problem?.reason).toMatch(/64/);
  });

  test("stops on a cyclic value instead of looping", () => {
    const cycle: unknown[] = [];
    cycle.push(cycle);

    expect(findPlainJsonProblem(cycle)?.reason).toMatch(/64/);
  });

  test("reports the first problem in document order", () => {
    const value = { a: [1, new Date(0)], b: Number.NaN };

    expect(findPlainJsonProblem(value)?.path).toEqual(["a", 1]);
  });
});

describe("stringifyYaml — only plain JSON values", () => {
  test("throws a clear error naming the path and the kind of value", () => {
    expect(() => stringifyYaml({ items: [{ at: new Date(0) }] })).toThrow(/items\[0\]\.at.*Date/);
  });

  test("throws for undefined inside an array instead of writing null", () => {
    expect(() => stringifyYaml([1, undefined])).toThrow(/\[1\].*undefined/);
  });

  test("throws for a non-finite number instead of writing .nan", () => {
    expect(() => stringifyYaml({ n: Number.NaN })).toThrow(/n.*NaN/);
  });

  test("names the root when the whole value is unsupported", () => {
    expect(() => stringifyYaml(1n)).toThrow(/root.*bigint/);
  });
});
