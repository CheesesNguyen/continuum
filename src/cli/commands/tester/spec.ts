import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { testImpact } from "../../../diff/test-impact.ts";
import type { TestSpecProblem } from "../../../gate/rules/test-spec-readiness.ts";
import {
  checkAutomationLink,
  checkReviewed,
  checkTestSpecReadiness,
  testsUnreadable,
} from "../../../gate/rules/test-spec-readiness.ts";
import { findGitDir } from "../../../io/git-dir.ts";
import { classify, fileError, unreadable } from "../../../io/listing.ts";
import { writeMessageFile } from "../../../io/message-files.ts";
import type { LoadedFeature, LoadedRepo } from "../../../io/repo.ts";
import { moveStep } from "../../../io/state.ts";
import { readTesterTests } from "../../../io/tester-tests.ts";
import { writeDefect, writeTesterState, writeTestSpec } from "../../../io/tester-write.ts";
import { workInputProblem } from "../../../io/work-dir.ts";
import { loadYaml, stringifyYaml } from "../../../io/yaml.ts";
import type { TesterPrPlan } from "../../../plan/git-plan.ts";
import { buildTesterPrPlan, planText } from "../../../plan/git-plan.ts";
import { plural } from "../../../render/plural.ts";
import { DEFAULT_TESTER_TESTS_DIR } from "../../../schemas/config.ts";
import { TestSpec } from "../../../schemas/test-spec.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import { versionNumber } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_GATE_FAILED, EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../../output.ts";
import { refuseUnsafeWorkDir } from "../../sync-guard.ts";
import { latestVersionOf, refuseBadFeatureId, refuseUnsafeWrite } from "../dev/start.ts";
import type { TesterOutput } from "./start.ts";
import { locateTesterFeature, refuseNoTesterState, testerStateOf } from "./start.ts";

// `continuum tester spec <feature> [--input <file|->] [--reviewed TC-…] [--check-tests] [--json]`
// (TST-01..TST-03, SC1..SC3): records `test-spec.yaml` when ready (all ACs covered, all case ACs
// exist, matches Contract Version, flagged cases reviewed on a newer version), optionally checks
// the Tester tests folder (`--check-tests`), moves `design → automate`, closes `wrong-test` Defects
// whose case changed or was removed, and returns the Tester PR plan.

export interface TesterSpecOptions {
  readonly input?: string;
  readonly reviewed?: string;
  readonly checkTests?: boolean;
  readonly json?: boolean;
}

const STDIN_INPUT = "-";
const STDIN_LABEL = "<stdin>";
const NOT_RECORDED = "nothing recorded: fix the problems above first";
const DESIGN_STEP = "design";
const AUTOMATE_STEP = "automate";
const PLAN_HEADING = "git plan (the Tester Workflow Skill runs it; continuum never runs git):";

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

function refuseUsage(output: TesterOutput, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

function refuseInvalidInput(
  findings: readonly ReturnType<typeof loadErrorToFinding>[],
  output: TesterOutput,
): number {
  output.context.writeOut(
    output.isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), NOT_RECORDED, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

function reportProblems(problems: readonly TestSpecProblem[], output: TesterOutput): number {
  const errors = problems.map((p) => ({
    rule: p.rule,
    ...(p.itemId === "" ? {} : { itemId: p.itemId }),
    ...(p.file === undefined ? {} : { file: p.file }),
    message: p.message,
  }));
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(false, null, errors));
  } else {
    const lines = errors.map((e) => `${e.rule}: ${escapeControls(e.message)}`);
    const count = plural(problems.length, "problem");
    output.context.writeOut(`${[...lines, `${count}; nothing recorded`].join("\n")}\n`);
  }
  return EXIT_GATE_FAILED;
}

