import type { Field, FieldLimits, FieldType } from "../../schemas/field.ts";
import type { Finding } from "../report.ts";
import type { GateSubject } from "./common.ts";
import { gateFinding, isBlank } from "./common.ts";

// gate/field-complete: every Field describes all five attributes. The literal `none` counts as
// described; a missing key, blank text or an empty `limits: {}` does not. Each `limits` key must
// also fit the Field's type (e.g. `maxSizeMb` only on a file Field).

const RULE = "gate/field-complete";
const ATTRIBUTES = ["type", "mandatory", "limits", "format", "default"] as const;
type Attribute = (typeof ATTRIBUTES)[number];
const EMPTY_LIMITS_NOTE = "limits (limits: {} describes nothing)";

const TEXT_LIKE: readonly FieldType[] = ["text", "email", "phone"];
const RANGED: readonly FieldType[] = ["number", "integer", "decimal", "date", "datetime", "time"];

/** The Field types each `limits` key applies to. */
const LIMIT_TYPES: Readonly<Record<keyof FieldLimits, readonly FieldType[]>> = {
  minLength: TEXT_LIKE,
  maxLength: TEXT_LIKE,
  min: RANGED,
  max: RANGED,
  maxItems: ["list"],
  maxSizeMb: ["file"],
  allowed: ["enum", "list"],
};

function isEmptyLimits(field: Field): boolean {
  return typeof field.limits === "object" && Object.keys(field.limits).length === 0;
}

function isMissing(field: Field, attribute: Attribute): boolean {
  const value = field[attribute];
  if (value === undefined) return true;
  if (attribute === "limits") return isEmptyLimits(field);
  return typeof value === "string" && isBlank(value);
}

function needsOf(field: Field): string[] {
  return ATTRIBUTES.filter((attribute) => isMissing(field, attribute)).map((attribute) =>
    attribute === "limits" && isEmptyLimits(field) ? EMPTY_LIMITS_NOTE : attribute,
  );
}

/** `limits` keys that do not apply to the Field's type, in schema order. */
function misfitLimits(field: Field): string[] {
  const { limits } = field;
  if (limits === undefined || limits === "none") return [];
  return (Object.keys(LIMIT_TYPES) as (keyof FieldLimits)[]).filter(
    (key) => limits[key] !== undefined && !LIMIT_TYPES[key].includes(field.type),
  );
}

function problemsOf(field: Field): string[] {
  const needs = needsOf(field);
  const misfits = misfitLimits(field);
  const verb = misfits.length === 1 ? "does" : "do";
  return [
    ...(needs.length > 0 ? [`needs ${needs.join(", ")}`] : []),
    ...(misfits.length > 0
      ? [`limits ${misfits.join(", ")} ${verb} not fit type ${field.type}`]
      : []),
  ];
}

export function checkFieldComplete(subject: GateSubject): Finding[] {
  const { contract } = subject;
  if (contract === undefined) return [];
  return contract.value.requirements.flatMap((requirement, i) =>
    (requirement.fields ?? []).flatMap((field, j) => {
      const problems = problemsOf(field);
      if (problems.length === 0) return [];
      const path = ["requirements", i, "fields", j];
      return [gateFinding(contract, RULE, path, field.id, problems.join("; "))];
    }),
  );
}
