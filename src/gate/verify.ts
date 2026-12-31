import type { Config } from "../schemas/config.ts";
import type { Finding } from "./report.ts";
import type { TestSpecProblem, TesterTestFile } from "./rules/test-spec-readiness.ts";
import { sortFindings } from "./report.ts";
import { gateLoosened } from "./verify-rules/config-rules.ts";
import type { HeadFeature, VerifyFeature } from "./verify-rules/dev-rules.ts";
import {
  defectOpen,
  escalationOpen,
  featureNotOnBase,
  gateMissing,
  notHandedOff,
  planUncovered,
  readinessFailed,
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
import { testerScope, testSpecNotReady } from "./verify-rules/tester-rules.ts";

// `continuum verify` on loaded trees (P5-11, CLI-02, SC5, EXT-03). Pure. Trusted inputs: the
// base tree, the trusted config, the changed paths, the branch and the PR author. The head tree
// is data: its config is read only to find loosening, its DEV records only to find gaps, so
// nothing written in the head can make a rule pass. A `tester/<feature>` branch (Phase 6) runs the
// Tester rules instead of the DEV ones; the Tester list and the Contract Version stay trusted.

export type { HeadFeature, VerifyFeature } from "./verify-rules/dev-rules.ts";

export interface VerifyInput {
  /** As listed by git (quoted paths allowed), both paths of a rename included. */
  readonly changedPaths: readonly string[];
  readonly branch: string | undefined;
  readonly prAuthor: string | undefined;
  readonly trustedConfig: Config;
  readonly headConfig: Config;
  /** The feature the branch `dev/<feature>` or `tester/<feature>` names, from the base tree. */
  readonly base: VerifyFeature | undefined;
  /** The same feature in the head tree (empty records when the head has no folder for it). */
  readonly head: HeadFeature | undefined;
  /** The head's Tester test files, and the ones the reader refused (`tester/` branches only). */
  readonly headTests?: {
    readonly files: readonly TesterTestFile[];
    readonly refused: readonly TestSpecProblem[];
  };
}

const DEV_BRANCH = /^dev\/(.+)$/;
const TESTER_BRANCH = /^tester\/(.+)$/;

/** The feature a `dev/<feature>` branch names, or undefined. */
export function featureOfBranch(branch: string | undefined): string | undefined {
  return branch === undefined ? undefined : DEV_BRANCH.exec(branch)?.[1];
}

/** The feature a `tester/<feature>` branch names, or undefined. */
export function featureOfTesterBranch(branch: string | undefined): string | undefined {
  return branch === undefined ? undefined : TESTER_BRANCH.exec(branch)?.[1];
}

function devRules(input: VerifyInput): Finding[] {
  const { base, head } = input;
  if (base === undefined || head === undefined) return [];
  return [
    ...notHandedOff(base, head),
    ...staleContract(base, head.devState?.contractVersion),
    ...readinessFailed(base, head.devState?.contractVersion, input.trustedConfig),
    ...escalationOpen(base, head),
    ...defectOpen(base, head.devState?.contractVersion),
    ...planUncovered(base, head),
    ...gateMissing(input.trustedConfig, head),
  ];
}

/** A `tester/<feature>` pull request: Tester scope and Test Spec readiness, no DEV rule. */
function testerPr(input: VerifyInput, paths: readonly string[], feature: string): Finding[] {
  const base = input.base?.id === feature ? input.base : undefined;
  const pr = { feature, base, head: base === undefined ? undefined : input.head };
  const tests = input.headTests ?? { files: [], refused: [] };
  return sortFindings([
    ...ciChanged(paths),
    ...testerScope(paths, input.trustedConfig, input.prAuthor, pr),
    ...testSpecNotReady(pr, tests.files, tests.refused),
  ]);
}

/** Every `verify/*` finding, sorted; an empty list is the only pass. */
export function verify(input: VerifyInput): Finding[] {
  const paths = [...new Set(input.changedPaths.map(unquoteGitPath))];
  const tester = featureOfTesterBranch(input.branch);
  if (tester !== undefined) return testerPr(input, paths, tester);
  const code = codePaths(paths, input.trustedConfig);
  const named = featureOfBranch(input.branch);
  const onBase = named !== undefined && input.base?.id === named ? named : undefined;
  return sortFindings([
    ...noFeature(code, onBase),
    ...handoffScope(paths, input.branch),
    ...ciChanged(paths),
    ...testerTestEdited(paths, input.trustedConfig, input.prAuthor),
    ...gateLoosened(code.length > 0, input.trustedConfig, input.headConfig),
    ...(named !== undefined && onBase === undefined ? featureNotOnBase(paths, named) : []),
    ...(onBase === undefined ? [] : devRules(input)),
  ]);
}
