import { readFile } from "node:fs/promises";
import type {
  Document,
  DocumentOptions,
  ErrorCode,
  ParseOptions,
  SchemaOptions,
  YAMLError,
} from "yaml";
import { Composer, LineCounter, Parser, Document as YamlDocument } from "yaml";
import type { z } from "zod";
import type { LocatedError, LocatedErrorCode } from "./errors.ts";
import { sortLocatedErrors } from "./errors.ts";
import { MAX_YAML_DEPTH } from "./limits.ts";
import { formatPath, locatePath, offsetToPosition } from "./locate.ts";
import { findPlainJsonProblem } from "./plain-json.ts";
import {
  checkDocument,
  findTooDeepOffset,
  locate,
  tooDeepError,
  withOverflowGuard,
} from "./yaml-guards.ts";

export { MAX_YAML_DEPTH };

/** Outcome of loading a user file: the validated value, or every problem found in it. */
export type LoadResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly LocatedError[] };

/** Aliases allowed per document before it is treated as an alias bomb. */
const MAX_ALIAS_COUNT = 100;
const ALIAS_LIMIT_MESSAGE = /excessive alias count/i;
const YAML_INDENT = 2;
const NO_LINE_FOLDING = 0;

/** YAML 1.2 core schema only: no YAML 1.1 booleans, timestamps, merge keys or custom tags. */
const PARSE_OPTIONS: Readonly<ParseOptions & DocumentOptions & SchemaOptions> = {
  version: "1.2",
  schema: "core",
  customTags: [],
  resolveKnownTags: false,
  merge: false,
  uniqueKeys: true,
  stringKeys: true,
  keepSourceTokens: true,
  prettyErrors: false,
};

const STRINGIFY_OPTIONS = {
  indent: YAML_INDENT,
  lineWidth: NO_LINE_FOLDING,
  minContentWidth: NO_LINE_FOLDING,
} as const;

const UNSAFE_CODES: ReadonlySet<ErrorCode> = new Set(["TAG_RESOLVE_FAILED", "RESOURCE_EXHAUSTION"]);

function codeFor(code: ErrorCode): LocatedErrorCode {
  if (code === "DUPLICATE_KEY") return "yaml-duplicate-key";
  return UNSAFE_CODES.has(code) ? "yaml-unsafe" : "yaml-syntax";
}

function fromYamlError(error: YAMLError, lineCounter: LineCounter, file: string): LocatedError {
  const { line, column } = offsetToPosition(lineCounter, error.pos[0]);
  return { file, line, column, path: "", message: error.message, code: codeFor(error.code) };
}

/** Converts the document to plain data; an alias bomb or a dangling alias becomes an error. */
function toPlainValue(doc: Document, file: string): LoadResult<unknown> {
  try {
    return { ok: true, value: doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT }) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = ALIAS_LIMIT_MESSAGE.test(message) ? "yaml-unsafe" : "yaml-syntax";
    return { ok: false, errors: [{ file, line: 1, column: 1, path: "", message, code }] };
  }
}

function fromSchemaIssue(
  issue: z.core.$ZodIssue,
  doc: Document,
  lineCounter: LineCounter,
  file: string,
): LocatedError[] {
  const located = (path: readonly PropertyKey[], target: "value" | "key"): LocatedError => ({
    file,
    ...locatePath(doc, lineCounter, path, target),
    path: formatPath(path),
    message: issue.message,
    code: "schema",
  });
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => located([...issue.path, key], "key"));
  }
  return [located(issue.path, "value")];
}

function failed(errors: readonly LocatedError[]): { ok: false; errors: readonly LocatedError[] } {
  return { ok: false, errors: sortLocatedErrors(errors) };
}

const MULTIPLE_DOCS_MESSAGE = "Source contains multiple documents; a file must hold exactly one";

/**
 * Parses `text` into one safe document: depth is bounded on the CST (iteratively) before the
 * recursive composer runs, then parser errors and document checks are reported together.
 */
function parseSafeDocument(
  text: string,
  lineCounter: LineCounter,
  file: string,
): LoadResult<Document> {
  const tokens = [...new Parser(lineCounter.addNewLine).parse(text)];
  const tooDeep = findTooDeepOffset(tokens);
  if (tooDeep !== undefined) return failed([tooDeepError(file, lineCounter, tooDeep)]);
  const [doc, extra] = new Composer(PARSE_OPTIONS).compose(tokens, true, text.length);
  if (doc === undefined) return { ok: true, value: new YamlDocument(null) };
  const parseErrors = [...doc.errors, ...doc.warnings].map((e) =>
    fromYamlError(e, lineCounter, file),
  );
  if (extra !== undefined) {
    const offset = extra.range[0];
    parseErrors.push(locate(file, lineCounter, offset, MULTIPLE_DOCS_MESSAGE, "yaml-syntax"));
  }
  if (parseErrors.length > 0) return failed(parseErrors);
  const findings = checkDocument(doc, lineCounter, file);
  return findings.length > 0 ? failed(findings) : { ok: true, value: doc };
}

/**
 * Parses `text` as a single safe YAML 1.2 document and validates it with `schema`.
 * Never throws for problems in the text; each problem is reported at `fileLabel:line:col`.
 */
export function loadYaml<T>(text: string, schema: z.ZodType<T>, fileLabel: string): LoadResult<T> {
  return withOverflowGuard(fileLabel, () => loadSafely(text, schema, fileLabel));
}

function loadSafely<T>(text: string, schema: z.ZodType<T>, fileLabel: string): LoadResult<T> {
  const lineCounter = new LineCounter();
  const parsedDoc = parseSafeDocument(text, lineCounter, fileLabel);
  if (!parsedDoc.ok) return parsedDoc;
  const doc = parsedDoc.value;
  const plain = toPlainValue(doc, fileLabel);
  if (!plain.ok) return plain;
  const parsed = schema.safeParse(plain.value);
  if (parsed.success) return { ok: true, value: parsed.data };
  return failed(
    parsed.error.issues.flatMap((issue) => fromSchemaIssue(issue, doc, lineCounter, fileLabel)),
  );
}

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Reads `path` as UTF-8 and loads it with `loadYaml`; a missing file is a `file-missing` error. */
export async function readYamlFile<T>(path: string, schema: z.ZodType<T>): Promise<LoadResult<T>> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (!isMissingFile(error)) throw error;
    const missing: LocatedError = {
      file: path,
      line: 1,
      column: 1,
      path: "",
      message: "file not found",
      code: "file-missing",
    };
    return { ok: false, errors: [missing] };
  }
  return loadYaml(text, schema, path);
}

/**
 * Serialises `value` as stable YAML: block style, 2-space indent, no line folding, keys in
 * input order, strings quoted only when needed, no anchors for repeated objects.
 * Throws when `value` is not plain JSON (see `findPlainJsonProblem`) instead of converting it.
 */
export function stringifyYaml(value: unknown): string {
  const problem = findPlainJsonProblem(value);
  if (problem !== undefined) {
    const where = problem.path.length === 0 ? "root" : formatPath(problem.path);
    throw new TypeError(`cannot write YAML: ${where}: ${problem.reason}`);
  }
  const doc = new YamlDocument(value, {
    version: "1.2",
    schema: "core",
    aliasDuplicateObjects: false,
  });
  return doc.toString(STRINGIFY_OPTIONS);
}
