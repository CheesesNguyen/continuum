import type { Command } from "commander";
import type { CliContext } from "../context.ts";
import { refuseNotBuilt } from "../not-built.ts";

// `continuum verify` (P5-11 fills the body). The options are the inputs of PLAN "continuum verify":
// the trusted ones come from the base branch and the forge, never from the PR head.

export interface VerifyOptions {
  readonly baseDir: string;
  readonly trustedConfig: string;
  readonly changedFiles: string;
  readonly branch?: string;
  readonly prAuthor?: string;
  readonly json?: boolean;
}

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const VERIFY_HELP_AFTER = `
Read-only; runs no git. The repo root (the current folder) is the PR head and is
read as data only. Trusted inputs come only from the options: --base-dir, its
config.yaml as --trusted-config, the changed paths as --changed-files (git diff
--no-renames --name-status <base>...<head>; - for stdin), and from the forge
--branch and --pr-author. Exits 0 only with no finding, 1 when a rule fails, 2
when a file is invalid, 3 on a usage error.`;

export function runVerify(options: VerifyOptions, context: CliContext): Promise<number> {
  return Promise.resolve(refuseNotBuilt("verify", options, context));
}

/** Registers `continuum verify`. */
export function registerVerify(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("verify")
    .description(
      "Check a DEV pull request against the base branch's trusted config and the forge's facts; read-only",
    )
    .requiredOption("--base-dir <dir>", "a checkout of the base branch (git worktree add --detach)")
    .requiredOption(
      "--trusted-config <file>",
      "the base branch's config.yaml, <base-dir>/.continuum/config.yaml",
    )
    .requiredOption(
      "--changed-files <file>",
      "the changed paths: git diff --no-renames --name-status <base>...<head>; - for stdin",
    )
    .option("--branch <name>", "the pull request's head branch, such as dev/<feature>")
    .option("--pr-author <login>", "the pull request author's login on the forge")
    .option("--json", JSON_OPTION)
    .addHelpText("after", VERIFY_HELP_AFTER)
    .action(async (options: VerifyOptions) => {
      setExitCode(await runVerify(options, context));
    });
}
