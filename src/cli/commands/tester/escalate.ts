import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface TesterEscalateOptions {
  readonly input?: string;
  readonly close?: string;
  readonly json?: boolean;
}

/** `continuum tester escalate <feature>`: a skeleton until P6-09 fills it. */
export function runTesterEscalate(
  _feature: string,
  options: TesterEscalateOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("tester escalate", options, context));
}
