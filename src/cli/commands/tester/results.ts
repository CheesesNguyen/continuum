import { join } from "node:path";
import type { Finding } from "../../../gate/report.ts";
import type { TestFailure, TestResultsDecision } from "../../../gate/test-results.ts";
import { decideTestResults } from "../../../gate/test-results.ts";
import { createItemIdFactory, defaultRandomHex4 } from "../../../ids/item-id.ts";
import {
  createFileExclusive,
  findSymlinkBelow,
  UnsafePathError,
} from "../../../io/atomic-write.ts";
import { findGitDir } from "../../../io/git-dir.ts";
import { writeMessageFile } from "../../../io/message-files.ts";
import { lstatOrUndefined } from "../../../io/plain-file.ts";
import type { WrittenEscalation } from "../../../io/escalation-write.ts";
import { MAX_ID_ATTEMPTS, writeEscalations } from "../../../io/escalation-write.ts";
import {
  defectsDir,
  escalationsDir,
  repoRelative,
  stateDir,
  testRunsDir,
} from "../../../io/layout.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import { appendGateResult, moveStep } from "../../../io/state.ts";
import { testerStateFile, writeDefect, writeTesterState } from "../../../io/tester-write.ts";
import { loadYaml, stringifyYaml } from "../../../io/yaml.ts";
import type { TesterPrPlan, TesterRecord } from "../../../plan/git-plan.ts";
import { buildTesterPrPlan, messageFilePaths, planText } from "../../../plan/git-plan.ts";
import type { DefectId, Role } from "../../../schemas/common.ts";
import { DefectId as DefectIdSchema, SUPPORTED_SCHEMA_VERSION } from "../../../schemas/common.ts";
import { Defect } from "../../../schemas/defect.ts";
import { TestResultsInput } from "../../../schemas/test-results-input.ts";
import { TestRun } from "../../../schemas/test-run.ts";
import type { TestSpec } from "../../../schemas/test-spec.ts";
import type { GateResult, WorkflowState } from "../../../schemas/workflow-state.ts";
import type { Config } from "../../../schemas/config.ts";
import { DEFAULT_TESTER_TESTS_DIR } from "../../../schemas/config.ts";
import { utcSeconds } from "../../../version/publish.ts";
import { checkTesterTransition, isTesterStep } from "../../../workflow/tester-steps.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
} from "../../output.ts";
import { readInput, refuseFindings, refuseUnsafeInput, refuseUsage } from "../review/input.ts";
import { latestVersionOf, refuseBadFeatureId, refuseUnsafeWrite } from "../dev/start.ts";
import type { TesterOutput } from "./start.ts";
import { locateTesterFeature, refuseNoTesterState, testerStateOf } from "./start.ts";

// `continuum tester results <feature> --input <file|->` (TST-05, TST-06, SC4): records one Verify
// run. The facts the decision needs come from the Tester's own tree (`tester/<feature>` after the
// sync, so the base plus the Tester's files): the recorded Test Spec, the feature's Defects and its
// open Tester-raised Escalations. `decideTestResults` checks the report; on acceptance this writes
// one TestRun, one Defect per failed case, a companion BA Escalation per `requirement-gap`, closes
// the open Defects whose case passed, moves the Tester to `verify` and returns the Tester PR plan
// with one Jira op per new record. Every check runs before the first write, so a refusal writes
// nothing. Reported text is data: it goes only into the files, never into output or an argv.

export interface TesterResultsOptions {
  readonly input: string;
  readonly json?: boolean;
}

const NOT_RECORDED = "nothing recorded: fix the problems above first";
const VERIFY_STEP = "verify";
const TEST_RUN_GATE = "test-run";
const STALE_SPEC = "results/stale-spec";

type TesterRecordFile = TesterRecord;

export const TESTER_PLAN_HEADING =
  "Tester PR plan (the Tester Workflow Skill runs it; continuum never runs git):";

function unsafePlanArgument(unsafe: readonly string[], output: TesterOutput): number {
  const names = unsafe.map((value) => JSON.stringify(value)).join(", ");
  const message = `a git plan argument has characters outside [A-Za-z0-9._/@:=-]: ${names}; nothing recorded`;
  return refuseUsage(output, "plan/unsafe-argument", message);
}

