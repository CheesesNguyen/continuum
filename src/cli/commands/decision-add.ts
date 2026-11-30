import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { checkIntegrity } from "../../gate/integrity.ts";
import type { Finding } from "../../gate/report.ts";
import { sortFindings } from "../../gate/report.ts";
import { createItemIdFactory, defaultRandomHex4 } from "../../ids/item-id.ts";
import { assembleDecision, draftLocator, writeDecision } from "../../io/decision-write.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { classify, fileError, unreadable } from "../../io/listing.ts";
import { workInputProblem } from "../../io/work-dir.ts";
import { loadYaml } from "../../io/yaml.ts";
import { DecisionDraft } from "../../schemas/decision.ts";
import type { CliContext } from "../context.ts";
import { EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../output.ts";

// `continuum decision add <feature> --input <file|-> [--json]` (F5, D2): turns a DecisionDraft
// into one new `decisions/DEC-YYYYMMDD-xxxx.yaml`. It never edits `contract.yaml`: the agent sets
// `resolvedBy` itself, then runs `check`. Refuses, writing nothing, while the feature's files or
// the draft are invalid, or when the Decision would make them invalid.

export interface DecisionAddOptions {
  readonly input: string;
  readonly json?: boolean;
}

const STDIN_INPUT = "-";
const STDIN_LABEL = "<stdin>";
const NOT_RECORDED = "nothing recorded: fix the problems above first";
/** The probe's ID suffix; the real ID is drawn only when the file is written. */
const PROBE_SUFFIX = "0000";
/** Placement rules are about the file's name and location, which a draft does not have yet. */
const PLACEMENT_RULES: ReadonlySet<string> = new Set(["integrity/file-name"]);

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

function refuse(findings: readonly Finding[], isJson: boolean, context: CliContext): number {
  const sorted = sortFindings(findings);
  context.writeOut(
    isJson
      ? jsonEnvelope(false, null, sorted)
      : [...sorted.map(formatFindingLine), NOT_RECORDED, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

/** Findings the Decision would cause in its feature, located in the draft text. */
function candidateFindings(
  feature: LoadedFeature,
  draft: DecisionDraft,
  input: { readonly label: string; readonly text: string; readonly now: Date },
): Finding[] {
  const probeId = createItemIdFactory({ now: () => input.now, randomHex4: () => PROBE_SUFFIX });
  const value = assembleDecision(draft, {
    id: probeId("DEC"),
    feature: feature.id,
    now: input.now,
  });
  const candidate = { file: input.label, value, locate: draftLocator(input.text) };
  const decisions = [...feature.decisions, candidate];
  return checkIntegrity([{ ...feature, decisions }]).filter(
    (finding) =>
      finding.file === input.label &&
      finding.kind === "invalid" &&
      !PLACEMENT_RULES.has(finding.rule),
  );
}

function reportWritten(
  context: CliContext,
  isJson: boolean,
  written: {
    readonly feature: string;
    readonly id: string;
    readonly file: string;
    readonly createdAt: string;
  },
): void {
  if (isJson) {
    context.writeOut(jsonEnvelope(true, written, []));
    return;
  }
  context.writeOut(`recorded ${written.id}: ${escapeControls(written.file)}\n`);
}

/**
 * Exit 3 (`plan/unsafe-path`) when `--input` names a file in `.continuum/.work/` that is a
 * symlink or not a plain file, or the folder is unsafe (security: a planted link must never be
 * read); undefined otherwise. Stdin and paths outside the work folder are not checked.
 */
async function refuseUnsafeInput(
  root: string,
  input: string,
  output: { readonly context: CliContext; readonly isJson: boolean },
): Promise<number | undefined> {
  if (input === STDIN_INPUT) return undefined;
  const problem = await workInputProblem(root, resolve(output.context.cwd, input));
  if (problem === undefined) return undefined;
  const message = `${escapeControls(problem)}; nothing recorded`;
  writeUsageError(output.context, output.isJson, "plan/unsafe-path", message);
  return EXIT_USAGE;
}

export async function runDecisionAdd(
  featureId: string,
  options: DecisionAddOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_RECORDED);
  if (refused !== undefined) return refused;
  const unsafe = await refuseUnsafeInput(repo.root, options.input, { context, isJson });
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(options.input, context);
  if (read.kind === "failed") return refuse([read.finding], isJson, context);
  const parsed = loadYaml(read.text, DecisionDraft, read.label);
  if (!parsed.ok) return refuse(parsed.errors.map(loadErrorToFinding), isJson, context);
  const instant = (context.now ?? (() => new Date()))();
  const findings = candidateFindings(feature, parsed.value, { ...read, now: instant });
  if (findings.length > 0) return refuse(findings, isJson, context);
  const outcome = await writeDecision(repo.root, parsed.value, {
    feature: feature.id,
    now: () => instant,
    randomHex4: context.randomHex4 ?? defaultRandomHex4,
  });
  if (outcome.kind === "written") {
    const { id, file, createdAt } = outcome;
    reportWritten(context, isJson, { feature: feature.id, id, file, createdAt });
    return EXIT_OK;
  }
  const message =
    outcome.kind === "conflict"
      ? "could not find a free Decision ID after 8 tries; run the command again"
      : `${escapeControls(outcome.error.message)}; decision add never writes there`;
  const rule = outcome.kind === "conflict" ? "decision/id-conflict" : "usage/unsafe-path";
  writeUsageError(context, isJson, rule, message);
  return EXIT_USAGE;
}
