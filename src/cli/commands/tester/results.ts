import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterResultsOptions {
  readonly input: string;
  readonly json?: boolean;
}

/** `continuum tester results <feature>`: a skeleton until P6-09 fills it. */
export function runTesterResults(
  _feature: string,
  options: TesterResultsOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester results", options, context));
}