function parseReviewed(raw: string | undefined): string[] {
  if (raw === undefined) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

function testerDirOf(repo: LoadedRepo): string {
  return repo.config?.value.dev?.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR;
}

async function preparePrPlan(
  root: string,
  feature: string,
  testerDir: string,
  files: readonly string[],
  output: TesterOutput,
): Promise<TesterPrPlan | number> {
  const unsafe = await refuseUnsafeWorkDir(root, output, "recorded");
  if (unsafe !== undefined) return unsafe;
  const plan = buildTesterPrPlan({
    feature,
    testerDir,
    files,
    records: [],
    gitDir: await findGitDir(root),
  });
  if ("unsafe" in plan) {
    const names = plan.unsafe.map((value) => JSON.stringify(value)).join(", ");
    const message = `a git plan argument has characters outside [A-Za-z0-9._/@:=-]: ${names}; no plan`;
    return refuseUsage(output, "plan/unsafe-argument", message);
  }
  for (const file of [plan.messageFiles.commit, plan.messageFiles.pullRequest]) {
    const problem = await writeMessageFile(root, file.path, file.text);
    if (problem !== undefined) {
      return refuseUsage(output, "plan/unsafe-path", `${escapeControls(problem)}; no plan`);
    }
  }
  return plan;
}

function contractFor(feature: LoadedFeature, version: string) {
  return feature.versions.find((v) => v.value.version === version)?.value.contract;
}

async function closeWrongTestDefects(
  root: string,
  feature: LoadedFeature,
  oldSpec: TestSpec | undefined,
  newSpec: TestSpec,
): Promise<{ readonly ids: string[]; readonly files: string[] }> {
  const ids: string[] = [];
  const files: string[] = [];
  for (const loaded of feature.defects) {
    const defect = loaded.value;
    if (defect.classification !== "wrong-test" || defect.status !== "open") continue;
    const oldCase = oldSpec?.cases.find((c) => c.id === defect.testCaseId);
    const newCase = newSpec.cases.find((c) => c.id === defect.testCaseId);
    const changed =
      newCase === undefined ||
      (oldCase !== undefined && stringifyYaml(oldCase) !== stringifyYaml(newCase));
    if (!changed) continue;
    const file = await writeDefect(root, feature.id, { ...defect, status: "closed" });
    ids.push(defect.id);
    files.push(file);
  }
  return { ids, files };
}

async function checkTestsFolder(
  root: string,
  testerDir: string,
  spec: TestSpec,
): Promise<{ readonly problems: TestSpecProblem[]; readonly testFiles: readonly string[] }> {
  const tests = await readTesterTests(root, testerDir);
  const problems: TestSpecProblem[] = [
    ...tests.refused.map(testsUnreadable),
    ...checkAutomationLink(spec, tests.files),
  ];
  return { problems, testFiles: tests.files.map((f) => f.path) };
}

function reportSuccess(
  output: TesterOutput,
  data: {
    readonly feature: string;
    readonly contractVersion: string;
    readonly currentStep: string;
    readonly cases: number;
    readonly closedDefects: readonly string[];
    readonly written: readonly string[];
    readonly plan: TesterPrPlan;
  },
): number {
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(true, data, []));
    return EXIT_OK;
  }
  const head =
    data.written.length === 0
      ? `checked Test Spec (${String(data.cases)} cases, ${data.contractVersion})`
      : `recorded ${data.written[0] ?? ""} (${String(data.cases)} cases, ${data.contractVersion})\nTester Step: ${data.currentStep}`;
  const closed =
    data.closedDefects.length === 0
      ? ""
      : `\nclosed wrong-test Defects: ${data.closedDefects.join(", ")}`;
  output.context.writeOut(`${head}${closed}\n${PLAN_HEADING}\n${planText(data.plan)}`);
  return EXIT_OK;
}

