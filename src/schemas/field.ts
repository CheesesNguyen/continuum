import { z } from "zod";
import { FieldId, NonEmptyText, Provenance } from "./common.ts";

// A Field is described by five attributes: type, mandatory, limits, format and default. A missing
// key means "not yet described" (the Readiness Gate reports it); the literal `none` means the BA
// stated there is nothing to describe. Behaviour around a Field belongs in acceptance criteria.

/** Written by the BA to say an attribute deliberately has no value. */
export const NONE = "none";
const None = z.literal(NONE);

export const FIELD_TYPES = [
  "text",
  "number",
  "integer",
  "decimal",
  "boolean",
  "date",
  "datetime",
  "time",
  "email",
  "phone",
  "enum",
  "file",
  "reference",
  "list",
] as const;

export const FieldType = z.enum(FIELD_TYPES);
export type FieldType = z.infer<typeof FieldType>;

const Count = z.int().nonnegative();

export const FieldLimits = z.strictObject({
  minLength: Count.optional(),
  maxLength: Count.optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  maxItems: Count.optional(),
  maxSizeMb: z.number().positive().optional(),
  /** The allowed values of an `enum` Field, as shown to users. */
  allowed: z.array(NonEmptyText).min(1).optional(),
});
export type FieldLimits = z.infer<typeof FieldLimits>;

export const Field = z.strictObject({
  id: FieldId,
  name: NonEmptyText,
  type: FieldType,
  mandatory: z.boolean().optional(),
  limits: z.union([None, FieldLimits]).optional(),
  format: z.union([None, NonEmptyText]).optional(),
  default: z.union([None, NonEmptyText, z.number(), z.boolean()]).optional(),
  provenance: Provenance,
});
export type Field = z.infer<typeof Field>;
