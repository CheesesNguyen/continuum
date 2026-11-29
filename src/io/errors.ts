/** Why a file could not be loaded; stable codes for CLI output and tests. */
export type LocatedErrorCode =
  "yaml-syntax" | "yaml-duplicate-key" | "yaml-unsafe" | "schema" | "file-missing";

/**
 * A problem in a user file, pointing at `file:line:column` (1-based) and at the item path
 * (`requirements[2].acceptanceCriteria[0].trigger`; empty for document-level errors).
 */
export interface LocatedError {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly path: string;
  readonly message: string;
  readonly code: LocatedErrorCode;
}

/** One line: `file:line:col path: message`, or `file:line:col message` when the path is empty. */
export function formatLocatedError(error: LocatedError): string {
  const where = `${error.file}:${String(error.line)}:${String(error.column)}`;
  const what = error.path === "" ? error.message : `${error.path}: ${error.message}`;
  return `${where} ${what}`;
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function compareLocatedErrors(a: LocatedError, b: LocatedError): number {
  return (
    a.line - b.line ||
    a.column - b.column ||
    compareText(a.path, b.path) ||
    compareText(a.message, b.message)
  );
}

/** Returns a new array ordered by line, column, path, then message, so output is deterministic. */
export function sortLocatedErrors(errors: readonly LocatedError[]): LocatedError[] {
  return [...errors].sort(compareLocatedErrors);
}
