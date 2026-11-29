import type { Finding, FindingKind } from "../gate/report.ts";
import { continuumDir } from "../io/layout.ts";
import type { RepoError } from "../io/listing.ts";
import type { RepoSearch } from "../io/repo-root.ts";

// Shared CLI output: one text line per finding, and the `--json` envelope `{ ok, data, errors }`
// with a fixed key order so output is byte-identical across runs.

const LOAD_ERROR_RULES: Readonly<Record<RepoError["code"], string>> = {
  "yaml-syntax": "yaml/syntax",
  "yaml-duplicate-key": "yaml/duplicate-key",
  "yaml-unsafe": "yaml/unsafe",
  schema: "schema/invalid",
  "file-missing": "file/missing",
  "file-unreadable": "file/unreadable",
  "file-ignored": "file/ignored",
};

const JSON_INDENT = 2;

/** A file that failed to load, as a finding with a stable rule code. */
export function loadErrorToFinding(error: RepoError): Finding {
  const message = error.path === "" ? error.message : `${error.path}: ${error.message}`;
  const { file, line, column } = error;
  return { rule: LOAD_ERROR_RULES[error.code], kind: "invalid", file, line, column, message };
}

/**
 * C0 and C1 controls, DEL, and the bidi embedding/override/isolate characters. User files can
 * hold any of them; written raw they could drive the terminal (ESC sequences) or reorder the
 * line on screen (bidi), so text output shows them as `\u{XX}` instead.
 */
const UNSAFE_FOR_TERMINAL = new RegExp(
  String.raw`[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]`,
  "g",
);
const MIN_HEX_DIGITS = 2;
const JSON_ESCAPE_DIGITS = 4;

const hexOf = (char: string, digits: number): string =>
  (char.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(digits, "0");

/** Replaces every terminal-unsafe character with `\u{XX}`; everything else is kept. */
export function escapeControls(text: string): string {
  return text.replace(UNSAFE_FOR_TERMINAL, (char) => `\\u{${hexOf(char, MIN_HEX_DIGITS)}}`);
}

/**
 * `file:line:col rule: message`, or `file rule: message` when the finding has no position.
 * The one place findings become terminal text, so every string field is escaped here.
 */
export function formatFindingLine(finding: Finding): string {
  const position =
    finding.line === undefined ? "" : `:${String(finding.line)}:${String(finding.column ?? 1)}`;
  const file = escapeControls(finding.file);
  return `${file}${position} ${escapeControls(finding.rule)}: ${escapeControls(finding.message)}`;
}

/** A problem with the command itself (usage, internal): no kind and no file. */
export interface CommandError {
  readonly rule: string;
  readonly message: string;
}

type EnvelopeError = Finding | CommandError;

/** Rebuilds an error with keys in a fixed order, leaving out absent ones. */
function orderedFinding(error: EnvelopeError): Record<string, unknown> {
  const { rule, message } = error;
  const { kind, itemId, file, line, column } = error as Partial<Finding> & { kind?: FindingKind };
  return {
    rule,
    ...(kind === undefined ? {} : { kind }),
    ...(itemId === undefined ? {} : { itemId }),
    ...(file === undefined ? {} : { file }),
    ...(line === undefined ? {} : { line }),
    ...(column === undefined ? {} : { column }),
    message,
  };
}

/**
 * The `--json` envelope, pretty-printed with a trailing newline. `JSON.stringify` escapes C0
 * controls itself; C1 controls, DEL and bidi characters are escaped too, so the text is plain
 * ASCII-safe for a terminal and still parses back to the same values.
 */
export function jsonEnvelope(ok: boolean, data: unknown, errors: readonly EnvelopeError[]): string {
  const envelope = { ok, data, errors: errors.map(orderedFinding) };
  // Only the layout newlines are raw here: newlines inside strings are already `\n`.
  const text = JSON.stringify(envelope, null, JSON_INDENT).replace(UNSAFE_FOR_TERMINAL, (char) =>
    char === "\n" ? char : `\\u${hexOf(char, JSON_ESCAPE_DIGITS).toLowerCase()}`,
  );
  return `${text}\n`;
}

export interface Writers {
  readonly writeOut: (text: string) => void;
  readonly writeErr: (text: string) => void;
}

/** Writes a usage problem as text on stderr, or as an envelope on stdout under `--json`. */
export function writeUsageError(
  writers: Writers,
  isJson: boolean,
  rule: string,
  message: string,
): void {
  if (isJson) {
    writers.writeOut(jsonEnvelope(false, null, [{ rule, message }]));
    return;
  }
  writers.writeErr(`continuum: ${escapeControls(message)}\n`);
}

const NO_REPO_MESSAGE =
  "no .continuum/ folder found here or in any parent folder; run `continuum init` first";

/** The usage error for a repo search that found no usable `.continuum/` folder. */
export function repoProblem(search: Exclude<RepoSearch, { kind: "found" }>): CommandError {
  if (search.kind === "none") return { rule: "usage/no-repo", message: NO_REPO_MESSAGE };
  return {
    rule: "usage/continuum-not-a-directory",
    message: `${continuumDir(search.root)} exists but is not a directory; remove or rename it`,
  };
}
