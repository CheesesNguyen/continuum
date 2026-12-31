import type { Command } from "commander";
import { buildTrace } from "../../diff/trace.ts";
import type { TraceEntry, TraceGap } from "../../diff/trace.ts";
import { loadRepo } from "../../io/repo.ts";
import type { LoadedFeature } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { FeatureId } from "../../schemas/common.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, repoProblem, writeUsageError } from "../output.ts";
import { devStateOf, latestVersionOf } from "./dev/start.ts";

// `continuum trace <feature> [id]` (P5-12 fills the body).

export interface TraceOptions {
  readonly json?: boolean;
}

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const TRACE_HELP_AFTER = `
Reads the DEV's Contract Version, test-spec.yaml when present, dev/plan.yaml and
the Phase Gate results in state/dev.yaml. Per acceptance criterion: its
Requirement, the test cases that list it, the phase that completes it and that
phase's files, with gaps listed. The files are what the DEV's agent reported at
each Gate. With no DEV state, traces the Test Spec's version, or the latest when
there is no Test Spec; phase and files are then empty. Exits 0; 2 when a file is
invalid; 3 on a usage error.`;

const NOT_TRACED = "nothing traced: fix the problems above first";
const TRACE_ID = /^(REQ-\d{3}|REQ-\d{3}\.AC-\d{2})$/;

function line(entry: TraceEntry): string {
  const tests = entry.testCases.length === 0 ? "none" : entry.testCases.join(", ");
  const phase = entry.phase ?? "none";
  const files = entry.files.length === 0 ? "none" : entry.files.join(", ");
  return `${entry.requirement} ${entry.ac}\n  test cases: ${tests}\n  phase: ${phase}\n  files: ${files}\n`;
}

function text(testSpec: string, entries: readonly TraceEntry[], gaps: readonly TraceGap[]): string {
  const head = testSpec === "none yet" ? "Test Spec: none yet\n" : "";
  const gapLines = gaps.map((g) => `gap: ${g.ac}: ${g.gap}\n`).join("");
  return `${head}${entries.map(line).join("")}${gapLines}`;
}

/** The version to trace: the DEV's; with no DEV state, the Test Spec's, else the latest. */
function tracedVersion(feature: LoadedFeature) {
  const state = devStateOf(feature);
  const wanted =
    state === undefined
      ? (feature.testSpec?.value.contractVersion ?? latestVersionOf(feature))
      : state.contractVersion;
  const version = feature.versions.find((v) => v.value.version === wanted)?.value;
  return { state, wanted, version };
}

export async function runTrace(
  feature: string,
  id: string | undefined,
  options: TraceOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const usage = (rule: string, message: string): number => {
    writeUsageError(context, isJson, rule, message);
    return EXIT_USAGE;
  };
  const badFeature = FeatureId.safeParse(feature);
  if (!badFeature.success) {
    return usage("usage/invalid-arguments", `invalid feature ID ${JSON.stringify(feature)}`);
  }
  if (id !== undefined && !TRACE_ID.test(id)) {
    return usage("usage/invalid-arguments", `${JSON.stringify(id)} is not a REQ or AC ID`);
  }
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    return usage(problem.rule, problem.message);
  }
  const { readText } = context;
  const repo = await loadRepo(
    search.root,
    readText === undefined ? { feature } : { feature, readText },
  );
  const refused = refuseInvalid(repo, isJson, context, NOT_TRACED);
  if (refused !== undefined) return refused;
  const loaded = repo.features[0];
  if (loaded === undefined)
    return usage("usage/unknown-feature", `no feature ${JSON.stringify(feature)}`);
  const { state, wanted, version } = tracedVersion(loaded);
  if (version === undefined) {
    const name = JSON.stringify(feature);
    if (state !== undefined) {
      return usage(
        "dev/no-state",
        `feature ${name} has no DEV state on a published Contract Version; run \`continuum dev start ${feature}\` first`,
      );
    }
    if (wanted === undefined) {
      return usage("usage/no-version", `feature ${name} has no published Contract Version`);
    }
    return usage(
      "usage/unknown-version",
      `the Test Spec of ${name} is on ${wanted}, which is not published`,
    );
  }
  // After `dev resume` moves the DEV, the old version's plan and Gate results are only history.
  const plan = loaded.devPlan?.value;
  const isPlanCurrent = state !== undefined && plan?.contractVersion === version.version;
  const result = buildTrace({
    contract: version.contract,
    testSpec: loaded.testSpec?.value,
    plan: isPlanCurrent ? plan : undefined,
    gateResults: state?.gateResults.filter((r) => r.contractVersion === version.version),
    query: id,
  });
  if (!result.ok) {
    const error = { rule: result.code, message: result.message };
    context.writeOut(
      isJson ? jsonEnvelope(false, null, [error]) : `${escapeControls(result.message)}\n`,
    );
    return EXIT_GATE_FAILED;
  }
  const { testSpec, entries, gaps } = result;
  const noState =
    state === undefined ? { devState: "none yet", contractVersion: version.version } : {};
  const head =
    state === undefined ? `DEV state: none yet; tracing Contract Version ${version.version}\n` : "";
  context.writeOut(
    isJson
      ? jsonEnvelope(true, { feature, testSpec, entries, gaps, ...noState }, [])
      : `${head}${text(testSpec, entries, gaps)}`,
  );
  return EXIT_OK;
}

/** Registers `continuum trace`. */
export function registerTrace(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  program
    .command("trace")
    .description(
      "Trace requirements to acceptance criteria, test cases, phases and files; read-only",
    )
    .argument("<feature>", "the feature to trace")
    .argument("[id]", "only this REQ or AC ID (default: every one)")
    .option("--json", JSON_OPTION)
    .addHelpText("after", TRACE_HELP_AFTER)
    .action(async (feature: string, id: string | undefined, options: TraceOptions) => {
      setExitCode(await runTrace(feature, id, options, context));
    });
}
