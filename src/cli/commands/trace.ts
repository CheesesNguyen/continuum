import type { Command } from "commander";
import { buildTrace } from "../../diff/trace.ts";
import type { TraceEntry, TraceGap } from "../../diff/trace.ts";
import { loadRepo } from "../../io/repo.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { FeatureId } from "../../schemas/common.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, repoProblem, writeUsageError } from "../output.ts";
import { devStateOf } from "./dev/start.ts";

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
each Gate. Exits 0; 2 when a file is invalid; 3 on a usage error.`;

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
  const state = devStateOf(loaded);
  const version = loaded.versions.find((v) => v.value.version === state?.contractVersion)?.value;
  if (state === undefined || version === undefined) {
    return usage(
      "dev/no-state",
      `feature ${JSON.stringify(feature)} has no DEV state on a published Contract Version; run \`continuum dev start ${feature}\` first`,
    );
  }
  const result = buildTrace({
    contract: version.contract,
    testSpec: loaded.testSpec?.value,
    plan: loaded.devPlan?.value,
    gateResults: state.gateResults,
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
  context.writeOut(
    isJson
      ? jsonEnvelope(true, { feature, testSpec, entries, gaps }, [])
      : text(testSpec, entries, gaps),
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
