/**
 * c14n-v1: the canonical text of a Contract Version, so its content hash changes when meaning
 * changes and not when formatting does. Input is an already-parsed JSON-compatible value.
 * Object keys are sorted by UTF-16 code units and numbers/strings are written as JSON (RFC 8785
 * style); strings are also normalised (NFC, LF line endings, no trailing whitespace at line
 * ends and no outer blank lines, where whitespace is any Unicode whitespace such as NBSP).
 * Any change to the output requires a new algorithm id: recorded hashes depend on it.
 */
export const CANONICAL_ALGORITHM = "c14n-v1";

/** Containers (objects and arrays) that may enclose one another before input is rejected. */
export const MAX_CANONICAL_DEPTH = 64;

/** The value cannot be canonicalised: an unsupported type, a cycle, colliding keys or depth. */
export class CanonicalizationError extends Error {
  override name = "CanonicalizationError";
}

/** CRLF, lone CR, LINE SEPARATOR and PARAGRAPH SEPARATOR all become LF. */
const LINE_BREAK = /\r\n?|[\u2028\u2029]/gu;
/** Any Unicode whitespace other than LF (NBSP, ideographic space, BOM, …) at a line end. */
const TRAILING_WHITESPACE = /[^\S\n]+$/u;
/** Keys written as `.key` in error paths; others as `["key"]` (as `formatPath` in src/io). */
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

/** Returns the compact, deterministic c14n-v1 JSON text for `value`. Never mutates `value`. */
export function canonicalize(value: unknown): string {
  return serialize(value, "$", []);
}

/** NFC, line breaks → LF, trailing whitespace removed per line, outer blank lines removed. */
function normalizeText(text: string): string {
  const lines = text
    .normalize("NFC")
    .replace(LINE_BREAK, "\n")
    .split("\n")
    .map((line) => line.replace(TRAILING_WHITESPACE, ""));
  const first = lines.findIndex((line) => line !== "");
  const last = lines.findLastIndex((line) => line !== "");
  return first === -1 ? "" : lines.slice(first, last + 1).join("\n");
}

function serialize(value: unknown, path: string, ancestors: readonly object[]): string {
  if (value === null) return "null";
  switch (typeof value) {
    case "boolean":
      return value ? "true" : "false";
    case "number":
      return serializeNumber(value, path);
    case "string":
      return JSON.stringify(normalizeText(value));
    case "object":
      return serializeContainer(value, path, ancestors);
    default:
      throw new CanonicalizationError(`unsupported ${typeof value} at ${path}`);
  }
}

function serializeNumber(value: number, path: string): string {
  if (!Number.isFinite(value)) {
    throw new CanonicalizationError(`non-finite number at ${path}: ${String(value)}`);
  }
  return Object.is(value, -0) ? "0" : JSON.stringify(value);
}

function keyPath(path: string, key: string): string {
  return IDENTIFIER.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}

function serializeContainer(value: object, path: string, ancestors: readonly object[]): string {
  if (ancestors.length >= MAX_CANONICAL_DEPTH) {
    throw new CanonicalizationError(
      `nesting deeper than ${String(MAX_CANONICAL_DEPTH)} at ${path}`,
    );
  }
  if (ancestors.includes(value)) throw new CanonicalizationError(`cycle at ${path}`);
  const inside = [...ancestors, value];
  if (Array.isArray(value)) {
    const items = Array.from(value, (item: unknown, i) =>
      serialize(item, `${path}[${String(i)}]`, inside),
    );
    return `[${items.join(",")}]`;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    const tag = Object.prototype.toString.call(value);
    throw new CanonicalizationError(`unsupported value ${tag} at ${path}`);
  }
  const members = normalizedEntries(value as Record<string, unknown>, path).map(
    ([key, item]) => `${JSON.stringify(key)}:${serialize(item, keyPath(path, key), inside)}`,
  );
  return `{${members.join(",")}}`;
}

/** Own entries with NFC keys, undefined values dropped, sorted by UTF-16 code units. */
function normalizedEntries(record: Record<string, unknown>, path: string): [string, unknown][] {
  const byKey = new Map<string, [original: string, value: unknown]>();
  for (const [original, item] of Object.entries(record)) {
    if (item === undefined) continue;
    const key = original.normalize("NFC");
    const clash = byKey.get(key);
    if (clash !== undefined) {
      throw new CanonicalizationError(
        `keys ${JSON.stringify(clash[0])} and ${JSON.stringify(original)} collide after NFC normalisation at ${path}`,
      );
    }
    byKey.set(key, [original, item]);
  }
  return [...byKey.keys()].toSorted().map((key) => [key, byKey.get(key)?.[1]]);
}
