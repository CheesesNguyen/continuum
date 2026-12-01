import type { CliContext } from "../../context.ts";
import { refuseNotBuilt } from "../../not-built.ts";

export interface GateBriefOptions {
  readonly changedFiles?: string;
  readonly json?: boolean;
}

export interface GateRecordOptions {
  readonly input: string;
  readonly changedFiles?: string;
  readonly json?: boolean;
}

/** `continuum gate brief <feature>`: a skeleton until P5-10 fills it. */
export function runGateBrief(
  _feature: string,
  options: GateBriefOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("gate brief", options, context));
}

/** `continuum gate record <feature> --input`: a skeleton until P5-10 fills it. */
export function runGateRecord(
  _feature: string,
  options: GateRecordOptions,
  context: CliContext,
): Promise<number> {
  return Promise.resolve(refuseNotBuilt("gate record", options, context));
}
