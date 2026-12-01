import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterStepOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

/** `continuum tester step <feature>`: a skeleton until P6-08 fills it. */
export function runTesterStep(
  _feature: string,
  _step: string,
  options: TesterStepOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester step", options, context));
}
