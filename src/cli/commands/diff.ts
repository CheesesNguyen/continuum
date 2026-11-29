import type { Classification, ClassifiedItem } from "../../diff/classify.ts";
import { classifyVersions } from "../../diff/classify.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import type { Contract } from "../../schemas/contract.ts";
import { latestVersion } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, writeUsageError } from "../output.ts";

// `continuum diff <feature> [from] [to] [--json]` (CTRT-08): every difference between two
// Contract Versions, each classified as a Change or a Clarification, with the Decision that
// decided it. `from` defaults to the latest published version, `to` to the working draft
// (`contract.yaml`, named `draft`). Information, not a Gate: exit 0 whatever the outcome; exit 2
// while any file is invalid (as `status` and `publish`), exit 3 for an unknown feature or version.

export interface DiffOptions {
  readonly json?: boolean;
}

/** The name of the working draft on either side of a diff. */
export const DRAFT = "draft";

const NOT_COMPARED = "nothing compared: fix the problems above first";

interface Problem {
  readonly rule: string;
  readonly message: string;
}
interface Side {
  readonly name: string;
  readonly contract: Contract;
}

/** The Contract a side names: `draft` or a published `v<N>`. */
function sideOf(feature: LoadedFeature, name: string): Side | Problem {
  if (name === DRAFT) {
    // Only called once the repo has no invalid finding, so contract.yaml loaded.
    return { name, contract: (feature.contract as NonNullable<LoadedFeature["contract"]>).value };
  }
  const version = feature.versions.find((source) => source.value.version === name);
  if (version !== undefined) return { name, contract: version.value.contract };
  const message = `unknown version ${JSON.stringify(name)}: no versions/${name}.yaml in feature ${JSON.stringify(feature.id)}`;
  return { rule: "usage/unknown-version", message };
}

/** Both sides, with `from` defaulting to the latest version and `to` to the draft. */
function sidesOf(
  feature: LoadedFeature,
  from: string | undefined,
  to: string | undefined,
): readonly [Side, Side] | Problem {
  const latest = latestVersion(feature.versions.map((source) => source.value))?.version;
  const fromName = from ?? latest;
  if (fromName === undefined) {
    const message = `feature ${JSON.stringify(feature.id)} has no published version to compare the draft with; run publish first`;
    return { rule: "usage/no-version", message };
  }
  const before = sideOf(feature, fromName);
  if ("rule" in before) return before;
  const after = sideOf(feature, to ?? DRAFT);
  return "rule" in after ? after : [before, after];
}

/** `REQ-001.AC-02 modified [state, response] → change (DEC-…)`. */
function itemLine(item: ClassifiedItem): string {
  const aspects = item.aspects.length === 0 ? "" : ` [${item.aspects.join(", ")}]`;
  const decision = item.decidedBy === undefined ? "" : ` (${item.decidedBy})`;
  return `${item.itemId} ${item.change}${aspects} → ${item.outcome}${decision}`;
}

function textReport(featureId: string, sides: readonly [Side, Side], result: Classification) {
  const header = `${featureId}: ${sides[0].name} → ${sides[1].name}`;
  const body = [header, ...result.items.map(itemLine), `overall: ${result.overall}`];
  return `${body.map(escapeControls).join("\n")}\n`;
}

export interface DiffVersions {
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

export async function runDiff(
  featureId: string,
  versions: DiffVersions,
  options: DiffOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_COMPARED);
  if (refused !== undefined) return refused;
  const sides = sidesOf(feature, versions.from, versions.to);
  if ("rule" in sides) {
    writeUsageError(context, isJson, sides.rule, sides.message);
    return EXIT_USAGE;
  }
  const decisions = feature.decisions.map((source) => source.value);
  const [before, after] = sides;
  const refs = { from: before.name, to: after.name };
  const result = classifyVersions(before.contract, after.contract, decisions, refs);
  context.writeOut(isJson ? jsonEnvelope(true, result, []) : textReport(feature.id, sides, result));
  return EXIT_OK;
}
