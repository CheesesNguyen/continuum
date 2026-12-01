import type { LoadedFeature } from "../../../io/repo.ts";
import type { Config } from "../../../schemas/config.ts";
import type { ContractVersion } from "../../../schemas/contract-version.ts";
import type { ReviewState } from "../../../schemas/review-state.ts";
import { loadFeature, refuseInvalid } from "../../load-feature.ts";
import type { Output } from "./input.ts";
import { refuseUsage } from "./input.ts";

// What `review pull`, `edits` and `map` start from: the feature loaded, every file valid, a
// bound page, and the Contract Version the page shows now (the last recorded publication).

export interface Reviewing {
  readonly root: string;
  readonly feature: LoadedFeature;
  readonly config: Config;
  readonly state: ReviewState;
  /** The Contract Version the page shows now. */
  readonly shown: ContractVersion;
}

/** Loads the feature, or returns the exit code after writing why not. */
export async function prepareReviewing(
  featureId: string,
  output: Output,
  trailer: string,
): Promise<Reviewing | number> {
  const loaded = await loadFeature(featureId, output.isJson, output.context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, output.isJson, output.context, trailer);
  if (refused !== undefined) return refused;
  const state = feature.reviewState?.value;
  if (state === undefined) {
    const message = `feature ${JSON.stringify(feature.id)} has no state/review.yaml: publish it for review and run review record first`;
    return refuseUsage(output, "usage/no-review-state", message);
  }
  // No invalid finding, so config.yaml loaded; `publications` has at least one entry.
  const config = (repo.config as NonNullable<typeof repo.config>).value;
  const last = state.publications.at(-1);
  const shown = feature.versions.find((v) => v.value.version === last?.contractVersion)?.value;
  if (shown === undefined) {
    const message = `the recorded publication ${JSON.stringify(last?.contractVersion)} has no version file`;
    return refuseUsage(output, "usage/unknown-version", message);
  }
  return { root: repo.root, feature, config, state, shown };
}
