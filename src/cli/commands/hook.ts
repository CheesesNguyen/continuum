import type { Command } from "commander";
import { Option } from "commander";
import type { CliContext } from "../context.ts";
import { refuseNotBuilt } from "../not-built.ts";

// `continuum hook pre-edit --host <host>` (P5-12 fills the body). Runs inside a Host Agent hook.

export const HOOK_HOSTS = ["claude-code"] as const;

export interface HookPreEditOptions {
  readonly host: (typeof HOOK_HOSTS)[number];
}

type SetExitCode = (code: number) => void;

const PRE_EDIT_HELP_AFTER = `
Reads the host's hook JSON on stdin (at most 1 MiB) and exits 2 with a message
when the file it is about to edit is inside the Tester tests folder, a symlink
at any level of the path counting as inside; else 0. Unparseable input exits 0
with a warning on stderr: verify is the authoritative check. Shell writes are
not seen.`;

export function runHookPreEdit(_options: HookPreEditOptions, context: CliContext): Promise<number> {
  return Promise.resolve(refuseNotBuilt("hook pre-edit", {}, context));
}

/** Registers `continuum hook` and its subcommands. */
export function registerHook(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("hook")
    .description("Run a Host Agent hook")
    .command("pre-edit")
    .description("Refuse an edit of a Tester test; reads the hook JSON on stdin")
    .addOption(
      new Option("--host <host>", "the Host Agent that calls the hook")
        .choices(HOOK_HOSTS)
        .makeOptionMandatory(),
    )
    .addHelpText("after", PRE_EDIT_HELP_AFTER)
    .action(async (options: HookPreEditOptions) => {
      setExitCode(await runHookPreEdit(options, context));
    });
}
