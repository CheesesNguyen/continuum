import { classifyVersions } from "../diff/classify.ts";
import type { ClassifiedItem } from "../diff/classify.ts";
import { plural } from "../render/plural.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";

// The pull request body of a publish plan (F4). English only and golden-tested. It holds no
// user free text — only the feature ID, item IDs, counts and hashes — so nothing from a
// Contract can inject Markdown or commands. No clock value other than `publishedAt`.

export interface OpenCounts {
  readonly escalations: number;
  readonly defects: number;
}

export interface PrBodyInput {
  readonly feature: string;
  readonly version: ContractVersion;
  /** The version before `version`; absent for v1. */
  readonly previous: ContractVersion | undefined;
  /** Every Decision of the feature; classification Decisions for this pair apply. */
  readonly decisions: readonly Decision[];
  readonly open: OpenCounts;
}

const MANUAL_MERGE =
  "A DEV merges this pull request by hand; automatic merging arrives in Phase 4.";

function readinessText(version: ContractVersion): string {
  const { passed, findings } = version.readiness;
  return passed ? "passed" : `failed, ${plural(findings, "finding")}`;
}

function openLine(version: ContractVersion, open: OpenCounts): string {
  const questions = version.contract.openQuestions.filter((q) => q.resolvedBy == null).length;
  const counts = [
    plural(questions, "Open Question"),
    plural(open.escalations, "Escalation"),
    plural(open.defects, "Defect"),
  ];
  return `- Open: ${counts.join(", ")}`;
}

const itemRow = (item: ClassifiedItem): string =>
  `| ${item.itemId} | ${item.change} | ${item.aspects.join(", ")} | ${item.outcome} |`;

function changeLines(input: PrBodyInput): string[] {
  const { previous, version } = input;
  if (previous === undefined) return ["### Changes", "", "First version: nothing to compare."];
  const refs = { from: previous.version, to: version.version };
  const result = classifyVersions(previous.contract, version.contract, input.decisions, refs);
  const heading = `### Changes since ${previous.version}`;
  if (result.items.length === 0) return [heading, "", "No item differs."];
  return [
    heading,
    "",
    "| Item | Change | Parts | Outcome |",
    "| --- | --- | --- | --- |",
    ...result.items.map(itemRow),
    "",
    `Overall: ${result.overall}.`,
  ];
}

export function prBody(input: PrBodyInput): string {
  const { version } = input;
  const lines = [
    `## ${input.feature} Contract ${version.version}`,
    "",
    `- Content hash: \`${version.contentHash}\``,
    `- Published at: ${version.publishedAt}`,
    `- Readiness Gate: ${readinessText(version)}`,
    openLine(version, input.open),
    "",
    ...changeLines(input),
    "",
    MANUAL_MERGE,
    "",
  ];
  return lines.join("\n");
}
