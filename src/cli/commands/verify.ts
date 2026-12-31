import { resolve } from "node:path";
import type { Command } from "commander";
import type { Finding } from "../../gate/report.ts";
import type { HeadFeature, VerifyFeature } from "../../gate/verify.ts";
import { testsUnreadable } from "../../gate/rules/test-spec-readiness.ts";
import { featureOfBranch, featureOfTesterBranch, verify } from "../../gate/verify.ts";
import { testerDirOf } from "../../gate/verify-rules/tester-rules.ts";
import { parseChangedPaths } from "../../handoff/scope.ts";
import type { Tree } from "../../io/base-tree.ts";
import { readTree } from "../../io/base-tree.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { readTesterTests } from "../../io/tester-tests.ts";
import { loadYaml } from "../../io/yaml.ts";
import { plural } from "../../render/plural.ts";
import { FeatureId } from "../../schemas/common.ts";
import { Config } from "../../schemas/config.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK } from "../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  repoProblem,
} from "../output.ts";
import type { Output } from "./review/input.ts";
import { readFileInput, readInput, refuseFindings, refuseUsage } from "./review/input.ts";

// `continuum verify` (P5-11, CLI-02, SC5, EXT-03; P6-10): the authoritative check of a DEV or a
// Tester pull request.
// Read-only, runs no git. Trusted: --base-dir (read once, refusing any symlink), --trusted-config,
// --changed-files, --branch and --pr-author. The repo root (the PR head) is data: it can only
// make a rule fail. Exit 0 only with no finding, 1 when a rule fails, 2 when an input is invalid.

export interface VerifyOptions {
  readonly baseDir: string;
  readonly trustedConfig: string;
  readonly changedFiles: string;
  readonly branch?: string;
  readonly prAuthor?: string;
  readonly json?: boolean;
}

type SetExitCode = (code: number) => void;
type Read<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly exit: number };

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";
const NOT_VERIFIED = "not verified: fix the problems above first";
const DEV_STATE_FILE = "state/dev.yaml";

const VERIFY_HELP_AFTER = `
Read-only; runs no git. The repo root (the current folder) is the PR head and is
read as data only. Trusted inputs come only from the options: --base-dir, its
config.yaml as --trusted-config, the changed paths as --changed-files (git diff
--no-renames --name-status <base>...<head>; - for stdin), and from the forge
--branch and --pr-author. Exits 0 only with no finding, 1 when a rule fails, 2
when a file is invalid, 3 on a usage error. A tester/<feature> branch runs the
Tester rules (tester-scope, test-spec-not-ready) instead of the DEV ones.`;

const failed = (exit: number): Read<never> => ({ ok: false, exit });

async function changedPaths(options: VerifyOptions, output: Output): Promise<Read<string[]>> {
  const read = await readInput(options.changedFiles, output.context);
  if (read.kind === "failed") return failed(refuseFindings(output, [read.finding], NOT_VERIFIED));
  return { ok: true, value: parseChangedPaths(read.text) };
}

async function trustedConfig(options: VerifyOptions, output: Output): Promise<Read<Config>> {
  const read = await readFileInput(options.trustedConfig, output.context);
  if (read.kind === "failed") return failed(refuseFindings(output, [read.finding], NOT_VERIFIED));
  const loaded = loadYaml(read.text, Config, read.label);
  if (loaded.ok) return { ok: true, value: loaded.value };
  return failed(refuseFindings(output, loaded.errors.map(loadErrorToFinding), NOT_VERIFIED));
}

/** The tree when it has no problem; else exit 2 after writing them, each file under `label`. */
function usable(tree: Tree, label: string, output: Output): Read<Tree> {
  if (tree.errors.length === 0) return { ok: true, value: tree };
  const findings = tree.errors.map((error) => ({
    ...loadErrorToFinding(error),
    file: `${label}:${error.file}`,
  }));
  return failed(refuseFindings(output, findings, NOT_VERIFIED));
}

function verifyFeature(feature: LoadedFeature, tree: Tree): VerifyFeature {
  return {
    id: feature.id,
    versions: feature.versions.map((v) => v.value),
    decisions: feature.decisions.map((d) => d.value),
    versionBytes: tree.versionBytes,
    escalations: feature.escalations.map((e) => e.value),
    defects: feature.defects.map((d) => d.value),
  };
}

/** The head's records of `id`; an absent folder has none, which the DEV rules report. */
function headFeature(id: string, tree: Tree): HeadFeature {
  const feature = tree.feature;
  if (feature === undefined) {
    const none = { id, versions: [], decisions: [], versionBytes: new Map<string, string>() };
    const records = { escalations: [], defects: [], testSpec: undefined };
    return { ...none, ...records, devState: undefined, devPlan: undefined };
  }
  const state = feature.states.find((s) => s.file === `${feature.dir}/${DEV_STATE_FILE}`);
  return {
    ...verifyFeature(feature, tree),
    testSpec: feature.testSpec?.value,
    devState: state?.value,
    devPlan: feature.devPlan?.value,
  };
}

