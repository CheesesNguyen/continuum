import { Command, CommanderError, Option } from "commander";
import pkg from "../../package.json" with { type: "json" };
import { cliVersion } from "./cli-version.ts";
import type { Language } from "../schemas/common.ts";
import type { CheckOptions } from "./commands/check.ts";
import { runCheck } from "./commands/check.ts";
import type { DecisionAddOptions } from "./commands/decision-add.ts";
import { runDecisionAdd } from "./commands/decision-add.ts";
import type { DiffOptions } from "./commands/diff.ts";
import { runDiff } from "./commands/diff.ts";
import { registerDevCommands } from "./commands/dev/register.ts";
import { registerEscalation } from "./commands/escalation.ts";
import { registerHook } from "./commands/hook.ts";
import { registerTesterCommands } from "./commands/tester/register.ts";
import { registerTrace } from "./commands/trace.ts";
import { registerVerify } from "./commands/verify.ts";
import type { ExportDocxOptions } from "./commands/export.ts";
import { runExportDocx } from "./commands/export.ts";
import type { InitOptions } from "./commands/init.ts";
import { runInit } from "./commands/init.ts";
import type { ExportKiroSpecOptions } from "./commands/export-kiro-spec.ts";
import { runExportKiroSpec } from "./commands/export-kiro-spec.ts";
import type { InstallOptions } from "./commands/install.ts";
import { runInstall, runInstallKiro } from "./commands/install.ts";
import type { PublishOptions } from "./commands/publish.ts";
import { runPublish } from "./commands/publish.ts";
import type { ReadyOptions } from "./commands/ready.ts";
import { runReady } from "./commands/ready.ts";
import { registerHandoffCommands } from "./commands/handoff.ts";
import { registerReviewCommands } from "./commands/review/register.ts";
import type { SchemaExportOptions } from "./commands/schema-export.ts";
import { runSchemaExport } from "./commands/schema-export.ts";
import type { SlotsOptions } from "./commands/slots.ts";
import { runSlots, SLOT_ORDER } from "./commands/slots.ts";
import type { StartOptions } from "./commands/start.ts";
import { runStart } from "./commands/start.ts";
import type { StatusOptions } from "./commands/status.ts";
import { runStatus } from "./commands/status.ts";
import type { StepOptions } from "./commands/step.ts";
import { runStep } from "./commands/step.ts";
import type { CliContext } from "./context.ts";
import { EXIT_INTERNAL, EXIT_OK, EXIT_USAGE } from "./exit-codes.ts";
import { escapeControls, jsonEnvelope } from "./output.ts";

const LANGUAGES: readonly Language[] = ["vi", "en"];

/** Help is wrapped at a fixed width, never the terminal's, so it is byte-identical everywhere. */
const HELP_WIDTH = 80;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const ROOT_HELP_AFTER = `
Exit codes:
  0  success; for check, no problems found
  1  check only: the files are valid but the Readiness Gate fails
  2  a file the command reads is invalid or was changed after publishing
  3  usage error or refusal: bad arguments, no .continuum/, unknown feature or
     version, a file init would overwrite, unsafe path, concurrent publish
  4  internal error (a bug in continuum, not in your files)

With --json, a command writes one { ok, data, errors } envelope on stdout, also
for exit codes 2, 3 and 4. Each error has a stable rule code; see
docs/formats.md.`;

const CHECK_HELP_AFTER = `
Reads config.yaml and every feature, or only the named one. Exits 0 when there
is no problem, 1 when only Readiness Gate rules fail, 2 when a file it reads is
invalid.`;

const PUBLISH_HELP_AFTER = `
The Readiness Gate need not pass: its result is recorded in the version. A draft
equal to the latest version publishes nothing and exits 0. Refuses (exit 2)
while config.yaml or any file of this feature is invalid. Moves the BA Step to
publish; refuses (exit 3) from elicit, which must go through decompose first.`;

const STATUS_HELP_AFTER = `
Exits 0 whatever the Readiness Gate says; 2 when a file it reads is invalid
(config.yaml and every feature, or only the named one).`;

const DIFF_HELP_AFTER = `
Classification Decisions for exactly this pair of versions override the default
table; an ai-inferred one has no effect. Exits 0 whatever the outcome; 2 when
config.yaml or any file of this feature is invalid.`;

type SetExitCode = (code: number) => void;

function registerInit(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("init")
    .description(
      "Create .continuum/config.yaml and, with --feature, a Contract skeleton; never overwrites a file",
    )
    .addOption(
      new Option(
        "--language <language>",
        "language Contracts are written and rendered in, for a new config.yaml (default: vi)",
      ).choices(LANGUAGES),
    )
    .option(
      "--feature <id>",
      "also create .continuum/features/<id>/contract.yaml; <id> is a kebab-case feature ID",
    )
    .action(async (options: InitOptions) => {
      setExitCode(await runInit(options, context));
    });
}

