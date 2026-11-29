import type { CST, Document, LineCounter, Pair, Scalar, YAMLMap, YAMLSeq } from "yaml";
import { CST as Cst, isAlias, isCollection, isMap, isScalar } from "yaml";
import type { LocatedError, LocatedErrorCode } from "./errors.ts";
import { MAX_YAML_DEPTH } from "./limits.ts";
import { offsetToPosition } from "./locate.ts";

const DEPTH_MESSAGE = `collections are nested more than ${String(MAX_YAML_DEPTH)} levels deep`;

interface PendingToken {
  readonly token: CST.Token;
  /** Number of collections that contain this token. */
  readonly depth: number;
}

function childTokens(token: CST.Token): CST.Token[] {
  if (token.type === "document") return token.value === undefined ? [] : [token.value];
  if (!Cst.isCollection(token)) return [];
  return token.items.flatMap((item) => [item.key, item.value]).filter((t) => t != null);
}

/**
 * Returns the offset of the first collection nested deeper than `MAX_YAML_DEPTH`, walking the
 * CST iteratively so that deep input is rejected before any recursive step can overflow.
 */
export function findTooDeepOffset(tokens: readonly CST.Token[]): number | undefined {
  const stack: PendingToken[] = [...tokens].reverse().map((token) => ({ token, depth: 0 }));
  for (let item = stack.pop(); item !== undefined; item = stack.pop()) {
    const depth = Cst.isCollection(item.token) ? item.depth + 1 : item.depth;
    if (depth > MAX_YAML_DEPTH) return item.token.offset;
    const children = childTokens(item.token).map((token) => ({ token, depth }));
    stack.push(...children.reverse());
  }
  return undefined;
}

/** The message for a document-level problem at a source offset. */
export interface Finding {
  readonly offset: number;
  readonly message: string;
  readonly code: LocatedErrorCode;
}

const INTEGER_SOURCE = /^[-+]?(?:[0-9]+|0o[0-7]+|0x[0-9a-fA-F]+)$/;

function numberProblem(node: Scalar): string | undefined {
  if (typeof node.value !== "number") return undefined;
  if (!Number.isFinite(node.value)) {
    return "number is not finite (.nan, .inf and overflowing numbers are not allowed)";
  }
  if (INTEGER_SOURCE.test(node.source ?? "") && !Number.isSafeInteger(node.value)) {
    return "integer is outside the safe integer range (±9007199254740991); quote it as a string";
  }
  return undefined;
}

function nfcDuplicateKeys(map: YAMLMap): Finding[] {
  const seen = new Map<string, string>();
  const findings: Finding[] = [];
  for (const { key } of map.items) {
    if (!isScalar(key) || typeof key.value !== "string") continue;
    const normalised = key.value.normalize("NFC");
    const first = seen.get(normalised);
    if (first === undefined) {
      seen.set(normalised, key.value);
      continue;
    }
    const message = `Map keys must be unique: "${key.value}" equals "${first}" after Unicode NFC normalisation`;
    findings.push({ offset: key.range?.[0] ?? 0, message, code: "yaml-duplicate-key" });
  }
  return findings;
}

type Event =
  | { readonly kind: "enter"; readonly node: unknown; readonly depth: number }
  | { readonly kind: "exit"; readonly node: YAMLMap | YAMLSeq };

function childNodes(node: YAMLMap | YAMLSeq): unknown[] {
  if (!isMap(node)) return node.items;
  return node.items.flatMap((pair: Pair) => [pair.key, pair.value]);
}

/**
 * One iterative pass over a composed document (depth already bounded by `findTooDeepOffset`):
 * keys that collide after NFC normalisation, numbers outside the value domain, and aliases that
 * have no anchor, refer to their own collection, or nest collections past `MAX_YAML_DEPTH`.
 */
class DocumentChecker {
  readonly findings: Finding[] = [];
  /** Collection levels at and below each node (0 for scalars); aliases take their target's. */
  private readonly heights = new Map<unknown, number>();
  private readonly anchors = new Map<string, unknown>();