/** The feature a `dev/` or `tester/` branch names, when its name is a valid feature ID. */
function branchFeature(branch: string | undefined): string | undefined {
  const named = featureOfTesterBranch(branch) ?? featureOfBranch(branch);
  return named !== undefined && FeatureId.safeParse(named).success ? named : undefined;
}

interface Trees {
  readonly base: Tree;
  readonly head: Tree;
}

async function readTrees(
  options: VerifyOptions,
  feature: string | undefined,
  output: Output,
): Promise<Read<Trees>> {
  const { context } = output;
  const baseTree = await readTree(resolve(context.cwd, options.baseDir), feature);
  const base = usable(baseTree, "base", output);
  if (!base.ok) return base;
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    return failed(refuseUsage(output, problem.rule, problem.message));
  }
  const head = usable(await readTree(search.root, feature), "head", output);
  if (!head.ok) return head;
  return { ok: true, value: { base: base.value, head: head.value } };
}

/** On a `tester/` branch, the head's Tester test files, read under the trusted folder. */
async function testerTestsOf(branch: string | undefined, root: string, trusted: Config) {
  if (featureOfTesterBranch(branch) === undefined) return undefined;
  const tests = await readTesterTests(root, testerDirOf(trusted));
  return { files: tests.files, refused: tests.refused.map(testsUnreadable) };
}

/** What the summary says was checked; a `dev/` or `tester/` branch's feature may be off the base. */
function checkedFeature(feature: string | undefined, branch: string | undefined): string {
  if (feature !== undefined) return `feature ${escapeControls(feature)}`;
  const named = featureOfTesterBranch(branch) ?? featureOfBranch(branch);
  if (named === undefined) return "no dev/<feature> branch";
  return `feature ${escapeControls(named)} is not on the base branch`;
}

function report(
  output: Output,
  feature: string | undefined,
  branch: string | undefined,
  paths: number,
  findings: readonly Finding[],
): number {
  const passed = findings.length === 0;
  if (output.isJson) {
    const data = { feature: feature ?? null, changedPaths: paths, passed };
    output.context.writeOut(jsonEnvelope(passed, data, findings));
  } else {
    const outcome = passed ? "passed" : plural(findings.length, "problem");
    const what = checkedFeature(feature, branch);
    const summary = `verify: ${outcome} (${what}, ${plural(paths, "changed path")})`;
    output.context.writeOut([...findings.map(formatFindingLine), summary, ""].join("\n"));
  }
  return passed ? EXIT_OK : EXIT_GATE_FAILED;
}

export async function runVerify(options: VerifyOptions, context: CliContext): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const paths = await changedPaths(options, output);
  if (!paths.ok) return paths.exit;
  const trusted = await trustedConfig(options, output);
  if (!trusted.ok) return trusted.exit;
  const trees = await readTrees(options, branchFeature(options.branch), output);
  if (!trees.ok) return trees.exit;
  const { base, head } = trees.value;
  const baseFeature = base.feature;
  // A tree with no error loaded its config.yaml.
  const headConfig = (head.config as NonNullable<Tree["config"]>).value;
  const headTests = await testerTestsOf(options.branch, head.root, trusted.value);
  const findings = verify({
    ...(headTests === undefined ? {} : { headTests }),
    changedPaths: paths.value,
    branch: options.branch,
    prAuthor: options.prAuthor,
    trustedConfig: trusted.value,
    headConfig,
    base: baseFeature === undefined ? undefined : verifyFeature(baseFeature, base),
    head: baseFeature === undefined ? undefined : headFeature(baseFeature.id, head),
  });
  return report(output, baseFeature?.id, options.branch, paths.value.length, findings);
}

/** Registers `continuum verify`. */
export function registerVerify(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("verify")
    .description(
      "Check a DEV or Tester pull request against the base branch's trusted config and the forge's facts; read-only",
    )
    .requiredOption("--base-dir <dir>", "a checkout of the base branch (git worktree add --detach)")
    .requiredOption(
      "--trusted-config <file>",
      "the base branch's config.yaml, <base-dir>/.continuum/config.yaml",
    )
    .requiredOption(
      "--changed-files <file>",
      "the changed paths: git diff --no-renames --name-status <base>...<head>; - for stdin",
    )
    .option("--branch <name>", "the pull request's head branch: dev/<feature> or tester/<feature>")
    .option("--pr-author <login>", "the pull request author's login on the forge")
    .option("--json", JSON_OPTION)
    .addHelpText("after", VERIFY_HELP_AFTER)
    .action(async (options: VerifyOptions) => {
      setExitCode(await runVerify(options, context));
    });
}
