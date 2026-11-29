import { MAX_YAML_DEPTH } from "./limits.ts";

/** The first value that is not plain JSON, with its path from the root. */
export interface PlainJsonProblem {
  readonly path: readonly PropertyKey[];
  readonly reason: string;
}

interface Pending {
  readonly value: unknown;
  readonly path: readonly PropertyKey[];
  /** Number of collections that contain this value. */
  readonly depth: number;
}

type Kind = "leaf" | "array" | "object";

function describeObject(value: object): string | undefined {
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto === Object.prototype || proto === null) return undefined;
  const name = (value as { constructor?: { name?: unknown } }).constructor?.name;
  const label = typeof name === "string" && name !== "" ? name : "non-plain object";
  return `a ${label} instance is not a plain JSON object`;
}

/** Returns the reason a single value is not plain JSON, or its kind when it is. */
function classify(value: unknown): { kind: Kind } | { reason: string } {
  if (value === null || typeof value === "string" || typeof value === "boolean") {
    return { kind: "leaf" };
  }
  if (typeof value === "number") {
    return Number.isFinite(value)
      ? { kind: "leaf" }
      : { reason: `${String(value)} is not a finite number` };
  }
  if (value === undefined) return { reason: "undefined is not a JSON value" };
  if (typeof value !== "object") return { reason: `a ${typeof value} is not a JSON value` };
  if (Array.isArray(value)) return { kind: "array" };
  const reason = describeObject(value);
  return reason === undefined ? { kind: "object" } : { reason };
}

function childrenOf(item: Pending, kind: Kind): Pending[] {
  const depth = item.depth + 1;
  if (kind === "array") {
    const list = item.value as readonly unknown[];
    return Array.from({ length: list.length }, (_, i) => ({
      value: list[i],
      path: [...item.path, i],
      depth,
    }));
  }
  if (kind === "object") {
    return Object.entries(item.value as object)
      .filter(([, child]) => child !== undefined)
      .map(([key, child]) => ({ value: child as unknown, path: [...item.path, key], depth }));
  }
  return [];
}

/**
 * Finds the first value (in document order) outside plain JSON: non-finite numbers, `undefined`
 * (except as an object property, which JSON drops), bigint, functions, symbols, class instances,
 * or nesting deeper than `MAX_YAML_DEPTH` (which also stops cyclic values). Iterative, so deep
 * input cannot overflow the stack.
 */
export function findPlainJsonProblem(value: unknown): PlainJsonProblem | undefined {
  const stack: Pending[] = [{ value, path: [], depth: 0 }];
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const result = classify(item.value);
    if ("reason" in result) return { path: item.path, reason: result.reason };
    if (result.kind !== "leaf" && item.depth >= MAX_YAML_DEPTH) {
      const reason = `collections are nested more than ${String(MAX_YAML_DEPTH)} levels deep`;
      return { path: item.path, reason };
    }
    stack.push(...childrenOf(item, result.kind).reverse());
  }
  return undefined;
}
