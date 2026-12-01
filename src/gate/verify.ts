import type { Config } from "../schemas/config.ts";
import type { Finding } from "./report.ts";
import { sortFindings } from "./report.ts";
import { gateLoosened } from "./verify-rules/config-rules.ts";
import type { HeadFeature, VerifyFeature } from "./verify-rules/dev-rules.ts";
import {
  escalationOpen,
  gateMissing,
  notHandedOff,
  planUncovered,
  staleContract,
} from "./verify-rules/dev-rules.ts";
import { unquoteGitPath } from "./verify-rules/paths.ts";
import {
  ciChanged,
  codePaths,
  handoffScope,
  noFeature,
  testerTestEdited,
} from "./verify-rules/paths-rules.ts";

// `continuum verify` on loaded trees (P5-11, CLI-02, SC5, EXT-03). Pure. Trusted inputs: the
// base tree, the trusted config, the changed paths, the branch and the PR author. The head tree
// is data: its config is read only to find loosening, its DEV records only to find gaps, so
// nothing written in the head can make a rule pass.

export type { HeadFeature, VerifyFeature } from "./verify-rules/dev-rules.ts";

export interface VerifyInput {
  /** As listed by git (quoted paths allowed), both paths of a rename included. */
  readonly changedPaths: readonly string[];
  readonly branch: string | undefined;
  readonly prAuthor: string | undefined;
  readonly trustedConfig: Config;
  readonly headConfig: Config;
  /** The feature the branch `dev/<feature>` names, from the base tree; undefined when absent. */
  readonly base: VerifyFeature | undefined;
  /** The same feature in the head tree (empty records when the head has no folder for it). */
  readonly head: HeadFeature | undefined;
}

const DEV_BRANCH = /^dev\/(.+)$/;

/** The feature a `dev/<feature>` branch names, or undefined. */
export function featureOfBranch(branch: string | undefined): string | undefined {
  return branch === undefined ? undefined : DEV_BRANCH.exec(branch)?.[1];
}

function devRules(input: VerifyInput): Finding[] {
  const { base, head } = input;
  if (base === undefined || head === undefined) return [];
  return [
    ...notHandedOff(base, head),
    ...staleContract(base, head.devState?.contractVersion),
    ...escalationOpen(base, head),
    ...planUncovered(base, head),
    ...gateMissing(input.trustedConfig, head),
  ];
}

/** Every `verify/*` finding, sorted; an empty list is the only pass. */
export function verify(input: VerifyInput): Finding[] {
  const paths = [...new Set(input.changedPaths.map(unquoteGitPath))];
  const code = codePaths(paths, input.trustedConfig);
  const named = featureOfBranch(input.branch);
  const onBase = named !== undefined && input.base?.id === named ? named : undefined;
  return sortFindings([
    ...noFeature(code, onBase),
    ...handoffScope(paths, input.branch),
    ...ciChanged(paths),
    ...testerTestEdited(paths, input.trustedConfig, input.prAuthor),
    ...gateLoosened(code.length > 0, input.trustedConfig, input.headConfig),
    ...(onBase === undefined ? [] : devRules(input)),
  ]);
}