/**
 * Before any write: the Tester PR plan can be built for this feature and Tester folder (a probe
 * with the Tester state file), and its message files can go where the plan names them (the git
 * dir and `<git dir>/continuum/` are folders, not links; each message file, if present, is a
 * plain file). Exit 3, nothing written, or undefined.
 */
export async function checkTesterPlan(
  root: string,
  feature: string,
  testerDir: string,
  output: TesterOutput,
): Promise<number | undefined> {
  const gitDir = await findGitDir(root);
  const probe = buildTesterPrPlan({
    feature,
    testerDir,
    files: [testerStateFile(feature)],
    records: [],
    gitDir,
  });
  if ("unsafe" in probe) return unsafePlanArgument(probe.unsafe, output);
  const paths = messageFilePaths(gitDir);
  const folders = [gitDir, `${gitDir}/continuum`];
  for (const folder of folders) {
    const entry = await lstatOrUndefined(join(root, ...folder.split("/")));
    if (entry !== undefined && (entry.isSymbolicLink() || !entry.isDirectory())) {
      const message = `${escapeControls(folder)} is a symlink or not a folder; nothing recorded`;
      return refuseUsage(output, "plan/unsafe-path", message);
    }
  }
  for (const file of [paths.commit, paths.body]) {
    const entry = await lstatOrUndefined(join(root, ...file.split("/")));
    if (entry !== undefined && !entry.isFile()) {
      const message = `${escapeControls(file)} is not a plain file; nothing recorded`;
      return refuseUsage(output, "plan/unsafe-path", message);
    }
  }
  return undefined;
}

export interface TesterPlanRequest {
  readonly feature: string;
  readonly testerDir: string;
  readonly files: readonly string[];
  readonly records: readonly TesterRecord[];
  readonly output: TesterOutput;
}

/** The Tester PR plan with its message files written; or exit 3. */
export async function prepareTesterPlan(
  root: string,
  request: TesterPlanRequest,
): Promise<TesterPrPlan | number> {
  const { output } = request;
  const plan = buildTesterPrPlan({
    feature: request.feature,
    testerDir: request.testerDir,
    files: request.files,
    records: request.records,
    gitDir: await findGitDir(root),
  });
  if ("unsafe" in plan) return unsafePlanArgument(plan.unsafe, output);
  for (const file of [plan.messageFiles.commit, plan.messageFiles.pullRequest]) {
    const problem = await writeMessageFile(root, file.path, file.text);
    if (problem !== undefined) {
      return refuseUsage(output, "plan/unsafe-path", `${escapeControls(problem)}; no plan`);
    }
  }
  return plan;
}

/** The Tester folder of the repo's config. */
export function testerDirOf(config: Config | undefined): string {
  return config?.dev?.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR;
}

/** Thrown by the Defect ID allocator when every draw clashed: nothing is written yet. */
class IdExhausted extends Error {}

interface Subject {
  readonly root: string;
  readonly feature: LoadedFeature;
  readonly state: WorkflowState;
  readonly spec: TestSpec;
  readonly testerDir: string;
}

interface Recorded {
  readonly runId: string;
  readonly runFile: string;
  readonly defects: readonly TesterRecordFile[];
  readonly escalations: readonly WrittenEscalation[];
  readonly closed: readonly { readonly id: string; readonly file: string }[];
  readonly stateFile: string;
}

/** Refused input (the decision's findings): on stdout, exit 3, nothing written. */
function refuseDecision(output: TesterOutput, findings: readonly Finding[]): number {
  output.context.writeOut(
    output.isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), NOT_RECORDED, ""].join("\n"),
  );
  return EXIT_USAGE;
}

