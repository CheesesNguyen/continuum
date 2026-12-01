import type { ContentHash, ContractVersionRef, FeatureId } from "../schemas/common.ts";
import type {
  ReviewPlan,
  ReviewPlanStep,
  ReviewPublishPlan,
  ReviewPublishStep,
  ReviewVersionPlan,
} from "../schemas/review-plan.ts";
import { AbsoluteFile, SafeArgument } from "../schemas/review-plan.ts";
import { ConfluenceId } from "../schemas/review-state.ts";

// Builds the review plans (P4-11, REV-01): the abstract Review Surface ops `review publish` and
// `review record` emit. Pure and deterministic. The first publish creates the page (no version
// comment, W0-4), restricts editing to the publisher and labels it; a later one updates the
// bound page with a version comment and restricts it again. The restrict op keeps the page's
// view restrictions: the skill reads them first and passes them back (W0-2).

const SCHEMA_VERSION = 1;
const PAGE_LABEL = "continuum";
const TITLE_PREFIX = "continuum:";

export interface ReviewPublishInput {
  readonly feature: FeatureId;
  readonly version: ContractVersionRef;
  readonly contentHash: ContentHash;
  readonly review: { readonly spaceKey: string; readonly parentPageId?: string | undefined };
  /** The publisher's Confluence username: the only account allowed to edit the page. */
  readonly publisher: string;
  /** The bound page from `state/review.yaml`; undefined before the first publish. */
  readonly pageId: string | undefined;
  /** The page body file, absolute with `/` separators. */
  readonly bodyFile: string;
}

/** The input values that would not pass the plan schema, sorted; empty when all pass. */
function unsafeValues(input: ReviewPublishInput): string[] {
  const checks: readonly (readonly [
    string | undefined,
    { safeParse: (v: unknown) => { success: boolean } },
  ])[] = [
    [input.review.spaceKey, SafeArgument],
    [input.review.parentPageId, ConfluenceId],
    [input.publisher, SafeArgument],
    [input.pageId, ConfluenceId],
    [input.bodyFile, AbsoluteFile],
  ];
  const bad = checks.flatMap(([value, schema]) =>
    value === undefined || schema.safeParse(value).success ? [] : [value],
  );
  return [...new Set(bad)].sort();
}

function upsertStep(input: ReviewPublishInput, title: string): ReviewPublishStep {
  const content = { contentFormat: "storage" as const, contentFile: input.bodyFile };
  if (input.pageId === undefined) {
    const parent =
      input.review.parentPageId === undefined ? {} : { parentId: input.review.parentPageId };
    return {
      id: "upsert",
      op: "page.upsert",
      args: { mode: "create", spaceKey: input.review.spaceKey, title, ...parent, ...content },
    };
  }
  const versionComment = `continuum/${input.feature}/${input.version}`;
  return {
    id: "upsert",
    op: "page.upsert",
    args: { mode: "update", pageId: input.pageId, title, ...content, versionComment },
  };
}

/** The review publish plan, or the input values outside the safe class (nothing is emitted). */
export function buildReviewPublishPlan(
  input: ReviewPublishInput,
): ReviewPublishPlan | { readonly unsafe: readonly string[] } {
  const unsafe = unsafeValues(input);
  if (unsafe.length > 0) return { unsafe };
  const title = `${TITLE_PREFIX}${input.feature}`;
  const pageId = input.pageId ?? { fromStep: "upsert" as const };
  const restrict: ReviewPublishStep = {
    id: "restrict",
    op: "page.restrict",
    args: { pageId, editUsers: [input.publisher], editGroups: [], read: "keep" },
    ifFails: "continue",
  };
  const label: ReviewPublishStep = {
    id: "label",
    op: "page.label",
    args: { pageId, name: PAGE_LABEL },
    ifFails: "continue",
  };
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: "review-publish",
    feature: input.feature,
    version: input.version,
    contentHash: input.contentHash,
    bodyFile: { path: input.bodyFile, written: true },
    // The label is set once, when the page is created.
    steps: [upsertStep(input, title), restrict, ...(input.pageId === undefined ? [label] : [])],
  };
}

/** Reads the page's version, for a create result that carried none (gap G1). */
export function buildPageVersionPlan(
  feature: FeatureId,
  version: ContractVersionRef,
  pageId: string,
): ReviewVersionPlan {
  return {
    schemaVersion: SCHEMA_VERSION,
    kind: "review-version",
    feature,
    version,
    steps: [{ id: "version", op: "page.version", args: { pageId } }],
  };
}

function argText(value: unknown): string {
  if (Array.isArray(value)) return value.map(argText).join(",");
  if (typeof value === "object" && value !== null && "fromStep" in value) {
    return `<${String(value.fromStep)}>`;
  }
  return String(value);
}

function stepText(step: ReviewPlanStep): string {
  const args = Object.entries(step.args).map(([key, value]) => `${key}=${argText(value)}`);
  const fallback = "ifFails" in step ? ` (if it fails: ${step.ifFails})` : "";
  return `  ${step.id}: ${[step.op, ...args].join(" ")}${fallback}\n`;
}

/** The plan as text for a person: the body file written first, then one line per step. */
export function reviewPlanText(plan: ReviewPlan): string {
  const written =
    plan.kind === "review-publish" ? [`  written by continuum: ${plan.bodyFile.path}\n`] : [];
  return [...written, ...plan.steps.map(stepText)].join("");
}
