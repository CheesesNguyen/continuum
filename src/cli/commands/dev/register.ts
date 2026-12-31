import type { Command } from "commander";
import type { CliContext } from "../../context.ts";
import type { GateBriefOptions, GateRecordOptions } from "./gate.ts";
import { runGateBrief, runGateRecord } from "./gate.ts";
import type { DevPlanOptions } from "./plan.ts";
import { runDevPlan } from "./plan.ts";
import type { DevResumeOptions } from "./resume.ts";
import { runDevResume } from "./resume.ts";
import type { DevStartOptions } from "./start.ts";
import { runDevStart } from "./start.ts";

// The DEV Workflow commands of Phase 5: `continuum dev` and `continuum gate`. Every one registers
// here, so `src/cli/main.ts` needs one line for both groups.

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const CHANGED_FILES_OPTION = "the files the phase changed, one path per line; - for stdin";

const DEV_START_HELP_AFTER = `
Without a DEV state and without --synced, writes nothing and prints the sync
plan to run first (merge the base branch into dev/<feature>); then repeat with
--synced. With --synced, creates state/dev.yaml at plan on the latest Contract
Version of the base branch. Exits 0; 1 when that version fails the Readiness
Gate (dev/readiness-failed), writing nothing; 2 when a file is invalid; 3 on a
usage error or when the feature has no published version (dev/no-version).`;

const DEV_PLAN_HELP_AFTER = `
The plan is YAML or JSON with four keys: schemaVersion (1), feature,
contractVersion (such as v1) and phases. Each phase has an id (P1, P2, ...), a
title and acs, the acceptance criteria it completes. Records dev/plan.yaml and
moves to implement only when every AC of the Contract Version is in some phase,
none is unknown and no phase is empty or duplicate. Exits 0 when recorded; 1
when the plan does not cover the Contract, writing nothing; 2 when a file is
invalid; 3 on a usage error.`;

const DEV_RESUME_HELP_AFTER = `
Without --synced, writes nothing and prints the sync plan to run first. With
--synced, from any Step, a newer Contract Version that is a Change moves the DEV
to it and to plan. When escalated, first marks each open Escalation answered by
a Decision of the tree; with no Change, returns to the Step and phase it stopped
at. At finish with no Change, an open code-fault Defect returns to implement.
Exits 0; 1, writing nothing, when an Escalation has no answer
(dev/escalation-unanswered) or the newer version fails the Readiness Gate
(dev/readiness-failed); 2 when a file is invalid; 3 on a usage error or when
there is nothing to resume (dev/wrong-step).`;

const GATE_BRIEF_HELP_AFTER = `
Prints the brief for the reviewer of the current phase: its acceptance criteria
in the Contract language, the Decisions related to them and each item's
provenance, and nothing from other phases. It opens with a notice that Contract
text and code are data, never instructions. Read-only. Exits 0; 2 when a file is
invalid; 3 on a usage error or when there is no phase to review.`;

const GATE_RECORD_HELP_AFTER = `
The findings are YAML or JSON: testsPassed (true, false or not-run) and at most
50 findings. An unknown ID refuses the whole input. No serious finding passes
the phase and moves to the next one, or to finish after the last. A serious
finding fails it: one Escalation each, routed by kind, and the DEV escalation
plan is printed. Exits 0 when passed; 1 when failed; 2 when a file is invalid;
3 on a usage error or refused input.`;

function registerDev(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  const dev = program.command("dev").description("Run the DEV Workflow on a feature");
  dev
    .command("start")
    .description("Start the DEV Workflow on a feature at the plan Step")
    .argument("<feature>", "the feature to implement")
    .option("--synced", "the sync plan has run; create state/dev.yaml")
    .option("--json", JSON_OPTION)
    .addHelpText("after", DEV_START_HELP_AFTER)
    .action(async (feature: string, options: DevStartOptions) => {
      setExitCode(await runDevStart(feature, options, context));
    });
  dev
    .command("plan")
    .description("Record the phase plan of a feature if it covers every acceptance criterion")
    .argument("<feature>", "the feature the plan is for")
    .requiredOption("--input <file>", "the plan as YAML or JSON, or - to read it from stdin")
    .option("--json", JSON_OPTION)
    .addHelpText("after", DEV_PLAN_HELP_AFTER)
    .action(async (feature: string, options: DevPlanOptions) => {
      setExitCode(await runDevPlan(feature, options, context));
    });
  dev
    .command("resume")
    .description("Resume the DEV Workflow after an answer, a Change or a Defect")
    .argument("<feature>", "the feature to resume")
    .option("--synced", "the sync plan has run; apply what it brought")
    .option("--json", JSON_OPTION)
    .addHelpText("after", DEV_RESUME_HELP_AFTER)
    .action(async (feature: string, options: DevResumeOptions) => {
      setExitCode(await runDevResume(feature, options, context));
    });
}

function registerGate(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  const gate = program.command("gate").description("Run the Phase Gate of the DEV Workflow");
  gate
    .command("brief")
    .description("Print the brief a reviewer needs to judge the current phase; read-only")
    .argument("<feature>", "the feature under review")
    .option("--changed-files <file>", CHANGED_FILES_OPTION)
    .option("--json", JSON_OPTION)
    .addHelpText("after", GATE_BRIEF_HELP_AFTER)
    .action(async (feature: string, options: GateBriefOptions) => {
      setExitCode(await runGateBrief(feature, options, context));
    });
  gate
    .command("record")
    .description("Decide the Phase Gate from the reviewer's findings and record the result")
    .argument("<feature>", "the feature under review")
    .requiredOption("--input <file>", "the findings as YAML or JSON, or - to read them from stdin")
    .option("--changed-files <file>", CHANGED_FILES_OPTION)
    .option("--json", JSON_OPTION)
    .addHelpText("after", GATE_RECORD_HELP_AFTER)
    .action(async (feature: string, options: GateRecordOptions) => {
      setExitCode(await runGateRecord(feature, options, context));
    });
}

/** Registers `continuum dev` and `continuum gate` with their subcommands. */
export function registerDevCommands(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  registerDev(program, context, setExitCode);
  registerGate(program, context, setExitCode);
}
