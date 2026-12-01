import { randomBytes } from "node:crypto";
import { ITEM_ID_PREFIXES, ITEM_ID_SUFFIX, type ItemIdPrefix } from "../schemas/common.ts";

// Decisions, Escalations, Defects and TestRuns are created by several people on several branches, so
// their IDs are `PREFIX-YYYYMMDD-xxxx` (UTC date + 4 random hex digits): readable, sortable by
// day within one prefix, and unlikely to collide on merge (ADR-0006).

export type ItemIdErrorCode = "invalid-prefix" | "invalid-date" | "invalid-random";

export class ItemIdError extends Error {
  readonly code: ItemIdErrorCode;

  constructor(code: ItemIdErrorCode, message: string) {
    super(message);
    this.name = "ItemIdError";
    this.code = code;
  }
}

export interface ItemIdFactoryDeps {
  readonly now: () => Date;
  /** Must return exactly 4 lowercase hex characters. */
  readonly randomHex4: () => string;
}

const HEX4_PATTERN = /^[0-9a-f]{4}$/;
const ITEM_ID_PATTERN = new RegExp(`^(?:${ITEM_ID_PREFIXES.join("|")})-${ITEM_ID_SUFFIX}$`);
const MIN_YEAR = 1;
const MAX_YEAR = 9999;
const HEX4_BYTES = 2;
const YEAR_WIDTH = 4;
const MONTH_DAY_WIDTH = 2;
const FEBRUARY = 2;
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const pad = (value: number, width: number): string => String(value).padStart(width, "0");

const isLeapYear = (year: number): boolean =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

function daysInMonth(year: number, month: number): number {
  const base = DAYS_IN_MONTH[month - 1] ?? 0;
  return month === FEBRUARY && isLeapYear(year) ? base + 1 : base;
}

function formatUtcDate(date: Date): string {
  const time = date.getTime();
  if (Number.isNaN(time)) {
    throw new ItemIdError("invalid-date", "now() returned an invalid Date");
  }
  const year = date.getUTCFullYear();
  if (year < MIN_YEAR || year > MAX_YEAR) {
    const message = `Year ${String(year)} must be 0001-9999 to fit four digits`;
    throw new ItemIdError("invalid-date", message);
  }
  const month = pad(date.getUTCMonth() + 1, MONTH_DAY_WIDTH);
  const day = pad(date.getUTCDate(), MONTH_DAY_WIDTH);
  return `${pad(year, YEAR_WIDTH)}${month}${day}`;
}

/** Returns a function that creates item IDs from the injected clock and random source. */
export function createItemIdFactory(deps: ItemIdFactoryDeps): (prefix: ItemIdPrefix) => string {
  return (prefix) => {
    if (!(ITEM_ID_PREFIXES as readonly string[]).includes(prefix)) {
      throw new ItemIdError("invalid-prefix", `Unknown item ID prefix ${JSON.stringify(prefix)}`);
    }
    const date = formatUtcDate(deps.now());
    const hex = deps.randomHex4();
    if (!HEX4_PATTERN.test(hex)) {
      const message = `randomHex4() must return 4 lowercase hex characters, got ${JSON.stringify(hex)}`;
      throw new ItemIdError("invalid-random", message);
    }
    return `${prefix}-${date}-${hex}`;
  };
}

/** Four lowercase hex characters from a cryptographic random source. */
export function defaultRandomHex4(): string {
  return randomBytes(HEX4_BYTES).toString("hex");
}

/** True when year-month-day exists in the calendar (year 0001–9999, Feb 29 only in leap years). */
export function isRealCalendarDate(year: number, month: number, day: number): boolean {
  const isInRange = year >= MIN_YEAR && year <= MAX_YEAR && month >= 1 && day >= 1;
  return isInRange && day <= daysInMonth(year, month);
}

/** True when `id` is a well-formed item ID whose date exists (year ≥ 0001, Feb 29 etc.). */
export function isValidItemIdDate(id: string): boolean {
  const match = ITEM_ID_PATTERN.exec(id);
  if (match === null) return false;
  const [, year, month, day] = match.map(Number);
  if (year === undefined || month === undefined || day === undefined) return false;
  return isRealCalendarDate(year, month, day);
}
