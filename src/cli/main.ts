import { Command, CommanderError } from "commander";
import pkg from "../../package.json" with { type: "json" };
import type { CliContext } from "./context.ts";
import { EXIT_INTERNAL, EXIT_OK, EXIT_USAGE } from "./exit-codes.ts";

function buildProgram(context: CliContext): Command {
  return new Command()
    .name("continuum")
    .description("Deterministic checks and state transitions for the Continuum protocol")
    .version(pkg.version)
    .exitOverride()
    .configureOutput({ writeOut: context.writeOut, writeErr: context.writeErr });
}

/** Runs the CLI for `argv` (without the node/binary prefix) and returns the exit code. */
export async function run(argv: readonly string[], context: CliContext): Promise<number> {
  const program = buildProgram(context);
  try {
    await program.parseAsync([...argv], { from: "user" });
    return EXIT_OK;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ? EXIT_OK : EXIT_USAGE;
    }
    const message = error instanceof Error ? error.message : String(error);
    context.writeErr(`continuum: internal error: ${message}\n`);
    return EXIT_INTERNAL;
  }
}
