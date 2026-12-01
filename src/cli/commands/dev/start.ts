import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface DevStartOptions {
  readonly synced?: boolean;
  readonly json?: boolean;
}

/** `continuum dev start <feature>`: a skeleton until P5-09 fills it. */
export function runDevStart(
  _feature: string,
  options: DevStartOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("dev start", options, context));
}
