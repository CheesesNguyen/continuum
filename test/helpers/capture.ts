import type { CliContext } from "../../src/cli/context.ts";

export interface CapturedOutput {
  readonly context: CliContext;
  readonly stdout: () => string;
  readonly stderr: () => string;
}

/** Builds a CliContext whose output is collected in memory for assertions. */
export function captureOutput(cwd = process.cwd()): CapturedOutput {
  const out: string[] = [];
  const err: string[] = [];
  return {
    context: {
      cwd,
      writeOut: (text) => out.push(text),
      writeErr: (text) => err.push(text),
    },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}