/** The recorded Test Spec, on the latest Contract Version of the tree; or an exit code. */
function specOf(feature: LoadedFeature, output: TesterOutput): TestSpec | number {
  const spec = feature.testSpec?.value;
  if (spec === undefined) {
    const message = `feature ${JSON.stringify(feature.id)} has no test-spec.yaml; record one with \`continuum tester spec\` first`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const latest = latestVersionOf(feature);
  if (latest !== undefined && latest !== spec.contractVersion) {
    const message = `the Test Spec is on ${spec.contractVersion}, but ${latest} is the latest Contract Version; review the flagged cases (\`continuum tester status\`) and record the spec again`;
    return refuseUsage(output, STALE_SPEC, message);
  }
  return spec;
}

/** Results may be recorded from `automate`, `verify` or `done`: each moves to `verify`. */
function refuseStep(state: WorkflowState, output: TesterOutput): number | undefined {
  const from = state.currentStep;
  if (isTesterStep(from) && checkTesterTransition(from, VERIFY_STEP).kind === "legal") {
    return undefined;
  }
  const message = `the Tester Workflow is at ${escapeControls(from)}; results are recorded from automate, verify or done`;
  return refuseUsage(output, "tester/illegal-transition", message);
}

/** Fresh Defect IDs: never one the feature already has or this run already drew. */
function defectIdAllocator(feature: LoadedFeature, at: Date, randomHex4: () => string) {
  const taken = new Set<string>(feature.defects.map((d) => d.value.id));
  const nextId = createItemIdFactory({ now: () => at, randomHex4 });
  return (): DefectId => {
    for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
      const id = nextId("DEF");
      if (!taken.has(id)) {
        taken.add(id);
        return DefectIdSchema.parse(id);
      }
    }
    throw new IdExhausted();
  };
}

function decide(
  input: TestResultsInput,
  subject: Subject,
  inputFile: string,
  ids: { readonly at: Date; readonly randomHex4: () => string },
): TestResultsDecision | undefined {
  const { feature } = subject;
  const openTesterEscalationIds = feature.escalations
    .map((e) => e.value)
    .filter((e) => e.raisedBy === "Tester" && e.status === "open")
    .map((e) => e.id);
  try {
    return decideTestResults(input, {
      feature: feature.id,
      testSpec: subject.spec,
      openDefects: feature.defects.map((d) => d.value),
      openTesterEscalationIds,
      inputFile,
      nextDefectId: defectIdAllocator(feature, ids.at, ids.randomHex4),
    });
  } catch (error) {
    if (error instanceof IdExhausted) return undefined;
    throw error;
  }
}

/** Exit 3 when a folder or file this run writes sits behind a symlink; checked before any write. */
async function refuseLinkedTargets(
  subject: Subject,
  closed: readonly DefectId[],
  output: TesterOutput,
): Promise<number | undefined> {
  const { root, feature } = subject;
  const targets = [
    defectsDir(root, feature.id),
    escalationsDir(root, feature.id),
    testRunsDir(root, feature.id),
    stateDir(root, feature.id),
    join(root, testerStateFile(feature.id)),
    ...closed.map((id) => join(defectsDir(root, feature.id), `${id}.yaml`)),
  ];
  for (const target of targets) {
    const link = await findSymlinkBelow(root, target);
    if (link !== undefined) {
      return refuseUnsafeWrite(new UnsafePathError("symlink", link), "tester results", output);
    }
  }
  return undefined;
}

async function writeNewDefects(
  subject: Subject,
  failures: readonly TestFailure[],
  createdAt: string,
): Promise<TesterRecordFile[]> {
  const { root, feature, spec } = subject;
  const written: TesterRecordFile[] = [];
  for (const { defect, ownerRole } of failures) {
    const value = Defect.parse({
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      ...defect,
      feature: feature.id,
      contractVersion: spec.contractVersion,
      createdAt,
      status: defect.status,
    });
    const path = join(defectsDir(root, feature.id), `${value.id}.yaml`);
    if (!(await createFileExclusive(root, path, stringifyYaml(value)))) throw new IdExhausted();
    written.push({ kind: "defect", id: value.id, ownerRole, file: repoRelative(root, path) });
  }
  return written;
}

/** Writes the TestRun under a fresh `RUN-…` ID; undefined when every attempt clashed. */
async function writeTestRun(
  subject: Subject,
  decision: Extract<TestResultsDecision, { outcome: "recorded" }>,
  at: Date,
  randomHex4: () => string,
): Promise<{ readonly id: string; readonly file: string } | undefined> {
  const { root, feature, spec } = subject;
  const nextId = createItemIdFactory({ now: () => at, randomHex4 });
  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
    const run = TestRun.parse({
      schemaVersion: SUPPORTED_SCHEMA_VERSION,
      id: nextId("RUN"),
      feature: feature.id,
      contractVersion: spec.contractVersion,
      ...decision.run,
      ranAt: utcSeconds(at),
    });
    const path = join(testRunsDir(root, feature.id), `${run.id}.yaml`);
    if (await createFileExclusive(root, path, stringifyYaml(run))) {
      return { id: run.id, file: repoRelative(root, path) };
    }
  }
  return undefined;
}

