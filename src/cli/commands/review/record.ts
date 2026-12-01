import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Finding } from "../../../gate/report.ts";
import { UnsafePathError } from "../../../io/atomic-write.ts";
import { classify, fileError, unreadable } from "../../../io/listing.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import { writeReviewState } from "../../../io/review-write.ts";
import { workInputProblem } from "../../../io/work-dir.ts";
import { loadYaml } from "../../../io/yaml.ts";
import { buildPageVersionPlan, reviewPlanText } from "../../../review/plan.ts";
import type { ReviewResultInput } from "../../../schemas/review-plan.ts";
import { ReviewResultInput as ReviewResultSchema } from "../../../schemas/review-plan.ts";
import type { Publication, ReviewState } from "../../../schemas/review-state.ts";
import { utcSeconds } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../../load-feature.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../../output.ts";

// `continuum review record <feature> --input <file|-> [--json]` (P4-11): records the result of a
// review publish plan in `state/review.yaml`: the bound page, the publisher and which page
// version holds which Contract Version. Bookkeeping only, never Sign-off evidence: the trusted
// check re-reads all of it from Confluence (`ready --evidence`). A result without a page
// version (a create result may carry none, gap G1) records nothing and prints a `page.version`
// plan; the agent records again with the version it reads. Refuses another page or publisher
// than the recorded one, and a page version not above the last recorded one (a page version
// never goes back). The same result twice changes nothing.

export interface ReviewRecordOptions {
  readonly input: string;
  readonly json?: boolean;
}

const STDIN_INPUT = "-";
const STDIN_LABEL = "<stdin>";
const NOT_RECORDED = "nothing recorded: fix the problems above first";

type Output = { readonly context: CliContext; readonly isJson: boolean };
type ReadResult =
  | { readonly kind: "text"; readonly label: string; readonly text: string }
  | { readonly kind: "failed"; readonly finding: Finding };

async function readInput(input: string, context: CliContext): Promise<ReadResult> {
  if (input === STDIN_INPUT) {
    const text = await (context.readStdin?.() ?? Promise.resolve(""));
    return { kind: "text", label: STDIN_LABEL, text };
  }
  const read = context.readText ?? ((path: string) => readFile(path, "utf8"));
  try {
    return { kind: "text", label: input, text: await read(resolve(context.cwd, input)) };
  } catch (error) {
    const failure =
      classify(error) === "absent"
        ? fileError(input, "file-missing", "file not found")
        : unreadable(input, error);
    return { kind: "failed", finding: loadErrorToFinding(failure) };
  }
}

function refuseFindings(output: Output, findings: readonly Finding[]): number {
  output.context.writeOut(
    output.isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), NOT_RECORDED, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

const finding = (file: string, rule: string, message: string): Finding => ({
  rule,
  kind: "invalid",
  file,
  message,
});

/** Why the result does not fit the recorded state, or undefined. */
function conflict(state: ReviewState, result: ReviewResultInput, label: string) {
  if (result.pageId !== state.pageId) {
    const message = `page ${result.pageId} is not the feature's page ${state.pageId}; a feature has one Review Surface page`;
    return finding(label, "review/page-changed", message);
  }
  if (result.publishedBy !== state.publishedBy) {
    const message = `publisher ${JSON.stringify(result.publishedBy)} is not the recorded publisher ${JSON.stringify(state.publishedBy)}`;
    return finding(label, "review/publisher-changed", message);
  }
  return undefined;
}

type Outcome =
  | { readonly kind: "unchanged" }
  | { readonly kind: "append"; readonly state: ReviewState }
  | { readonly kind: "refused"; readonly finding: Finding };

/** The state after recording `result` (which carries a page version), or why not. */
function nextState(
  feature: LoadedFeature,
  result: ReviewResultInput & { readonly pageVersion: number },
  publication: Publication,
  label: string,
): Outcome {
  const state = feature.reviewState?.value;
  if (state === undefined) {
    const { pageId, publishedBy } = result;
    const fresh: ReviewState = {
      schemaVersion: 1,
      feature: feature.id,
      pageId,
      publishedBy,
      publications: [publication],
    };
    return { kind: "append", state: fresh };
  }
  const problem = conflict(state, result, label);
  if (problem !== undefined) return { kind: "refused", finding: problem };
  const last = state.publications.at(-1);
  const isSame =
    last?.contractVersion === result.contractVersion && last.pageVersion === result.pageVersion;
  if (isSame) return { kind: "unchanged" };
  if (last !== undefined && result.pageVersion <= last.pageVersion) {
    const message = `page version ${String(result.pageVersion)} is not above the last recorded page version ${String(last.pageVersion)} (${last.contractVersion}); a page version never goes back`;
    return { kind: "refused", finding: finding(label, "review/page-version-regressed", message) };
  }
  return {
    kind: "append",
    state: { ...state, publications: [...state.publications, publication] },
  };
}

function reportRecorded(output: Output, data: Record<string, unknown>, text: string): number {
  output.context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : text);
  return EXIT_OK;
}

