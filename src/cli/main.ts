import { Command, CommanderError, Option } from "commander";
import pkg from "../../package.json" with { type: "json" };
import type { Language } from "../schemas/common.ts";
import type { CheckOptions } from "./commands/check.ts";
import { runCheck } from "./commands/check.ts";
import type { DiffOptions } from "./commands/diff.ts";
import { runDiff } from "./commands/diff.ts";
import type { InitOptions } from "./commands/init.ts";
import { runInit } from "./commands/init.ts";
import type { PublishOptions } from "./commands/publish.ts";
import { runPublish } from "./commands/publish.ts";
import type { SchemaExportOptions } from "./commands/schema-export.ts";
import { runSchemaExport } from "./commands/schema-export.ts";
import type { StatusOptions } from "./commands/status.ts";
import { runStatus } from "./commands/status.ts";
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
while config.yaml or any file of this feature is invalid.`;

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

/** Every command, in the order `--help` lists them. */
const REGISTRATIONS = [
  registerInit,
  registerCheck,
  registerPublish,
  registerStatus,
  registerDiff,
  registerSchema,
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
    .version(pkg.version)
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
