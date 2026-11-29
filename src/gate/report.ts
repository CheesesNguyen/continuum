// One finding type for every check that reports on user files: integrity now, the Readiness
// Gate rules later. Rule codes are stable strings such as `integrity/duplicate-id`.

/**
 * `invalid`: a file is malformed or inconsistent (`check` exits 2). `gate`: the files are valid
 * but a Readiness Gate rule fails (exit 1).
 */
export type FindingKind = "invalid" | "gate";

export interface Finding {
  /** Stable rule code, `<group>/<name>`. */
  readonly rule: string;
  readonly kind: FindingKind;
  /** The Contract item, Decision or other item the finding is about, when there is one. */
  readonly itemId?: string;
  /** Repo-relative path with `/` separators. */
  readonly file: string;
  /** 1-based; absent when the finding cannot be placed in the file. */
  readonly line?: number;
  readonly column?: number;
  readonly message: string;
}

function compareText(a: string | undefined, b: string | undefined): number {
  if (a === b) return 0;
  if (a === undefined) return -1;
  if (b === undefined) return 1;
  return a < b ? -1 : 1;
}

/** Absent positions sort first: a file-level finding comes before findings inside the file. */
function compareNumber(a: number | undefined, b: number | undefined): number {
  return (a ?? 0) - (b ?? 0);
}

function compareFindings(a: Finding, b: Finding): number {
  return (
    compareText(a.file, b.file) ||
    compareNumber(a.line, b.line) ||
    compareNumber(a.column, b.column) ||
    compareText(a.rule, b.rule) ||
    compareText(a.itemId, b.itemId) ||
    compareText(a.message, b.message)
  );
}

/** Returns a new array ordered by file, line, column, rule, item ID, then message. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort(compareFindings);
}
