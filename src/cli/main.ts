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

type SetExitCode = (code: number) => void;

function registerCommands(program: Command, context: CliContext, setExitCode: SetExitCode): void {
  program
    .command("init")
    .description("Create .continuum/config.yaml and, with --feature, a Contract skeleton")
    .addOption(new Option("--language <language>", "Contract language").choices(LANGUAGES))
    .option("--feature <id>", "also create .continuum/features/<id>/contract.yaml")
    .action(async (options: InitOptions) => {
      setExitCode(await runInit(options, context));
    });
  program
    .command("check")
    .description("Report YAML, schema and integrity problems in .continuum/")
    .argument("[feature]", "check only this feature")
    .option("--json", "write a { ok, data, errors } envelope on stdout")
    .action(async (feature: string | undefined, options: CheckOptions) => {
      setExitCode(await runCheck(feature, options, context));
    });
  program
    .command("publish")
    .description("Publish the working draft as the next immutable Contract Version")
    .argument("<feature>", "the feature to publish")
    .option("--json", "write a { ok, data, errors } envelope on stdout")
    .action(async (feature: string, options: PublishOptions) => {
      setExitCode(await runPublish(feature, options, context));
    });
  program
    .command("status")
    .description("Show where each feature stands: versions, Readiness Gate, Contract Ready")
    .argument("[feature]", "show only this feature")
    .option("--contract", "also print the latest Contract Version (or the draft) as text")
    .option("--json", "write a { ok, data, errors } envelope on stdout")
    .action(async (feature: string | undefined, options: StatusOptions) => {
      setExitCode(await runStatus(feature, options, context));
    });
  program
    .command("diff")
    .description(
      "Classify each difference between two Contract Versions as Change or Clarification",
    )
    .argument("<feature>", "the feature to compare")
    .argument("[from]", "a published version such as v1, or draft (default: the latest version)")
    .argument("[to]", "a published version, or draft (default: draft, the working contract.yaml)")
    .option("--json", "write a { ok, data, errors } envelope on stdout")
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
  program
    .command("schema")
    .description("Work with the protocol's JSON Schemas")
    .command("export")
    .description("Export every protocol format as JSON Schema (Draft 2020-12)")
    .option(
      "--out <dir>",
      "write <name>.schema.json files here (must be inside the current directory) instead of printing to stdout",
    )
    .option("--json", "with --out, write a { ok, data, errors } envelope listing the files written")
    .action(async (options: SchemaExportOptions) => {
      setExitCode(await runSchemaExport(options, context));
    });
}

const JSON_FLAG = "--json";
const COMMANDER_ERROR_PREFIX = /^error: /;

function buildProgram(context: CliContext, setExitCode: SetExitCode, isJson: boolean): Command {
  const program = new Command()
    .name("continuum")
    .description("Deterministic checks and state transitions for the Continuum protocol")
    .version(pkg.version)
    .exitOverride()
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