async function runCheckTestsOnly(
  root: string,
  repo: LoadedRepo,
  feature: LoadedFeature,
  state: WorkflowState,
  output: TesterOutput,
): Promise<number> {
  const specSource = feature.testSpec;
  if (specSource === undefined) {
    const message = `feature ${JSON.stringify(feature.id)} has no test-spec.yaml; record one with --input first`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const testerDir = testerDirOf(repo);
  const { problems, testFiles } = await checkTestsFolder(root, testerDir, specSource.value);
  if (problems.length > 0) return reportProblems(problems, output);
  const plan = await preparePrPlan(
    root,
    feature.id,
    testerDir,
    [specSource.file, ...testFiles],
    output,
  );
  if (typeof plan === "number") return plan;
  return reportSuccess(output, {
    feature: feature.id,
    contractVersion: specSource.value.contractVersion,
    currentStep: state.currentStep,
    cases: specSource.value.cases.length,
    closedDefects: [],
    written: [],
    plan,
  });
}

export async function runTesterSpec(
  feature: string,
  options: TesterSpecOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  if (options.input === undefined && options.checkTests !== true) {
    const message = "give --input <file|-> to record a Test Spec, or --check-tests to check tests";
    return refuseUsage(output, "usage/invalid-arguments", message);
  }

  const located = await locateTesterFeature(feature, output, NOT_RECORDED);
  if (typeof located === "number") return located;
  const state = testerStateOf(located.feature);
  if (located.feature === undefined || state === undefined) {
    return refuseNoTesterState(feature, output);
  }

  if (options.input === undefined) {
    return runCheckTestsOnly(located.root, located.repo, located.feature, state, output);
  }

  if (state.currentStep !== DESIGN_STEP && state.currentStep !== AUTOMATE_STEP) {
    const message = `the Tester Workflow is at ${escapeControls(state.currentStep)}; move to design before recording a Test Spec`;
    return refuseUsage(output, "tester/illegal-transition", message);
  }

  if (options.input !== STDIN_INPUT) {
    const problem = await workInputProblem(located.root, resolve(context.cwd, options.input));
    if (problem !== undefined) {
      return refuseUsage(
        output,
        "plan/unsafe-path",
        `${escapeControls(problem)}; nothing recorded`,
      );
    }
  }
  const read = await readInput(options.input, context);
  if (read.kind === "failed") return refuseInvalidInput([read.finding], output);
  const parsed = loadYaml(read.text, TestSpec, read.label);
  if (!parsed.ok) return refuseInvalidInput(parsed.errors.map(loadErrorToFinding), output);
  const spec = parsed.value;

  if (spec.feature !== feature) {
    const message = `the Test Spec is for ${spec.feature}, but the command is for ${feature}`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }

  const testerVersion = state.contractVersion;
  const testerContract =
    testerVersion === undefined ? undefined : contractFor(located.feature, testerVersion);
  if (testerVersion === undefined || testerContract === undefined) {
    const message = `the Tester state names Contract Version ${JSON.stringify(testerVersion ?? null)}, which is not in versions/; sync, then check the state`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }

  const oldSpec = located.feature.testSpec?.value;
  const latestBase = latestVersionOf(located.feature);
  const baseVersion = oldSpec?.contractVersion ?? testerVersion;
  const movingToNewer =
    latestBase !== undefined &&
    spec.contractVersion === latestBase &&
    versionNumber(spec.contractVersion) > versionNumber(baseVersion);

  const targetVersion = movingToNewer ? spec.contractVersion : testerVersion;
  const targetContract = contractFor(located.feature, targetVersion);
  if (targetContract === undefined) {
    const message = `Contract Version ${targetVersion} is not in versions/; sync first`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }

  const problems: TestSpecProblem[] = [];
  if (movingToNewer && oldSpec !== undefined) {
    const fromContract = contractFor(located.feature, oldSpec.contractVersion);
    if (fromContract !== undefined) {
      const impact = testImpact(oldSpec, fromContract, targetContract);
      problems.push(
        ...checkReviewed(
          impact.flagged.map((f) => f.id),
          parseReviewed(options.reviewed),
        ),
      );
    }
  }
  problems.push(...checkTestSpecReadiness(spec, targetContract, targetVersion));

  const testerDir = testerDirOf(located.repo);
  let testFiles: readonly string[] = [];
  if (options.checkTests === true) {
    const checked = await checkTestsFolder(located.root, testerDir, spec);
    problems.push(...checked.problems);
    testFiles = checked.testFiles;
  }
  if (problems.length > 0) return reportProblems(problems, output);

  const nextStep = state.currentStep === DESIGN_STEP ? AUTOMATE_STEP : state.currentStep;
  const needsStateWrite = nextStep !== state.currentStep || targetVersion !== state.contractVersion;
  const nextState: WorkflowState = {
    ...(nextStep === state.currentStep ? state : moveStep(state, nextStep)),
    contractVersion: targetVersion,
  };

  try {
    const specFile = await writeTestSpec(located.root, feature, spec);
    const written = [specFile];
    if (needsStateWrite) {
      written.push(await writeTesterState(located.root, feature, nextState));
    }
    const closed = await closeWrongTestDefects(located.root, located.feature, oldSpec, spec);
    written.push(...closed.files);
    const plan = await preparePrPlan(
      located.root,
      feature,
      testerDir,
      [...written, ...testFiles],
      output,
    );
    if (typeof plan === "number") return plan;
    return reportSuccess(output, {
      feature,
      contractVersion: targetVersion,
      currentStep: nextStep,
      cases: spec.cases.length,
      closedDefects: closed.ids,
      written,
      plan,
    });
  } catch (error) {
    return refuseUnsafeWrite(error, "tester spec", output);
  }
}
