import type { Finding, FindingKind } from "../gate/report.ts";
import { continuumDir } from "../io/layout.ts";
import type { RepoError, RepoSearch } from "../io/repo.ts";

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

/** `file:line:col rule: message`, or `file rule: message` when the finding has no position. */
export function formatFindingLine(finding: Finding): string {
  const position =
    finding.line === undefined ? "" : `:${String(finding.line)}:${String(finding.column ?? 1)}`;
  return `${finding.file}${position} ${finding.rule}: ${finding.message}`;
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

/** The `--json` envelope, pretty-printed with a trailing newline. */
export function jsonEnvelope(ok: boolean, data: unknown, errors: readonly EnvelopeError[]): string {
  const envelope = { ok, data, errors: errors.map(orderedFinding) };
  return `${JSON.stringify(envelope, null, JSON_INDENT)}\n`;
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
  writers.writeErr(`continuum: ${message}\n`);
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