async function closeDefects(subject: Subject, ids: readonly DefectId[]) {
  const { root, feature } = subject;
  const closed: { id: string; file: string }[] = [];
  for (const id of ids) {
    const defect = feature.defects.find((d) => d.value.id === id)?.value;
    if (defect === undefined) continue; // unreachable: the decision closes only loaded Defects
    closed.push({ id, file: await writeDefect(root, feature.id, { ...defect, status: "closed" }) });
  }
  return closed;
}

function nextState(subject: Subject, failed: number, at: Date): WorkflowState {
  const result: GateResult = {
    gate: TEST_RUN_GATE,
    step: VERIFY_STEP,
    contractVersion: subject.spec.contractVersion,
    outcome: failed === 0 ? "passed" : "failed",
    at: utcSeconds(at),
    findings: failed,
  };
  const { state } = subject;
  return state.currentStep === VERIFY_STEP
    ? appendGateResult(state, result)
    : moveStep(state, VERIFY_STEP, result);
}

/** Writes every file of an accepted run; undefined when no free TestRun or Escalation ID. */
async function record(
  subject: Subject,
  decision: Extract<TestResultsDecision, { outcome: "recorded" }>,
  ids: { readonly at: Date; readonly randomHex4: () => string },
): Promise<Recorded | undefined> {
  const { at, randomHex4 } = ids;
  let defects: TesterRecordFile[];
  try {
    defects = await writeNewDefects(subject, decision.failures, utcSeconds(at));
  } catch (error) {
    if (error instanceof IdExhausted) return undefined; // a Defect file appeared since the load
    throw error;
  }
  const drafts = decision.failures.flatMap((f) =>
    f.escalation === undefined ? [] : [f.escalation],
  );
  const outcome = await writeEscalations(subject.root, drafts, {
    feature: subject.feature.id,
    contractVersion: subject.spec.contractVersion,
    now: () => at,
    randomHex4,
    raisedBy: "Tester",
  });
  if (outcome.kind === "unsafe") throw outcome.error;
  if (outcome.kind === "conflict") return undefined;
  const closed = await closeDefects(subject, decision.closedDefects);
  const run = await writeTestRun(subject, decision, at, randomHex4);
  if (run === undefined) return undefined;
  const state = nextState(subject, decision.failures.length, at);
  const stateFile = await writeTesterState(subject.root, subject.feature.id, state);
  return {
    runId: run.id,
    runFile: run.file,
    defects,
    escalations: outcome.escalations,
    closed,
    stateFile,
  };
}

function filesOf(recorded: Recorded): string[] {
  return [
    recorded.runFile,
    ...recorded.defects.map((d) => d.file),
    ...recorded.escalations.map((e) => e.file),
    ...recorded.closed.map((c) => c.file),
    recorded.stateFile,
  ];
}

function recordsOf(recorded: Recorded): TesterRecordFile[] {
  const escalations = recorded.escalations.map((e): TesterRecordFile => ({
    kind: "escalation",
    id: e.id,
    ownerRole: e.ownerRole,
    file: e.file,
  }));
  return [...recorded.defects, ...escalations];
}

interface Reported {
  readonly feature: string;
  readonly decision: Extract<TestResultsDecision, { outcome: "recorded" }>;
  readonly recorded: Recorded;
  readonly plan: TesterPrPlan;
}

function countsText(decision: Reported["decision"]): string {
  const counts = new Map<string, number>();
  for (const r of decision.run.results) counts.set(r.outcome, (counts.get(r.outcome) ?? 0) + 1);
  return ["passed", "failed", "blocked", "not-run"]
    .map((outcome) => `${String(counts.get(outcome) ?? 0)} ${outcome}`)
    .join(", ");
}

