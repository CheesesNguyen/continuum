import { isRealCalendarDate, isValidItemIdDate } from "../ids/item-id.ts";
import type { Decision } from "../schemas/decision.ts";
import type { LoadedFile } from "./integrity.ts";
import type { Finding } from "./report.ts";

// decision/created-at-date: a Decision's `createdAt` is a real instant on the day its ID says.
// Classification Decisions are ordered by `createdAt` (src/diff/overrides.ts), so an impossible
// date (2026-02-31, which Date.parse rolls over to March) or one far from the ID's date (a
// downgrade "dated 2099" to beat every escalation) would reorder them.

const RULE = "decision/created-at-date";
/** `YYYY-MM-DD` of a schema-valid `createdAt` (`YYYY-MM-DDTHH:MM:SS[.fff]Z`). */
const CREATED_DAY_LENGTH = "YYYY-MM-DD".length;
/** `YYYYMMDD` of a schema-valid Decision ID (`DEC-YYYYMMDD-xxxx`). */
const ID_DAY_START = "DEC-".length;
const ID_DAY_LENGTH = "YYYYMMDD".length;
const YEAR_END = 4;
const MONTH_END = 6;

const q = (value: string): string => JSON.stringify(value);

/** `20261129` → `2026-11-29`. */
function idDay(id: string): string {
  const digits = id.slice(ID_DAY_START, ID_DAY_START + ID_DAY_LENGTH);
  return `${digits.slice(0, YEAR_END)}-${digits.slice(YEAR_END, MONTH_END)}-${digits.slice(MONTH_END)}`;
}

/** Why `decision.createdAt` is not acceptable, or undefined when it is. */
function problem(decision: Decision): string | undefined {
  const { createdAt, id } = decision;
  const createdDay = createdAt.slice(0, CREATED_DAY_LENGTH);
  const [year = 0, month = 0, day = 0] = createdDay.split("-").map(Number);
  if (!isRealCalendarDate(year, month, day)) {
    return `createdAt ${q(createdAt)}: ${createdDay} is not a real calendar date`;
  }
  // An ID whose own date does not exist is reported once, by integrity/item-id-date.
  if (!isValidItemIdDate(id) || idDay(id) === createdDay) return undefined;
  return `createdAt ${q(createdAt)} is on ${createdDay}, but the ID ${q(id)} is dated ${idDay(id)}; they must be the same UTC day`;
}

/** One `invalid` finding per Decision whose `createdAt` is impossible or off its ID's day. */
export function checkDecisionDates(decisions: readonly LoadedFile<Decision>[]): Finding[] {
  return decisions.flatMap((source) => {
    const message = problem(source.value);
    if (message === undefined) return [];
    const position = source.locate(["createdAt"]);
    const { id } = source.value;
    return [{ rule: RULE, kind: "invalid", itemId: id, file: source.file, ...position, message }];
  });
}
