import { testImpact } from "../../../diff/test-impact.ts";
import type { FlaggedCase } from "../../../diff/test-impact.ts";
import { latestVersionOf, refuseBadFeatureId } from "../dev/start.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK } from "../../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../../load-feature.ts";
import { jsonEnvelope } from "../../output.ts";
import { testerStateOf } from "./start.ts";

// `continuum tester status <feature> [--json]` (SC3, TST-03): read-only view of the Tester Step,
// the Test Spec's Contract Version, the cases flagged by a Contract Change since that version, and
// the uncovered acceptance criteria and the open Defects.

export interface TesterStatusOptions {
  readonly json?: boolean;
}

const NOT_SHOWN = "status not shown: fix the problems above first";

interface TesterStatusData {
  readonly feature: string;
  readonly currentStep: string | null;
  readonly contractVersion: string | null;
  readonly testSpecVersion: string | null;
  readonly latestVersion: string | null;
  readonly flagged: readonly FlaggedCase[];
  readonly uncovered: readonly string[];
  readonly openDefects: readonly OpenDefect[];
}

interface OpenDefect {
  readonly id: string;
  readonly classification: string;
  readonly testCaseId: string;
  readonly acId: string;
}

function formatText(data: TesterStatusData): string {
  const stepVersion =
    data.contractVersion === null ? "" : ` on Contract Version ${data.contractVersion}`;
  const latest =
    data.latestVersion === null ? "" : ` (latest Contract Version: ${data.latestVersion})`;
  const lines = [
    `Tester Step: ${data.currentStep ?? "none"}${stepVersion}`,
    `Test Spec: ${data.testSpecVersion ?? "none"}${latest}`,
  ];
  if (data.flagged.length === 0) {
    lines.push("Flagged cases: none");
  } else {
    lines.push(`Flagged cases (${String(data.flagged.length)}):`);
    for (const item of data.flagged) {
      const reasons = item.acs.map((ac) => `${ac.ac} (${ac.change})`).join(", ");
      lines.push(`  ${item.id}: ${reasons}`);
    }
  }
  if (data.uncovered.length === 0) {
    lines.push("Uncovered ACs: none");
  } else {
    lines.push(`Uncovered ACs (${String(data.uncovered.length)}): ${data.uncovered.join(", ")}`);
  }
  if (data.openDefects.length === 0) {
    lines.push("Open Defects: none");
  } else {
    lines.push(`Open Defects (${String(data.openDefects.length)}):`);
    for (const d of data.openDefects) {
      lines.push(`  ${d.id}: ${d.classification}, ${d.testCaseId} (${d.acId})`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export async function runTesterStatus(
  feature: string,
  options: TesterStatusOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const output = { context, isJson };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  const loaded = await loadFeature(feature, isJson, context);
  if (typeof loaded === "number") return loaded;
  const refused = refuseInvalid(loaded.repo, isJson, context, NOT_SHOWN);
  if (refused !== undefined) return refused;

  const state = testerStateOf(loaded.feature);
  const spec = loaded.feature.testSpec?.value;
  const latest = latestVersionOf(loaded.feature);
  const fromContract =
    spec === undefined
      ? undefined
      : loaded.feature.versions.find((v) => v.value.version === spec.contractVersion)?.value
          .contract;
  const toContract =
    latest === undefined
      ? undefined
      : loaded.feature.versions.find((v) => v.value.version === latest)?.value.contract;

  let flagged: readonly FlaggedCase[] = [];
  let uncovered: readonly string[] = [];
  if (spec !== undefined && fromContract !== undefined && toContract !== undefined) {
    const impact = testImpact(spec, fromContract, toContract);
    flagged = impact.flagged;
    uncovered = impact.uncovered;
  } else if (toContract !== undefined) {
    const listed = new Set<string>(spec?.cases.flatMap((c) => c.acs) ?? []);
    uncovered = toContract.requirements
      .flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id))
      .filter((id) => !listed.has(id));
  }

  const data: TesterStatusData = {
    feature,
    currentStep: state?.currentStep ?? null,
    contractVersion: state?.contractVersion ?? null,
    testSpecVersion: spec?.contractVersion ?? null,
    latestVersion: latest ?? null,
    flagged,
    uncovered,
    openDefects: loaded.feature.defects
      .filter((d) => d.value.status === "open")
      .map((d) => ({
        id: d.value.id,
        classification: d.value.classification,
        testCaseId: d.value.testCaseId,
        acId: d.value.acId,
      })),
  };
  context.writeOut(isJson ? jsonEnvelope(true, data, []) : formatText(data));
  return EXIT_OK;
}
