import { THREE_DIGIT_NUMBER, TWO_DIGIT_NUMBER } from "../schemas/common.ts";

// Sequential IDs inside one Contract (ADR-0006): REQ-001, REQ-001.AC-02, REQ-001.FLD-03,
// MSG-012, OQ-004, SUP-002. New IDs are max + 1; gaps are kept and nothing is renumbered.

export const TOP_LEVEL_KINDS = ["REQ", "MSG", "OQ", "SUP"] as const;
export const CHILD_KINDS = ["AC", "FLD"] as const;

export type TopLevelKind = (typeof TOP_LEVEL_KINDS)[number];
export type ChildKind = (typeof CHILD_KINDS)[number];
export type SequentialKind = TopLevelKind | ChildKind;

export interface SequentialIdParts {
  readonly kind: SequentialKind;
  readonly number: number;
  /** The parent Requirement ID; present only for AC and FLD. */
  readonly parent?: string;
}

export type SequentialIdErrorCode =
  | "invalid-id"
  | "invalid-kind"
  | "invalid-number"
  | "missing-parent"
  | "unexpected-parent"
  | "invalid-parent";

export class SequentialIdError extends Error {
  readonly code: SequentialIdErrorCode;

  constructor(code: SequentialIdErrorCode, message: string) {
    super(message);
    this.name = "SequentialIdError";
    this.code = code;
  }
}

export type ParseResult =
  | { readonly ok: true; readonly value: SequentialIdParts }
  | { readonly ok: false; readonly error: SequentialIdError };

const TOP_LEVEL_WIDTH = 3;
const CHILD_WIDTH = 2;
const MAX_NUMBER = 999_999_999;

const TOP_LEVEL_PATTERN = new RegExp(`^(${TOP_LEVEL_KINDS.join("|")})-(${THREE_DIGIT_NUMBER})$`);
const CHILD_PATTERN = new RegExp(
  `^(REQ-${THREE_DIGIT_NUMBER})\\.(${CHILD_KINDS.join("|")})-(${TWO_DIGIT_NUMBER})$`,
);
const REQUIREMENT_PATTERN = new RegExp(`^REQ-${THREE_DIGIT_NUMBER}$`);

const isChildKind = (kind: string): kind is ChildKind =>
  (CHILD_KINDS as readonly string[]).includes(kind);
const isTopLevelKind = (kind: string): kind is TopLevelKind =>
  (TOP_LEVEL_KINDS as readonly string[]).includes(kind);

/** Splits a sequential ID into kind, number and (for AC/FLD) parent Requirement ID. */
export function parseSequentialId(id: string): ParseResult {
  const top = TOP_LEVEL_PATTERN.exec(id);
  if (top?.[1] !== undefined && top[2] !== undefined) {
    return { ok: true, value: { kind: top[1] as TopLevelKind, number: Number(top[2]) } };
  }
  const child = CHILD_PATTERN.exec(id);
  if (child?.[1] !== undefined && child[2] !== undefined && child[3] !== undefined) {
    const value = { kind: child[2] as ChildKind, number: Number(child[3]), parent: child[1] };
    return { ok: true, value };
  }
  const message = `Invalid sequential ID ${JSON.stringify(id)}: expected e.g. REQ-001, REQ-001.AC-01, MSG-001`;
  return { ok: false, error: new SequentialIdError("invalid-id", message) };
}

function assertFormatArguments(kind: string, number: number, parent: string | undefined): void {
  if (!isTopLevelKind(kind) && !isChildKind(kind)) {
    throw new SequentialIdError(
      "invalid-kind",
      `Unknown sequential ID kind ${JSON.stringify(kind)}`,
    );
  }
  if (!Number.isInteger(number) || number < 1 || number > MAX_NUMBER) {
    const message = `ID number must be an integer from 1 to ${String(MAX_NUMBER)}, got ${String(number)}`;
    throw new SequentialIdError("invalid-number", message);
  }
  if (isChildKind(kind) && parent === undefined) {
    throw new SequentialIdError("missing-parent", `${kind} IDs need a parent Requirement ID`);
  }
  if (isTopLevelKind(kind) && parent !== undefined) {
    throw new SequentialIdError("unexpected-parent", `${kind} IDs have no parent`);
  }
  if (parent !== undefined && !REQUIREMENT_PATTERN.test(parent)) {
    const message = `Parent must be a Requirement ID such as REQ-001, got ${JSON.stringify(parent)}`;
    throw new SequentialIdError("invalid-parent", message);
  }
}

/** Builds an ID from its parts; throws `SequentialIdError` on an invalid combination. */
export function formatSequentialId(kind: SequentialKind, number: number, parent?: string): string {
  assertFormatArguments(kind, number, parent);
  const width = isChildKind(kind) ? CHILD_WIDTH : TOP_LEVEL_WIDTH;
  const local = `${kind}-${String(number).padStart(width, "0")}`;
  return parent === undefined ? local : `${parent}.${local}`;
}

/**
 * Next free ID of `kind` (under `parent` for AC/FLD): highest existing number + 1, or 1 when
 * none exist. Throws on a malformed ID in `existingIds` rather than risk reusing a number.
 */
export function nextSequentialId(
  existingIds: readonly string[],
  kind: SequentialKind,
  parent?: string,
): string {
  assertFormatArguments(kind, 1, parent);
  const highest = existingIds.reduce((max, id) => {
    const result = parseSequentialId(id);
    if (!result.ok) throw result.error;
    const { value } = result;
    const isSameSeries = value.kind === kind && value.parent === parent;
    return isSameSeries ? Math.max(max, value.number) : max;
  }, 0);
  return formatSequentialId(kind, highest + 1, parent);
}
