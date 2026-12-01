import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterSpecOptions {
  readonly input?: string;
  readonly reviewed?: string;
  readonly checkTests?: boolean;
  readonly json?: boolean;
}

/** `continuum tester spec <feature>`: a skeleton until P6-08 fills it. */
export function runTesterSpec(
  _feature: string,
  options: TesterSpecOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester spec", options, context));
}
