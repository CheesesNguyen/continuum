import { join } from "node:path";
import { z } from "zod";
import { defaultRandomHex4 } from "../../../ids/item-id.ts";
import { findSymlinkBelow, UnsafePathError } from "../../../io/atomic-write.ts";
import { writeEscalation } from "../../../io/dev-write.ts";
import type { WrittenEscalation } from "../../../io/escalation-write.ts";
import { writeEscalations } from "../../../io/escalation-write.ts";
import { escalationsDir } from "../../../io/layout.ts";
import type { LoadedFeature } from "../../../io/repo.ts";
import { loadYaml } from "../../../io/yaml.ts";
import type { TesterPrPlan, TesterRecord } from "../../../plan/git-plan.ts";
import { planText } from "../../../plan/git-plan.ts";
import { AcceptanceCriterionId, EscalationId, NonEmptyText } from "../../../schemas/common.ts";
import type { Escalation } from "../../../schemas/escalation.ts";
import type { WorkflowState } from "../../../schemas/workflow-state.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope, loadErrorToFinding } from "../../output.ts";
import { readInput, refuseFindings, refuseUnsafeInput, refuseUsage } from "../review/input.ts";
import { refuseBadFeatureId, refuseUnsafeWrite } from "../dev/start.ts";
import { checkTesterPlan, prepareTesterPlan, TESTER_PLAN_HEADING, testerDirOf } from "./results.ts";
import type { TesterOutput } from "./start.ts";
import { locateTesterFeature, refuseNoTesterState, testerStateOf } from "./start.ts";

// `continuum tester escalate <feature> --input <draft> | --close <ESC-id>` (TST-04): a missing
// locator or entry point becomes an Escalation to the DEV (`raisedBy: Tester`, `ownerRole: DEV`,
// `origin: { step: automate, gate: locator }`). The Tester Workflow does not stop: the case is
// reported `blocked` at Verify until the Tester closes the Escalation with `--close`. Only a
// Tester-raised Escalation that is open can be closed here. The question is data: copied into the
// file, never printed or put in an argv. Every check runs before the first write.

export interface TesterEscalateOptions {
  readonly input?: string;
  readonly close?: string;
  readonly json?: boolean;
}

const NOT_RECORDED = "nothing recorded: fix the problems above first";
const TESTER = "Tester";
const LOCATOR_ORIGIN = { step: "automate", gate: "locator" } as const;
const MAX_RELATES_TO = 50;

/** The Tester's draft: the question and the ACs it is about; the command sets the rest. */
const TesterEscalationDraft = z.strictObject({
  question: NonEmptyText.max(4000),
  relatesTo: z.array(AcceptanceCriterionId).min(1).max(MAX_RELATES_TO),
});

interface Subject {
  readonly root: string;
  readonly feature: LoadedFeature;
  readonly state: WorkflowState;
  readonly version: string;
  readonly testerDir: string;
}

interface Done {
  readonly action: "opened" | "closed";
  readonly escalation: WrittenEscalation;
  readonly written: readonly string[];
}

function report(output: TesterOutput, subject: Subject, done: Done, plan: TesterPrPlan): number {
  const { escalation } = done;
  const data = {
    feature: subject.feature.id,
    action: done.action,
    escalation,
    written: done.written,
    plan,
  };
  if (output.isJson) {
    output.context.writeOut(jsonEnvelope(true, data, []));
    return EXIT_OK;
  }
  const what = done.action === "opened" ? "opened" : "closed";
  const head = `${what} ${escalation.id} (owner ${escalation.ownerRole}): ${escapeControls(escalation.file)}`;
  output.context.writeOut(`${head}\n${TESTER_PLAN_HEADING}\n${planText(plan)}`);
  return EXIT_OK;
}

async function finish(subject: Subject, done: Done, output: TesterOutput): Promise<number> {
  const record: TesterRecord = { kind: "escalation", ...done.escalation };
  const plan = await prepareTesterPlan(subject.root, {
    feature: subject.feature.id,
    testerDir: subject.testerDir,
    files: done.written,
    records: done.action === "opened" ? [record] : [],
    output,
  });
  if (typeof plan === "number") return plan;
  return report(output, subject, done, plan);
}

/** Exit 3 for an AC the Tester's Contract Version does not have; else undefined. */
function refuseUnknownAcs(
  subject: Subject,
  acs: readonly string[],
  output: TesterOutput,
): number | undefined {
  const contract = subject.feature.versions.find((v) => v.value.version === subject.version)?.value
    .contract;
  const known = new Set(
    (contract?.requirements ?? []).flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id)),
  );
  const unknown = acs.filter((id) => !known.has(id));
  if (unknown.length === 0) return undefined;
  const message = `${unknown.join(", ")}: not an acceptance criterion of Contract Version ${subject.version}`;
  return refuseUsage(output, "usage/invalid-arguments", message);
}