const START_HELP_AFTER = `
Without a BA state and without --synced, writes nothing and prints the sync plan
to run first; then repeat with --synced. With --synced, creates config.yaml and
the Contract skeleton when missing (never overwriting) and state/ba.yaml at
elicit. With a BA state, reports its Step and changes nothing.`;

function registerStart(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("start")
    .description("Start or resume the BA Workflow on a feature at the elicit Step")
    .argument("<feature>", "a kebab-case feature ID")
    .addOption(
      new Option("--language <language>", "language for a new config.yaml (default: vi)").choices(
        LANGUAGES,
      ),
    )
    .option("--synced", "the sync plan has run; create the files")
    .option("--json", JSON_OPTION)
    .addHelpText("after", START_HELP_AFTER)
    .action(async (feature: string, options: StartOptions) => {
      setExitCode(await runStart(feature, options, context));
    });
}

const STEP_HELP_AFTER = `
Steps: elicit, decompose, publish, resolve-review, update. Moving to the current
Step changes nothing. Leaving decompose records the Readiness Gate result; it is
never required. Entering update without --synced writes nothing and prints the
sync plan to run first. Exits 2 when a file is invalid, 3 for a missing BA state
or an illegal move.`;

function registerStep(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("step")
    .description("Move the BA Workflow of a feature to another Step, if the move is legal")
    .argument("<feature>", "the feature")
    .argument("<step>", "the Step to move to")
    .option("--synced", "the sync plan has run (needed to enter update)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", STEP_HELP_AFTER)
    .action(async (feature: string, step: string, options: StepOptions) => {
      setExitCode(await runStep(feature, step, options, context));
    });
}

function registerCheck(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("check")
    .description(
      "Validate .continuum/ (YAML, schemas, integrity, version chain), then run the Readiness Gate; read-only",
    )
    .argument("[feature]", "check only this feature (default: every feature)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", CHECK_HELP_AFTER)
    .action(async (feature: string | undefined, options: CheckOptions) => {
      setExitCode(await runCheck(feature, options, context));
    });
}

function registerPublish(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("publish")
    .description(
      "Publish contract.yaml as the next immutable Contract Version and record the Readiness Gate result in state/ba.yaml",
    )
    .argument("<feature>", "the feature to publish")
    .option("--json", JSON_OPTION)
    .addHelpText("after", PUBLISH_HELP_AFTER)
    .action(async (feature: string, options: PublishOptions) => {
      setExitCode(await runPublish(feature, options, context));
    });
}

const READY_HELP_AFTER = `
Reads the raw Confluence Data Center REST responses CI or the DEV fetched:
<dir>/page.json, <dir>/comments.json and <dir>/versions.json. Required
Reviewers, tieBreaker and review come from --trusted-config, the base branch's
config.yaml; a PR head that changes them is refused (ready/config-changed).
Without it the result is advisory. Exits 0 when Ready, 1 when not, 2 when a
file is unreadable or invalid, 3 on a usage error.`;