function report(output: TesterOutput, reported: Reported): number {
  const { feature, decision, recorded, plan } = reported;
  const defects = decision.failures.map((f, i) => ({
    id: f.defect.id,
    ownerRole: f.ownerRole,
    classification: f.defect.classification,
    case: f.defect.testCaseId,
    acId: f.defect.acId,
    file: recorded.defects[i]?.file ?? "",
  }));
  const data = {
    feature,
    run: recorded.runId,
    contractVersion: reported.decision.run.testSpecVersion,
    target: decision.run.target,
    defects,
    escalations: recorded.escalations,
    closedDefects: recorded.closed.map((c) => c.id),
    currentStep: VERIFY_STEP,
    written: filesOf(recorded),
    plan,
  };
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(true, data, []));
    return EXIT_OK;
  }
  const e = escapeControls;
  const owner = (role: Role) => `owner ${role}`;
  const lines = [
    `recorded ${e(recorded.runFile)} (${countsText(decision)}) against ${decision.run.target.branch} ${decision.run.target.commit}`,
    ...(defects.length === 0 ? [] : ["Defects (the text is in each file):"]),
    ...defects.map(
      (d) =>
        `  ${d.id} (${owner(d.ownerRole)}, ${d.classification}, ${d.case}, ${d.acId}): ${e(d.file)}`,
    ),
    ...(recorded.escalations.length === 0
      ? []
      : ["Escalations (the question text is in each file):"]),
    ...recorded.escalations.map((x) => `  ${x.id} (${owner(x.ownerRole)}): ${e(x.file)}`),
    ...(recorded.closed.length === 0
      ? []
      : [`closed Defects: ${recorded.closed.map((c) => c.id).join(", ")}`]),
    `Tester Step: ${VERIFY_STEP}`,
    TESTER_PLAN_HEADING,
  ];
  output.context.writeOut(`${lines.join("\n")}\n${planText(plan)}`);
  return EXIT_OK;
}

/** The checked input, or an exit code after the refusal. */
async function readResults(options: TesterResultsOptions, root: string, output: TesterOutput) {
  const unsafe = await refuseUnsafeInput(root, options.input, output, NOT_RECORDED);
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(options.input, output.context);
  if (read.kind === "failed") return refuseFindings(output, [read.finding], NOT_RECORDED);
  const parsed = loadYaml(read.text, TestResultsInput, read.label);
  if (!parsed.ok) {
    return refuseFindings(output, parsed.errors.map(loadErrorToFinding), NOT_RECORDED);
  }
  return { label: read.label, value: parsed.value };
}

async function locate(feature: string, output: TesterOutput): Promise<Subject | number> {
  const located = await locateTesterFeature(feature, output, NOT_RECORDED);
  if (typeof located === "number") return located;
  const state = testerStateOf(located.feature);
  if (located.feature === undefined || state === undefined) {
    return refuseNoTesterState(feature, output);
  }
  const badStep = refuseStep(state, output);
  if (badStep !== undefined) return badStep;
  const spec = specOf(located.feature, output);
  if (typeof spec === "number") return spec;
  return {
    root: located.root,
    feature: located.feature,
    state,
    spec,
    testerDir: testerDirOf(located.repo.config?.value),
  };
}

const ID_CONFLICT =
  "could not find a free Defect, Escalation or TestRun ID after 8 tries; run the command again";

/** `continuum tester results <feature> --input <file|->`. */
export async function runTesterResults(
  feature: string,
  options: TesterResultsOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  const subject = await locate(feature, output);
  if (typeof subject === "number") return subject;
  const input = await readResults(options, subject.root, output);
  if (typeof input === "number") return input;
  const ids = {
    at: (context.now ?? (() => new Date()))(),
    randomHex4: context.randomHex4 ?? defaultRandomHex4,
  };
  const decision = decide(input.value, subject, input.label, ids);
  if (decision === undefined) return refuseUsage(output, "decision/id-conflict", ID_CONFLICT);
  if (decision.outcome === "refused") return refuseDecision(output, decision.findings);
  const linked = await refuseLinkedTargets(subject, decision.closedDefects, output);
  if (linked !== undefined) return linked;
  const dryRun = await checkTesterPlan(subject.root, feature, subject.testerDir, output);
  if (dryRun !== undefined) return dryRun;
  try {
    const recorded = await record(subject, decision, ids);
    if (recorded === undefined) return refuseUsage(output, "decision/id-conflict", ID_CONFLICT);
    const plan = await prepareTesterPlan(subject.root, {
      feature,
      testerDir: subject.testerDir,
      files: filesOf(recorded),
      records: recordsOf(recorded),
      output,
    });
    if (typeof plan === "number") return plan;
    return report(output, { feature, decision, recorded, plan });
  } catch (error) {
    return refuseUnsafeWrite(error, "tester results", output);
  }
}
