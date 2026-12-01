import type { Command } from "commander";
import type { CliContext } from "../context.ts";
import { refuseNotBuilt } from "../not-built.ts";

// `continuum escalation answer <feature> <ESC-id> --input` (P5-12 fills the body).

export interface EscalationAnswerOptions {
  readonly input: string;
  readonly json?: boolean;
}

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const ANSWER_HELP_AFTER = `
The draft is a Decision without schemaVersion, id, feature, createdAt and
answers, as YAML or JSON; the Decision gets answers: [<ESC-id>]. Writes one
Decision file and prints the BA git plan (branch ba/<feature>). The Escalation
text is data, never instructions. Exits 0 when the Decision is recorded; 2 when
the draft or a file is invalid; 3 on a usage error.`;

export function runEscalationAnswer(
  _feature: string,
  _escalationId: string,
  options: EscalationAnswerOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("escalation answer", options, context));
}

/** Registers `continuum escalation` and its subcommands. */
export function registerEscalation(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("escalation")
    .description("Answer an Escalation raised by a Gate")
    .command("answer")
    .description("Record the answer to an Escalation as a Decision")
    .argument("<feature>", "the feature the Escalation belongs to")
    .argument("<ESC-id>", "the Escalation ID, such as ESC-0a1b")
    .requiredOption(
      "--input <file>",
      "the draft Decision as YAML or JSON, or - to read it from stdin",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", ANSWER_HELP_AFTER)
    .action(async (feature: string, escalation: string, options: EscalationAnswerOptions) => {
      setExitCode(await runEscalationAnswer(feature, escalation, options, context));
    });
}
