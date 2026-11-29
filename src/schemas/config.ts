import { z } from "zod";
import { Language, SchemaVersion } from "./common.ts";

// `.continuum/config.yaml`: repo-wide settings. Kept minimal on purpose; Required Reviewers
// arrive with the Review Surface in Phase 4.

export const Config = z.strictObject({
  schemaVersion: SchemaVersion,
  /** Language Contracts are written and rendered in. */
  language: Language,
});
export type Config = z.infer<typeof Config>;
