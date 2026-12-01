import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterStartOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

/** `continuum tester start <feature>`: a skeleton until P6-08 fills it. */
export function runTesterStart(
  _feature: string,
  options: TesterStartOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester start", options, context));
}
