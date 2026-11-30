import { z } from "zod";
import { Language, SchemaVersion } from "./common.ts";

// `.continuum/config.yaml`: repo-wide settings. Kept minimal on purpose; Required Reviewers
// arrive with the Review Surface in Phase 4.

/** The Slots of the BA Workflow that a team may bind to another skill (F2). */
export const SLOT_NAMES = ["elicit", "decompose", "resolve-review"] as const;
export type SlotName = (typeof SLOT_NAMES)[number];

const SLOT_BINDING_MAX_LENGTH = 64;

/** A skill or command name such as `speckit-clarify`; dots stay allowed for other toolkits. */
const SlotBinding = z
  .string()
  .max(SLOT_BINDING_MAX_LENGTH)
  .regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/, {
    error: "must be a lowercase skill or command name such as speckit-clarify",
  });

/** Team bindings only; personal bindings and the full Slot Brief arrive in Phase 7. */
export const SlotBindings = z.strictObject({
  elicit: SlotBinding.optional(),
  decompose: SlotBinding.optional(),
  "resolve-review": SlotBinding.optional(),
});
export type SlotBindings = z.infer<typeof SlotBindings>;

export const Config = z.strictObject({
  schemaVersion: SchemaVersion,
  /** Language Contracts are written and rendered in. */
  language: Language,
  /** Team bindings from a Slot to a skill; an unbound Slot uses its Base Skill. */
  slots: SlotBindings.optional(),
});
export type Config = z.infer<typeof Config>;
