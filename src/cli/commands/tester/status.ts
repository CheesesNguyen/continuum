import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterStatusOptions {
  readonly json?: boolean;
}

/** `continuum tester status <feature>`: a skeleton until P6-08 fills it. */
export function runTesterStatus(
  _feature: string,
  options: TesterStatusOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester status", options, context));
}
