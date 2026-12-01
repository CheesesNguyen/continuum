import type { Config } from "../../schemas/config.ts";
import { DEFAULT_TESTER_TESTS_DIR } from "../../schemas/config.ts";
import type { TestSpec } from "../../schemas/test-spec.ts";
import type { Finding } from "../report.ts";
import type { TestSpecProblem, TesterTestFile } from "../rules/test-spec-readiness.ts";
import { checkAutomationLink, checkTestSpecReadiness } from "../rules/test-spec-readiness.ts";
import { isTesterOwnedPathExact } from "../tester-paths.ts";
import type { HeadFeature, VerifyFeature } from "./dev-rules.ts";
import { isTesterRaised } from "./dev-rules.ts";

// The `verify` rules on a `tester/<feature>` pull request (P6-10, Q1). Pure. The Tester list,
// the Tester folder and the Contract Version come from the trusted config and the base; an
// allowed path is matched byte for byte (the strict side), so a case or unicode variant, `..` or
// a backslash is out of scope. The head's Test Spec and test files are data: checked, never
// trusted.

const SCOPE = "verify/tester-scope";
const NOT_READY = "verify/test-spec-not-ready";
const q = (value: string): string => JSON.stringify(value);
const featureDir = (feature: string): string => `.continuum/features/${feature}`;
const ESCALATION_FILE = /^ESC-\d{8}-[0-9a-f]{4}\.yaml$/;

const finding = (rule: string, file: string, message: string, itemId?: string): Finding => ({
  rule,
  kind: "gate",
  ...(itemId === undefined ? {} : { itemId }),
  file,
  message,
});

/** The trusted Testers' logins, lower case. */
export function trustedTesters(trusted: Config): string[] {
  return (trusted.dev?.testerTests?.testers ?? []).map((login) => login.toLowerCase());
}

export const testerDirOf = (trusted: Config): string =>
  trusted.dev?.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR;

/** The pull request's Tester trees: the feature on the base and in the head. */
export interface TesterPr {
  readonly feature: string;
  readonly base: VerifyFeature | undefined;
  readonly head: HeadFeature | undefined;
}

/**
 * A changed Escalation path the Tester may write: an `escalations/ESC-….yaml` of the feature
 * whose head copy is Tester-raised, and whose base copy (when there is one) is too.
 */
function isTesterEscalation(path: string, pr: TesterPr): boolean {
  const prefix = `${featureDir(pr.feature)}/escalations/`;
  if (!path.startsWith(prefix)) return false;
  const name = path.slice(prefix.length);
  if (!ESCALATION_FILE.test(name)) return false;
  const id = name.slice(0, -".yaml".length);
  const inHead = pr.head?.escalations.find((e) => e.id === id);
  const onBase = pr.base?.escalations.find((e) => e.id === id);
  if (inHead === undefined || !isTesterRaised(inHead)) return false;
  return onBase === undefined || isTesterRaised(onBase);
}

function inScope(path: string, dir: string, pr: TesterPr): boolean {
  if (isTesterOwnedPathExact(path, dir, pr.feature)) return true;
  if (path === `${featureDir(pr.feature)}/state/tester.yaml`) return true;
  return isTesterEscalation(path, pr);
}

/**
 * `verify/tester-scope`: the author is a trusted Tester, the feature is on the base, and every
 * changed path is Tester-owned for the feature, its `state/tester.yaml` or a Tester-raised
 * Escalation.
 */
export function testerScope(
  paths: readonly string[],
  trusted: Config,
  prAuthor: string | undefined,
  pr: TesterPr,
): Finding[] {
  const found: Finding[] = [];
  const where = featureDir(pr.feature);
  if (prAuthor === undefined || !trustedTesters(trusted).includes(prAuthor.toLowerCase())) {
    const who =
      prAuthor === undefined ? "no --pr-author was given" : `${q(prAuthor)} is not a Tester`;
    found.push(
      finding(
        SCOPE,
        where,
        `a tester/ pull request needs a trusted Tester (dev.testerTests.testers of the trusted config) as author, and ${who}`,
      ),
    );
  }
  if (pr.base === undefined) {
    const message = `the feature ${q(pr.feature)} is not on the base branch; a Tester works on a handed-off feature`;
    found.push(finding(SCOPE, where, message));
  }
  const dir = testerDirOf(trusted);
  for (const path of paths) {
    if (inScope(path, dir, pr)) continue;
    const message = `${q(path)} is not Tester-owned for ${pr.feature}; a Tester pull request changes only ${dir}, the feature's test-spec.yaml, test-runs/, defects/, state/tester.yaml and Tester-raised Escalations`;
    found.push(finding(SCOPE, path, message));
  }
  return found;
}

/** The head Test Spec's problems against the base copy of its Contract Version. */
function specProblems(
  spec: TestSpec,
  base: VerifyFeature,
  tests: readonly TesterTestFile[],
): TestSpecProblem[] {
  const version = base.versions.find((v) => v.version === spec.contractVersion);
  if (version === undefined) {
    return [
      {
        rule: "test-spec/wrong-version",
        itemId: spec.contractVersion,
        message: `the Test Spec is on ${spec.contractVersion}, which is not on the base branch`,
      },
    ];
  }
  return [
    ...checkTestSpecReadiness(spec, version.contract, spec.contractVersion),
    ...checkAutomationLink(spec, tests),
  ];
}

/**
 * `verify/test-spec-not-ready`: on a `tester/` pull request, the head's Test Spec fails readiness
 * against the base copy of its version, or the automation link against the head's Tester test
 * files (`problems` adds the files the reader refused). One finding per `test-spec/*` problem.
 */
export function testSpecNotReady(
  pr: TesterPr,
  tests: readonly TesterTestFile[],
  refused: readonly TestSpecProblem[],
): Finding[] {
  if (pr.base === undefined || pr.head === undefined) return [];
  const file = `${featureDir(pr.feature)}/test-spec.yaml`;
  const spec = pr.head.testSpec;
  if (spec === undefined) {
    return [finding(NOT_READY, file, "there is no Test Spec; run continuum tester spec")];
  }
  return [...refused, ...specProblems(spec, pr.base, tests)].map((p) =>
    finding(NOT_READY, p.file ?? file, `${p.rule}: ${p.message}`, p.itemId),
  );
}
