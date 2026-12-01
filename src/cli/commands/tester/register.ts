import type { Command } from "commander";
import type { CliContext } from "../../context.ts";
import type { TesterEscalateOptions } from "./escalate.ts";
import { runTesterEscalate } from "./escalate.ts";
import type { TesterResultsOptions } from "./results.ts";
import { runTesterResults } from "./results.ts";
import type { TesterSpecOptions } from "./spec.ts";
import { runTesterSpec } from "./spec.ts";
import type { TesterStartOptions } from "./start.ts";
import { runTesterStart } from "./start.ts";
import type { TesterStatusOptions } from "./status.ts";
import { runTesterStatus } from "./status.ts";
import type { TesterStepOptions } from "./step.ts";
import { runTesterStep } from "./step.ts";

// The Tester Workflow commands of Phase 6: `continuum tester`. Every one registers here, so
// `src/cli/main.ts` needs one line for the group.

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const TESTER_START_HELP_AFTER = `
Without a Tester state and without --synced, writes nothing and prints the sync
plan to run first (branch tester/<feature> from the base branch); then repeat
with --synced. With --synced, creates state/tester.yaml at design on the latest
Contract Version of the base branch, whatever state/dev.yaml says. With a Tester
state, reports its Step and changes nothing. Exits 0; 2 when a file is invalid;
3 on a usage error or when the feature has no published version.`;

const TESTER_STEP_HELP_AFTER = `
Steps: design, automate, verify, done. Moving to the current Step changes
nothing. Legal moves: design to automate; automate to design or verify; verify
to verify, design or done; done to verify. Entering verify or design from
verify without --synced writes nothing and prints the sync plan to run first.
Exits 2 when a file is invalid; 3 for a missing Tester state or an illegal
move.`;

const TESTER_SPEC_HELP_AFTER = `
The draft is a Test Spec as YAML or JSON. Records test-spec.yaml only when it is ready: every
acceptance criterion has a case and every case names an existing one. A draft on
a newer Contract Version is refused (test-spec/unreviewed-change) unless
--reviewed names every flagged case. With --check-tests it also checks the
Tester tests folder: each automated case is named by a test file, no unknown
TC- ID, no LLM SDK import. Moves design to automate, closes the wrong-test
Defects whose case changed, and prints the Tester PR plan. Exits 0; 1 when the
spec is not ready, writing nothing; 2 when a file is invalid; 3 on a usage
error.`;

const TESTER_STATUS_HELP_AFTER = `
Prints the Tester Step, the Test Spec version, the cases flagged by a Contract
Change since that version (an acceptance criterion modified, except a
provenance-only confirmation, or removed), the uncovered acceptance criteria
and the open Defects. Read-only. Exits 0; 2 when a file is invalid; 3 on a
usage error.`;

const TESTER_RESULTS_HELP_AFTER = `
The results are YAML or JSON: the target (branch dev/<feature> and a commit)
and exactly one result per case: passed, failed, blocked or not-run. A failed
case carries a Defect with its classification (code-fault, requirement-gap or
wrong-test); a blocked case names an open Tester-raised Escalation. Writes one
TestRun and one Defect per failed case, a companion Escalation to the BA per
requirement-gap, closes the Defects whose case passed, and prints the Tester PR
plan and the Jira operations. Results are what the Tester reported; the CLI runs
no tests. Exits 0; 2 when a file is invalid; 3 on a usage error or refused
input, writing nothing.`;

const TESTER_ESCALATE_HELP_AFTER = `
The draft is an Escalation to the DEV (a missing locator or entry point) as YAML
or JSON; the ID, the feature, the time and the Tester as raiser are set by the
command. With --input, writes one Escalation and prints the Tester PR plan; with
--close, sets a Tester-raised Escalation to closed. Give exactly one of them.
Exits 0; 2 when a file is invalid; 3 on a usage error.`;

/** Registers `continuum tester` with its subcommands. */
export function registerTesterCommands(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  const tester = program.command("tester").description("Run the Tester Workflow on a feature");
  tester
    .command("start")
    .description("Start the Tester Workflow on a feature at the design Step")
    .argument("<feature>", "the feature to test")
    .option("--synced", "the sync plan has run; create state/tester.yaml")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_START_HELP_AFTER)
    .action(async (feature: string, options: TesterStartOptions) => {
      setExitCode(await runTesterStart(feature, options, context));
    });
  tester
    .command("step")
    .description("Move the Tester Workflow of a feature to another Step, if the move is legal")
    .argument("<feature>", "the feature")
    .argument("<step>", "the Step to move to")
    .option("--synced", "the sync plan has run (needed to move from verify to design)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_STEP_HELP_AFTER)
    .action(async (feature: string, step: string, options: TesterStepOptions) => {
      setExitCode(await runTesterStep(feature, step, options, context));
    });
  tester
    .command("spec")
    .description("Record the Test Spec of a feature if it is ready, and check its tests")
    .argument("<feature>", "the feature the Test Spec is for")
    .option("--input <file>", "the Test Spec draft as YAML or JSON, or - to read it from stdin")
    .option(
      "--reviewed <cases>",
      "comma-separated case IDs (TC-001,TC-002) the Tester reviewed after a Contract Change",
    )
    .option("--check-tests", "also check the Tester tests folder against the Test Spec")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_SPEC_HELP_AFTER)
    .action(async (feature: string, options: TesterSpecOptions) => {
      setExitCode(await runTesterSpec(feature, options, context));
    });
  tester
    .command("status")
    .description("Show the Tester Step, flagged cases and uncovered criteria; read-only")
    .argument("<feature>", "the feature")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_STATUS_HELP_AFTER)
    .action(async (feature: string, options: TesterStatusOptions) => {
      setExitCode(await runTesterStatus(feature, options, context));
    });
  tester
    .command("results")
    .description("Record a test run, its Defects and companion Escalations")
    .argument("<feature>", "the feature that was verified")
    .requiredOption("--input <file>", "the results as YAML or JSON, or - to read them from stdin")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_RESULTS_HELP_AFTER)
    .action(async (feature: string, options: TesterResultsOptions) => {
      setExitCode(await runTesterResults(feature, options, context));
    });
  tester
    .command("escalate")
    .description("Open an Escalation to the DEV, or close a Tester-raised one")
    .argument("<feature>", "the feature the Escalation belongs to")
    .option("--input <file>", "the draft Escalation as YAML or JSON, or - to read it from stdin")
    .option("--close <ESC-id>", "close this Tester-raised Escalation")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TESTER_ESCALATE_HELP_AFTER)
    .action(async (feature: string, options: TesterEscalateOptions) => {
      setExitCode(await runTesterEscalate(feature, options, context));
    });
}
