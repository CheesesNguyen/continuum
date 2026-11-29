import { z } from "zod";
import {
  ContentHash,
  ContractVersionRef,
  FeatureId,
  NonEmptyText,
  ReviewerId,
  SchemaVersion,
  UtcDateTime,
} from "./common.ts";

// `signoffs/<reviewerId>--v<N>.yaml`: a repo mirror of one Required Reviewer's Sign-off of
// one Contract Version. A Sign-off is confirmed on the Review Surface (Phase 4), never by a file
// an agent can write: a repo record can never by itself make a Contract Version Contract Ready.
// Hence `verification` is the literal `unverified` in Phase 1.

export const SIGNOFF_VERIFICATION = "unverified";

export const SignoffRecord = z.strictObject({
  schemaVersion: SchemaVersion,
  feature: FeatureId,
  /** The Required Reviewer's slug; the file name is `<reviewerId>--v<N>.yaml`. */
  reviewerId: ReviewerId,
  /** The Required Reviewer's display name. */
  reviewer: NonEmptyText,
  contractVersion: ContractVersionRef,
  /** The content hash of the Contract Version that was signed off. */
  contentHash: ContentHash,
  recordedAt: UtcDateTime,
  verification: z.literal(SIGNOFF_VERIFICATION),
});
export type SignoffRecord = z.infer<typeof SignoffRecord>;