async function recordResult(
  root: string,
  feature: LoadedFeature,
  read: { readonly label: string; readonly value: ReviewResultInput },
  output: Output,
): Promise<number> {
  const result = read.value;
  const version = feature.versions.find((v) => v.value.version === result.contractVersion)?.value;
  if (version === undefined) {
    const message = `unknown version ${JSON.stringify(result.contractVersion)}: no versions/${result.contractVersion}.yaml in feature ${JSON.stringify(feature.id)}`;
    writeUsageError(output.context, output.isJson, "usage/unknown-version", message);
    return EXIT_USAGE;
  }
  const base = { feature: feature.id, version: result.contractVersion };
  const { pageVersion } = result;
  if (pageVersion === undefined) {
    const plan = buildPageVersionPlan(feature.id, result.contractVersion, result.pageId);
    const text = `nothing recorded: the result has no page version; read it, then record again:\n${reviewPlanText(plan)}`;
    return reportRecorded(output, { ...base, recorded: false, plan }, text);
  }
  const now = output.context.now?.() ?? new Date();
  const publication: Publication = {
    contractVersion: result.contractVersion,
    contentHash: version.contentHash,
    pageVersion,
    recordedAt: utcSeconds(now),
  };
  const outcome = nextState(feature, { ...result, pageVersion }, publication, read.label);
  if (outcome.kind === "refused") return refuseFindings(output, [outcome.finding]);
  const file = `${feature.dir}/state/review.yaml`;
  if (outcome.kind === "unchanged") {
    const text = `already recorded: ${result.contractVersion} as page version ${String(pageVersion)}\n`;
    return reportRecorded(output, { ...base, recorded: false, file, pageVersion }, text);
  }
  try {
    await writeReviewState(root, outcome.state);
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    const message = `${escapeControls(error.message)}; review record never writes there`;
    writeUsageError(output.context, output.isJson, "usage/unsafe-path", message);
    return EXIT_USAGE;
  }
  const text = `recorded ${feature.id} ${result.contractVersion} as page version ${String(pageVersion)}: ${file}\n`;
  return reportRecorded(output, { ...base, recorded: true, file, pageVersion }, text);
}

/** Exit 3 (`plan/unsafe-path`) for an `--input` link or unsafe work folder; else undefined. */
async function refuseUnsafeInput(root: string, input: string, output: Output) {
  if (input === STDIN_INPUT) return undefined;
  const problem = await workInputProblem(root, resolve(output.context.cwd, input));
  if (problem === undefined) return undefined;
  const message = `${escapeControls(problem)}; nothing recorded`;
  writeUsageError(output.context, output.isJson, "plan/unsafe-path", message);
  return EXIT_USAGE;
}

export async function runReviewRecord(
  featureId: string,
  options: ReviewRecordOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const loaded = await loadFeature(featureId, output.isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, output.isJson, context, NOT_RECORDED);
  if (refused !== undefined) return refused;
  const unsafe = await refuseUnsafeInput(repo.root, options.input, output);
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(options.input, context);
  if (read.kind === "failed") return refuseFindings(output, [read.finding]);
  const parsed = loadYaml(read.text, ReviewResultSchema, read.label);
  if (!parsed.ok) return refuseFindings(output, parsed.errors.map(loadErrorToFinding));
  return recordResult(repo.root, feature, { label: read.label, value: parsed.value }, output);
}
