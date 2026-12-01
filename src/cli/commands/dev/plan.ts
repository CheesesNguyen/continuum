import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface DevPlanOptions {
  readonly input: string;
  readonly json?: boolean;
}

/** `continuum dev plan <feature> --input`: a skeleton until P5-09 fills it. */
export function runDevPlan(
  _feature: string,
  options: DevPlanOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("dev plan", options, context));
}
