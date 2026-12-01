import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface DevResumeOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

/** `continuum dev resume <feature>`: a skeleton until P5-09 fills it. */
export function runDevResume(
  _feature: string,
  options: DevResumeOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("dev resume", options, context));
}