async function open(subject: Subject, input: string, output: TesterOutput): Promise<number> {
  const unsafe = await refuseUnsafeInput(subject.root, input, output, NOT_RECORDED);
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(input, output.context);
  if (read.kind === "failed") return refuseFindings(output, [read.finding], NOT_RECORDED);
  const parsed = loadYaml(read.text, TesterEscalationDraft, read.label);
  if (!parsed.ok) {
    return refuseFindings(output, parsed.errors.map(loadErrorToFinding), NOT_RECORDED);
  }
  const acs = [...new Set(parsed.value.relatesTo)];
  const unknown = refuseUnknownAcs(subject, acs, output);
  if (unknown !== undefined) return unknown;
  const planProblem = await checkTesterPlan(
    subject.root,
    subject.feature.id,
    subject.testerDir,
    output,
  );
  if (planProblem !== undefined) return planProblem;
  const { context } = output;
  const outcome = await writeEscalations(
    subject.root,
    [{ ownerRole: "DEV", question: parsed.value.question, origin: LOCATOR_ORIGIN, relatesTo: acs }],
    {
      feature: subject.feature.id,
      contractVersion: subject.version,
      now: context.now ?? (() => new Date()),
      randomHex4: context.randomHex4 ?? defaultRandomHex4,
      raisedBy: TESTER,
    },
  );
  if (outcome.kind === "unsafe") return refuseUnsafeWrite(outcome.error, "tester escalate", output);
  const escalation = outcome.kind === "written" ? outcome.escalations[0] : undefined;
  if (escalation === undefined) {
    const message = "could not find a free Escalation ID after 8 tries; run the command again";
    return refuseUsage(output, "decision/id-conflict", message);
  }
  return finish(subject, { action: "opened", escalation, written: [escalation.file] }, output);
}

function closable(
  subject: Subject,
  id: string,
  output: TesterOutput,
): { readonly value: Escalation; readonly file: string } | number {
  const parsed = EscalationId.safeParse(id);
  if (!parsed.success) {
    const message = `invalid Escalation ID ${JSON.stringify(id)}: expected ESC-YYYYMMDD-xxxx`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const source = subject.feature.escalations.find((e) => e.value.id === parsed.data);
  if (source === undefined) {
    const message = `${parsed.data} is not an Escalation of ${subject.feature.id}`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  if (source.value.raisedBy !== TESTER || source.value.status !== "open") {
    const message = `${parsed.data} is not an open Tester-raised Escalation; the Tester closes only its own open ones`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  return source;
}

async function close(subject: Subject, id: string, output: TesterOutput): Promise<number> {
  const source = closable(subject, id, output);
  if (typeof source === "number") return source;
  const { root, feature } = subject;
  const path = join(escalationsDir(root, feature.id), `${source.value.id}.yaml`);
  const link = await findSymlinkBelow(root, path);
  if (link !== undefined) {
    return refuseUnsafeWrite(new UnsafePathError("symlink", link), "tester escalate", output);
  }
  const planProblem = await checkTesterPlan(root, feature.id, subject.testerDir, output);
  if (planProblem !== undefined) return planProblem;
  const file = await writeEscalation(root, feature.id, { ...source.value, status: "closed" });
  const escalation = { id: source.value.id, ownerRole: source.value.ownerRole, file };
  return finish(subject, { action: "closed", escalation, written: [file] }, output);
}

async function locate(feature: string, output: TesterOutput): Promise<Subject | number> {
  const located = await locateTesterFeature(feature, output, NOT_RECORDED);
  if (typeof located === "number") return located;
  const state = testerStateOf(located.feature);
  if (located.feature === undefined || state === undefined) {
    return refuseNoTesterState(feature, output);
  }
  const version = state.contractVersion;
  if (version === undefined) {
    const message =
      "the Tester state names no Contract Version; run `continuum tester start` again";
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  return {
    root: located.root,
    feature: located.feature,
    state,
    version,
    testerDir: testerDirOf(located.repo.config?.value),
  };
}

/** `continuum tester escalate <feature> --input <file|-> | --close <ESC-id>`. */
export async function runTesterEscalate(
  feature: string,
  options: TesterEscalateOptions,
  context: CliContext,
): Promise<number> {
  const output = { context, isJson: options.json === true };
  if ((options.input === undefined) === (options.close === undefined)) {
    const message = "give exactly one of --input <file|-> and --close <ESC-id>";
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const badId = refuseBadFeatureId(feature, output);
  if (badId !== undefined) return badId;
  const subject = await locate(feature, output);
  if (typeof subject === "number") return subject;
  try {
    if (options.close !== undefined) return await close(subject, options.close, output);
    return await open(subject, options.input ?? "", output);
  } catch (error) {
    return refuseUnsafeWrite(error, "tester escalate", output);
  }
}
