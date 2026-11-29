import type { Document, LineCounter, Node } from "yaml";
import { isMap, isScalar, isSeq } from "yaml";

/** A 1-based position in a source text. */
export interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

/** A path into a parsed value, as Zod reports it. */
export type ValuePath = readonly PropertyKey[];

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

function formatSegment(segment: PropertyKey, isFirst: boolean): string {
  if (typeof segment === "number") return `[${String(segment)}]`;
  const key = String(segment);
  if (!IDENTIFIER.test(key)) return `[${JSON.stringify(key)}]`;
  return isFirst ? key : `.${key}`;
}

/** Formats a path as `requirements[2].acceptanceCriteria[0].trigger`; the root is `""`. */
export function formatPath(path: ValuePath): string {
  return path.map((segment, index) => formatSegment(segment, index === 0)).join("");
}

/** Whether a found map entry is pointed at by its value (default) or by its key. */
export type LocateTarget = "value" | "key";

interface Step {
  /** The node the next segment is looked up in. */
  readonly node: unknown;
  /** Where an error about this step points. */
  readonly offset: number;
  /** Where the key of this step starts (sequence items: the item itself). */
  readonly keyOffset: number;
}

function isEmptyScalar(node: unknown): boolean {
  return isScalar(node) && node.range?.[0] === node.range?.[1];
}

/** Scalar values are pointed at directly; collections and empty values are pointed at by key. */
function pairOffset(key: Node, value: unknown): number {
  const pointsAtValue = isScalar(value) && !isEmptyScalar(value);
  const target = pointsAtValue ? value : key;
  return target.range?.[0] ?? 0;
}

function nextStep(node: unknown, segment: PropertyKey): Step | undefined {
  if (isMap(node)) {
    const pair = node.items.find((p) => isScalar(p.key) && String(p.key.value) === String(segment));
    if (pair === undefined || !isScalar(pair.key)) return undefined;
    const keyOffset = pair.key.range?.[0] ?? 0;
    return { node: pair.value, offset: pairOffset(pair.key, pair.value), keyOffset };
  }
  if (isSeq(node) && typeof segment === "number") {
    const item: unknown = node.items[segment];
    if (!isScalar(item) && !isMap(item) && !isSeq(item)) return undefined;
    const offset = item.range?.[0] ?? 0;
    return { node: item, offset, keyOffset: offset };
  }
  return undefined;
}

/**
 * Finds where `path` lives in `doc`. When part of the path does not exist (a missing key or
 * index), the position of the nearest existing parent is returned. With `target: "key"`, a
 * path that is found in full points at its last key instead of its value.
 */
export function locatePath(
  doc: Document,
  lineCounter: LineCounter,
  path: ValuePath,
  target: LocateTarget = "value",
): SourcePosition {
  const start = doc.contents?.range?.[0] ?? 0;
  let step: Step = { node: doc.contents, offset: start, keyOffset: start };
  let isComplete = true;
  for (const segment of path) {
    const next = nextStep(step.node, segment);
    if (next === undefined) {
      isComplete = false;
      break;
    }
    step = next;
  }
  const offset = target === "key" && isComplete ? step.keyOffset : step.offset;
  return offsetToPosition(lineCounter, offset);
}

/** Converts a character offset to a 1-based line and column. */
export function offsetToPosition(lineCounter: LineCounter, offset: number): SourcePosition {
  const { line, col } = lineCounter.linePos(offset);
  return { line: Math.max(line, 1), column: Math.max(col, 1) };
}