  run(doc: Document): readonly Finding[] {
    const events: Event[] = [{ kind: "enter", node: doc.contents, depth: 0 }];
    for (let event = events.pop(); event !== undefined; event = events.pop()) {
      if (event.kind === "exit") this.exit(event.node);
      else events.push(...this.enter(event.node, event.depth));
    }
    return this.findings;
  }

  private enter(node: unknown, depth: number): Event[] {
    if (isAlias(node)) {
      this.alias(node.source, node.range?.[0] ?? 0, depth, node);
      return [];
    }
    if (!isScalar(node) && !isCollection(node)) return [];
    if (node.anchor !== undefined) this.anchors.set(node.anchor, node);
    if (isScalar(node)) {
      this.heights.set(node, 0);
      const message = numberProblem(node);
      if (message !== undefined) this.add(node.range?.[0], message, "yaml-unsafe");
      return [];
    }
    if (isMap(node)) this.findings.push(...nfcDuplicateKeys(node));
    const children = childNodes(node).map((child): Event => {
      return { kind: "enter", node: child, depth: depth + 1 };
    });
    return [{ kind: "exit", node }, ...children.reverse()];
  }

  private exit(node: YAMLMap | YAMLSeq): void {
    const below = childNodes(node).map((child) => this.heights.get(child) ?? 0);
    this.heights.set(node, 1 + Math.max(0, ...below));
  }

  private alias(source: string, offset: number, depth: number, node: unknown): void {
    this.heights.set(node, 0);
    const target = this.anchors.get(source);
    if (target === undefined) {
      this.add(offset, `alias *${source} has no anchor &${source} before it`, "yaml-syntax");
      return;
    }
    const height = this.heights.get(target);
    if (height === undefined) {
      this.add(offset, `alias *${source} refers to a collection that contains it`, "yaml-unsafe");
      return;
    }
    if (depth + height > MAX_YAML_DEPTH) {
      this.add(offset, `through alias *${source}, ${DEPTH_MESSAGE}`, "yaml-unsafe");
      return;
    }
    this.heights.set(node, height);
  }

  private add(offset: number | undefined, message: string, code: LocatedErrorCode): void {
    this.findings.push({ offset: offset ?? 0, message, code });
  }
}

/** Checks a composed document for problems the parser accepts; see `DocumentChecker`. */
export function checkDocument(doc: Document, lineCounter: LineCounter, file: string) {
  const findings = new DocumentChecker().run(doc);
  return findings.map(({ offset, message, code }) =>
    locate(file, lineCounter, offset, message, code),
  );
}

/** Builds a document-level error (empty path) at a source offset. */
export function locate(
  file: string,
  lineCounter: LineCounter,
  offset: number,
  message: string,
  code: LocatedErrorCode,
): LocatedError {
  return { file, ...offsetToPosition(lineCounter, offset), path: "", message, code };
}

/** The depth error for `findTooDeepOffset`. */
export function tooDeepError(file: string, lineCounter: LineCounter, offset: number): LocatedError {
  return locate(file, lineCounter, offset, DEPTH_MESSAGE, "yaml-unsafe");
}

const STACK_OVERFLOW = /call stack|stack overflow|too much recursion/i;

/**
 * Runs `load`; if the engine overflows its stack (a depth the pre-checks did not catch), reports
 * a `yaml-unsafe` error at 1:1 instead of leaking a RangeError. Other errors are rethrown.
 */
export function withOverflowGuard<R>(
  file: string,
  load: () => R,
): R | { readonly ok: false; readonly errors: readonly LocatedError[] } {
  try {
    return load();
  } catch (error) {
    if (!(error instanceof RangeError) || !STACK_OVERFLOW.test(error.message)) throw error;
    const message = "document is too deeply nested to parse";
    const tooDeep: LocatedError = {
      file,
      line: 1,
      column: 1,
      path: "",
      message,
      code: "yaml-unsafe",
    };
    return { ok: false, errors: [tooDeep] };
  }
}
