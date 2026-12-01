import { writePageBody } from "../../../io/review-write.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import { carriedComments } from "../../../review/ledger.ts";
import { buildReviewPublishPlan, reviewPlanText } from "../../../review/plan.ts";
import { renderPage } from "../../../review/render-page.ts";
import type { Config } from "../../../schemas/config.ts";
import type { ContractVersion } from "../../../schemas/contract-version.ts";
import type { ReviewPublishPlan } from "../../../schemas/review-plan.ts";
import { latestVersion } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../../output.ts";

// `continuum review publish <feature> --as <username> [--json]` (P4-11, REV-01, SC1): renders
// the latest Contract Version as the Review Surface page, writes it to
// `.continuum/.work/review/page-body.xhtml` (W0-3) and prints the review plan the BA Workflow
// Skill carries out through the person's own mcp-atlassian. The CLI never calls Confluence. The
// first publish creates the page; once `review record` has bound a page, it is updated. The
// result goes back through `review record`. Exit 2 while any file is invalid, 3 without a
// `review` config or a published version, for an unsafe argument or an unsafe body path.

export interface ReviewPublishOptions {
  readonly as: string;
  readonly json?: boolean;
}

const NOT_WRITTEN = "nothing written: fix the problems above first";
/** Stands in for the body path until it is written, so an unsafe argument writes nothing. */
const PROBE_BODY = "/page-body.xhtml";

const planHeading = (feature: string, version: string): string =>
  `review plan for ${feature} ${version} (the BA Workflow Skill carries it out through the Atlassian MCP server; continuum never calls Confluence):`;

type Output = { readonly context: CliContext; readonly isJson: boolean };

function refuse(output: Output, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

function refuseArguments(output: Output, unsafe: readonly string[]): number {
  const names = unsafe.map((value) => JSON.stringify(value)).join(", ");
  const message = `a review plan argument has characters outside [A-Za-z0-9._/@:=-] or starts with -: ${names}; nothing was written`;
  return refuse(output, "plan/unsafe-argument", message);
}

/** The page body of `version`: its Contract, with the ledger's unresolved comments carried. */
function bodyOf(feature: LoadedFeature, version: ContractVersion, config: Config): string {
  const ledger = feature.commentLedger?.value;
  return renderPage({
    contract: version.contract,
    language: config.language,
    contractVersion: version.version,
    contentHash: version.contentHash,
    carriedComments: ledger === undefined ? [] : carriedComments(ledger),
  });
}

function report(output: Output, plan: ReviewPublishPlan): void {
  const { context, isJson } = output;
  if (isJson) {
    const data = {
      feature: plan.feature,
      version: plan.version,
      bodyFile: plan.bodyFile.path,
      plan,
    };
    context.writeOut(jsonEnvelope(true, data, []));
    return;
  }
  context.writeOut(`${planHeading(plan.feature, plan.version)}\n${reviewPlanText(plan)}`);
}

interface Publishing {
  readonly root: string;
  readonly feature: LoadedFeature;
  readonly config: Config & { readonly review: NonNullable<Config["review"]> };
  readonly latest: ContractVersion;
}

/** Loads the feature; refuses invalid files, a missing review config or no published version. */
async function prepare(featureId: string, output: Output): Promise<Publishing | number> {
  const loaded = await loadFeature(featureId, output.isJson, output.context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, output.isJson, output.context, NOT_WRITTEN);
  if (refused !== undefined) return refused;
  // No invalid finding, so config.yaml loaded.
  const config = (repo.config as NonNullable<typeof repo.config>).value;
  const { review } = config;
  if (review === undefined) {
    const message = "config.yaml has no review section (edition, spaceKey); add it first";
    return refuse(output, "usage/no-review-config", message);
  }
  const latest = latestVersion(feature.versions.map((source) => source.value));
  if (latest === undefined) {
    const message = `feature ${JSON.stringify(feature.id)} has no published version; run publish first`;
    return refuse(output, "usage/no-version", message);
  }
  return { root: repo.root, feature, config: { ...config, review }, latest };
}

export async function runReviewPublish(
  featureId: string,
  options: ReviewPublishOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const job = await prepare(featureId, output);
  if (typeof job === "number") return job;
  const { root, feature, config, latest } = job;
  const planFor = (bodyFile: string) =>
    buildReviewPublishPlan({
      feature: feature.id,
      version: latest.version,
      contentHash: latest.contentHash,
      review: config.review,
      publisher: options.as,
      pageId: feature.reviewState?.value.pageId,
      bodyFile,
    });
  const probe = planFor(PROBE_BODY);
  if ("unsafe" in probe) return refuseArguments(output, probe.unsafe);
  const written = await writePageBody(root, bodyOf(feature, latest, config));
  if (written.kind === "unsafe") {
    const message = `${escapeControls(written.message)}; nothing was published`;
    return refuse(output, "plan/unsafe-path", message);
  }
  const plan = planFor(written.path);
  if ("unsafe" in plan) return refuseArguments(output, plan.unsafe);
  report(output, plan);
  return EXIT_OK;
}
