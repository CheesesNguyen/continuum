import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { PlanProblem } from "../../../gate/rules/plan-coverage.ts";
import { checkPlanCoverage } from "../../../gate/rules/plan-coverage.ts";
import { writeDevPlan, writeDevState } from "../../../io/dev-write.ts";
import { classify, fileError, unreadable } from "../../../io/listing.ts";
import { moveStep } from "../../../io/state.ts";
import { workInputProblem } from "../../../io/work-dir.ts";
import { loadYaml } from "../../../io/yaml.ts";
import { plural } from "../../../render/plural.ts";
import { DevPlan } from "../../../schemas/dev-plan.ts";
import type { GateResult } from "../../../schemas/workflow-state.ts";
import { utcSeconds } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_GATE_FAILED, EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../../output.ts";
import type { DevOutput } from "./start.ts";
import { devStateOf, locateDevFeature, refuseBadFeatureId, refuseUnsafeWrite } from "./start.ts";

// `continuum dev plan <feature> --input <file|-> [--json]` (DEV-01, SC7): records `dev/plan.yaml`
// only when the plan covers the DEV's Contract Version: every AC is in some phase, none is unknown,
// no phase is empty or duplicate (`dev/*`, exit 1, nothing written). On success the Workflow moves
// from `plan` to `implement` at the first phase and records a passed plan-coverage Gate result.

export interface DevPlanOptions {
  readonly input: string;
  readonly json?: boolean;
}

const STDIN_INPUT = "-";
const STDIN_LABEL = "<stdin>";
const NOT_RECORDED = "nothing recorded: fix the problems above first";
const COVERAGE_GATE = "plan-coverage";
const PLAN_STEP = "plan";
const IMPLEMENT_STEP = "implement";

type ReadResult =
  | { readonly kind: "text"; readonly label: string; readonly text: string }
  | { readonly kind: "failed"; readonly finding: ReturnType<typeof loadErrorToFinding> };

async function readInput(input: string, context: CliContext): Promise<ReadResult> {
  if (input === STDIN_INPUT) {
    return { kind: "text", label: STDIN_LABEL, text: await (context.readStdin?.() ?? "") };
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

function refuseInvalidInput(
  findings: readonly ReturnType<typeof loadErrorToFinding>[],
  output: DevOutput,
): number {
  output.context.writeOut(
    output.isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), NOT_RECORDED, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

function refuseUsage(output: DevOutput, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

function reportProblems(problems: readonly PlanProblem[], output: DevOutput): number {
  const errors = problems.map((p) => ({ rule: p.rule, message: p.message }));
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(false, null, errors));
  } else {
    const lines = errors.map((e) => `${e.rule}: ${escapeControls(e.message)}`);
    const count = plural(problems.length, "problem");
    output.context.writeOut(`${[...lines, `${count}; nothing recorded`].join("\n")}\n`);
  }
  return EXIT_GATE_FAILED;
}

export async function runDevPlan(
  feature: string,
  options: DevPlanOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  const located = await locateDevFeature(feature, output, NOT_RECORDED);
  if (typeof located === "number") return located;
  const state = devStateOf(located.feature);
  if (located.feature === undefined || state === undefined) {
    const message = `feature ${JSON.stringify(feature)} has no DEV state; run \`continuum dev start ${feature}\` first`;
    return refuseUsage(output, "dev/no-state", message);
  }
  if (state.currentStep !== PLAN_STEP) {
    const message = `the DEV Workflow is at ${escapeControls(state.currentStep)}, not plan; a plan is recorded only at plan`;
    return refuseUsage(output, "dev/wrong-step", message);
  }
  if (options.input !== STDIN_INPUT) {
    const problem = await workInputProblem(located.root, resolve(context.cwd, options.input));
    if (problem !== undefined) {
      const message = `${escapeControls(problem)}; nothing recorded`;
      return refuseUsage(output, "plan/unsafe-path", message);
    }
  }
  const read = await readInput(options.input, context);
  if (read.kind === "failed") return refuseInvalidInput([read.finding], output);
  const parsed = loadYaml(read.text, DevPlan, read.label);
  if (!parsed.ok) return refuseInvalidInput(parsed.errors.map(loadErrorToFinding), output);
  const plan = parsed.value;
  const version = state.contractVersion;
  const contract = located.feature.versions.find((v) => v.value.version === version)?.value
    .contract;
  if (version === undefined || contract === undefined) {
    const message = `the DEV state names Contract Version ${JSON.stringify(version ?? null)}, which is not in versions/; sync, then check the state`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  if (plan.feature !== feature || plan.contractVersion !== version) {
    const message = `the plan is for ${plan.feature} ${plan.contractVersion}, but the DEV Workflow is on ${feature} ${version}`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const problems = checkPlanCoverage(plan, contract);
  const first = plan.phases[0];
  if (problems.length > 0 || first === undefined) return reportProblems(problems, output);
  const result: GateResult = {
    gate: COVERAGE_GATE,
    step: PLAN_STEP,
    contractVersion: version,
    outcome: "passed",
    at: utcSeconds((context.now ?? (() => new Date()))()),
    findings: 0,
  };
  const next = { ...moveStep(state, IMPLEMENT_STEP, result), currentPhase: first.id };
  try {
    const planFile = await writeDevPlan(located.root, feature, plan);
    const stateFile = await writeDevState(located.root, feature, next);
    const phases = plan.phases.length;
    const data = { feature, contractVersion: version, phases, currentPhase: first.id };
    const written = [planFile, stateFile];
    context.writeOut(
      output.isJson
        ? jsonEnvelope(true, { ...data, written }, [])
        : `recorded ${planFile}\nDEV Step: ${IMPLEMENT_STEP}, phase ${first.id} of ${String(phases)}\n`,
    );
    return EXIT_OK;
  } catch (error) {
    return refuseUnsafeWrite(error, "dev plan", output);
  }
}