function registerReady(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("ready")
    .description(
      "Decide Contract Ready from Sign-off evidence fetched from Confluence by CI or the DEV; read-only",
    )
    .argument("<feature>", "the feature to check")
    .argument("[version]", "a published version such as v2 (default: the latest)")
    .requiredOption("--evidence <dir>", "the folder holding the fetched REST responses")
    .option(
      "--trusted-config <file>",
      "the base branch's config.yaml (git show <base>:.continuum/config.yaml)",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", READY_HELP_AFTER)
    .action(async (feature: string, version: string | undefined, options: ReadyOptions) => {
      setExitCode(await runReady(feature, version, options, context));
    });
}

function registerStatus(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("status")
    .description(
      "Show each feature's latest Contract Version, draft edits, Readiness Gate, Contract Ready, open items and current Steps; read-only",
    )
    .argument("[feature]", "show only this feature (default: every feature)")
    .option(
      "--contract",
      "also print the latest Contract Version (or the draft, when none is published) as text in the Contract language",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", STATUS_HELP_AFTER)
    .action(async (feature: string | undefined, options: StatusOptions) => {
      setExitCode(await runStatus(feature, options, context));
    });
}

function registerDiff(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("diff")
    .description(
      "Classify each difference between two Contract Versions as Change or Clarification; read-only",
    )
    .argument("<feature>", "the feature to compare")
    .argument("[from]", "a published version such as v1, or draft (default: the latest version)")
    .argument("[to]", "a published version, or draft (default: draft, the working contract.yaml)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", DIFF_HELP_AFTER)
    .action(
      async (
        feature: string,
        from: string | undefined,
        to: string | undefined,
        options: DiffOptions,
      ) => {
        setExitCode(await runDiff(feature, { from, to }, options, context));
      },
    );
}

const DECISION_ADD_HELP_AFTER = `
The draft is a Decision without schemaVersion, id, feature and createdAt, as YAML
or JSON. The ID and createdAt come from the clock. Does not edit contract.yaml.
Exits 0 when the Decision is recorded; 2 when the draft or a file is invalid;
3 on a usage error or when no free ID is found.`;

function registerDecision(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("decision")
    .description("Record Decisions")
    .command("add")
    .description("Write one Decision file from a draft, with its ID and createdAt")
    .argument("<feature>", "the feature the Decision belongs to")
    .requiredOption("--input <file>", "the draft file, or - to read it from stdin")
    .option("--json", JSON_OPTION)
    .addHelpText("after", DECISION_ADD_HELP_AFTER)
    .action(async (feature: string, options: DecisionAddOptions) => {
      setExitCode(await runDecisionAdd(feature, options, context));
    });
}

const SLOTS_HELP_AFTER = `
Slots are listed in the order
${SLOT_ORDER.join(", ")}.
Exits 0; 2 when config.yaml is invalid.`;

function registerSlots(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("slots")
    .description(
      "Show which skill serves each Slot: a team binding from config.yaml, or the Base Skill; read-only",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", SLOTS_HELP_AFTER)
    .action(async (options: SlotsOptions) => {
      setExitCode(await runSlots(options, context));
    });
}

const INSTALL_HELP_AFTER = `
Writes only files: the skills under .claude/skills/, one block in AGENTS.md and,
when CLAUDE.md exists, an @AGENTS.md line. Never writes .claude/settings.json.
With --role dev it also writes .claude/agents/continuum-gate-reviewer.md and adds
one PreToolUse hook (continuum hook pre-edit) to .claude/settings.local.json,
keeping the rest of that file; it refuses one that is not valid JSON.
With --role tester it adds only one PreToolUse hook (continuum hook pre-read)
to .claude/settings.local.json, the same way.
Refuses (exit 3, nothing written) to replace a file you changed.`;

const INSTALL_KIRO_HELP_AFTER = `
Writes only files: the skills under .kiro/skills/ and one block in AGENTS.md.
Never writes CLAUDE.md, .kiro/steering/, .kiro/hooks/ or any permission file.
Refuses (exit 3, nothing written) to replace a file you changed.`;

const INSTALL_ROLES = ["dev", "tester"] as const;

function registerInstall(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  const install = program.command("install").description("Install Continuum into a Host Agent");
  install
    .command("claude-code")
    .description("Install the Continuum skills and the AGENTS.md routing block for Claude Code")
    .addOption(
      new Option("--role <role>", "also install the wiring for this Role").choices(INSTALL_ROLES),
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", INSTALL_HELP_AFTER)
    .action(async (options: InstallOptions) => {
      setExitCode(await runInstall(options, context));
    });
  install
    .command("kiro")
    .description("Install the Continuum skills and the AGENTS.md routing block for Kiro")
    .option("--json", JSON_OPTION)
    .addHelpText("after", INSTALL_KIRO_HELP_AFTER)
    .action(async (options: InstallOptions) => {
      setExitCode(await runInstallKiro(options, context));
    });
}

const EXPORT_KIRO_SPEC_HELP_AFTER = `
Writes only .kiro/specs/<feature>/requirements.md, from a published Contract
Version (default: the latest). Derived output: nothing reads it back, and a hand
edit is overwritten (edited: true). Never touches design.md or tasks.md. Exits
0; 2 while any file is invalid; 3 on a usage error, no published version or an
unsafe path.`;

function registerSchema(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("schema")
    .description("Work with the protocol's JSON Schemas")
    .command("export")
    .description("Print every protocol format as JSON Schema (Draft 2020-12)")
    .option(
      "--out <dir>",
      "write <name>.schema.json files here (must be inside the current directory) instead of printing to stdout",
    )
    .option(
      "--json",
      "with --out, write a { ok, data, errors } envelope listing the files written; without --out, stdout is the schemas themselves",
    )
    .action(async (options: SchemaExportOptions) => {
      setExitCode(await runSchemaExport(options, context));
    });
}

const EXPORT_DOCX_HELP_AFTER = `
Writes .continuum/.work/export/<feature>-v<N>.docx in the Contract language: a
cover, a table of contents, the Requirements with their acceptance criteria, the
Messages, Open Questions and Decisions, and a Sign-off table with one row per
Required Reviewer. The same version always gives the same bytes. Exits 0 when
written; 2 when a file is invalid; 3 on a usage error or an unsafe path.`;

function registerExport(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  const exportCommand = program
    .command("export")
    .description("Export a published Contract Version");
  exportCommand
    .command("kiro-spec")
    .description("Write a published Contract Version as a Kiro requirements.md")
    .argument("<feature>", "the feature to export")
    .option("--contract-version <vN>", "the published version to export (default: the latest)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", EXPORT_KIRO_SPEC_HELP_AFTER)
    .action(async (feature: string, options: ExportKiroSpecOptions) => {
      setExitCode(await runExportKiroSpec(feature, options, context));
    });
  exportCommand
    .command("docx")
    .description("Write a published Contract Version as a Word document")
    .argument("<feature>", "the feature to export")
    .argument("[version]", "a published version such as v1 (default: the latest version)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", EXPORT_DOCX_HELP_AFTER)
    .action(async (feature: string, version: string | undefined, options: ExportDocxOptions) => {
      setExitCode(await runExportDocx(feature, version, options, context));
    });
}

/** Every command, in the order `--help` lists them. */
const REGISTRATIONS = [
  registerInit,
  registerStart,
  registerStep,
  registerCheck,
  registerPublish,
  registerReviewCommands,
  registerReady,
  registerHandoffCommands,
  registerStatus,
  registerDiff,
  registerDecision,
  registerSlots,
  registerInstall,
  registerExport,
  registerSchema,
  registerDevCommands,
  registerTesterCommands,
  registerEscalation,
  registerVerify,
  registerTrace,
  registerHook,
] as const;

function registerCommands(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  for (const register of REGISTRATIONS) register(program, context, setExitCode);
}

const JSON_FLAG = "--json";
const COMMANDER_ERROR_PREFIX = /^error: /;

function buildProgram(context: CliContext, setExitCode: SetExitCode, isJson: boolean): Command {
  const program = new Command()
    .name("continuum")
    .description(
      "Deterministic checks and state transitions for the Continuum protocol. Makes no network or LLM calls; all state is files in the repo.",
    )
    .version(cliVersion(pkg.version))
    .addHelpText("after", ROOT_HELP_AFTER)
    .exitOverride()
    // Subcommands copy this when they are created, so it is set before registerCommands.
    .configureHelp({ helpWidth: HELP_WIDTH })
    .configureOutput({
      writeOut: context.writeOut,
      writeErr: context.writeErr,
      // Under --json a parse error becomes an envelope on stdout (see `run`), never stderr text.
      // Commander echoes the user's arguments, so every line is escaped; line breaks are kept.
      outputError: (text, write) => {
        if (!isJson) write(text.split("\n").map(escapeControls).join("\n"));
      },
    })
    // With subcommands registered, Commander would print help for a bare `continuum`; keep it a
    // silent no-op and report a stray word as an unknown command.
    .allowExcessArguments()
    .action(() => {
      const [first] = program.args;
      if (first !== undefined) {
        program.error(`error: unknown command '${first}'`, { code: "commander.unknownCommand" });
      }
    });
  registerCommands(program, context, setExitCode);
  return program;
}

/** Reports a failure: an envelope on stdout under --json, else text on stderr. */
function report(context: CliContext, isJson: boolean, error: unknown): number {
  if (error instanceof CommanderError) {
    if (error.exitCode === 0) return EXIT_OK;
    const message = error.message.replace(COMMANDER_ERROR_PREFIX, "");
    if (isJson)
      context.writeOut(jsonEnvelope(false, null, [{ rule: "usage/invalid-arguments", message }]));
    return EXIT_USAGE;
  }
  const message = error instanceof Error ? error.message : String(error);
  if (isJson) {
    context.writeOut(jsonEnvelope(false, null, [{ rule: "internal/error", message }]));
  } else {
    context.writeErr(`continuum: internal error: ${escapeControls(message)}\n`);
  }
  return EXIT_INTERNAL;
}

/** Runs the CLI for `argv` (without the node/binary prefix) and returns the exit code. */
export async function run(argv: readonly string[], context: CliContext): Promise<number> {
  let exitCode = EXIT_OK;
  const isJson = argv.includes(JSON_FLAG);
  const program = buildProgram(
    context,
    (code) => {
      exitCode = code;
    },
    isJson,
  );
  try {
    await program.parseAsync([...argv], { from: "user" });
    return exitCode;
  } catch (error) {
    return report(context, isJson, error);
  }
}
