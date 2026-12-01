import type { Command } from "commander";
import type { CliContext } from "../context.ts";
import { refuseNotBuilt } from "../not-built.ts";

// `continuum trace <feature> [id]` (P5-12 fills the body).

export interface TraceOptions {
  readonly json?: boolean;
}

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const TRACE_HELP_AFTER = `
Reads the DEV's Contract Version, test-spec.yaml when present, dev/plan.yaml and
the Phase Gate results in state/dev.yaml. Per acceptance criterion: its
Requirement, the test cases that list it, the phase that completes it and that
phase's files, with gaps listed. The files are what the DEV's agent reported at
each Gate. Exits 0; 2 when a file is invalid; 3 on a usage error.`;

export function runTrace(
  _feature: string,
  _id: string | undefined,
  options: TraceOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("trace", options, context));
}

/** Registers `continuum trace`. */
export function registerTrace(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("trace")
    .description(
      "Trace requirements to acceptance criteria, test cases, phases and files; read-only",
    )
    .argument("<feature>", "the feature to trace")
    .argument("[id]", "only this REQ or AC ID (default: every one)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TRACE_HELP_AFTER)
    .action(async (feature: string, id: string | undefined, options: TraceOptions) => {
      setExitCode(await runTrace(feature, id, options, context));
    });
}
