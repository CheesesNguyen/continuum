import pkg from "../../../package.json" with { type: "json" };
import type { InstallRole } from "../../adapters/claude-code/install-plan.ts";
import { planInstall as planClaudeCode } from "../../adapters/claude-code/install-plan.ts";
import { planInstall as planKiro } from "../../adapters/kiro/install-plan.ts";
import { HOST_FILES, SKILLS } from "../../embedded/skills.generated.ts";
import type { InstallOutcome, InstallWrites } from "../../io/install-write.ts";
import { applyInstall } from "../../io/install-write.ts";
import { configPath } from "../../io/layout.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { readYamlFile } from "../../io/yaml.ts";
import { Config } from "../../schemas/config.ts";
import type { CliContext } from "../context.ts";
import { EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  repoProblem,
  writeUsageError,
} from "../output.ts";

// `continuum install kiro [--json]` (P3-05) does the same into `.kiro/skills/`, with the files
// from `hosts/kiro/`; it adds no frontmatter and never touches CLAUDE.md, `.kiro/steering/`,
// `.kiro/hooks/` or any permission file.
//
// `continuum install claude-code [--json]` (HOST-05 thin, D18): copies the embedded skills, with
// the files from `hosts/claude-code/` laid over them (P3-02), into `.claude/skills/`, writes a Continuum block into AGENTS.md and adds `@AGENTS.md` to an
// existing CLAUDE.md. Only writes files; runs no process; never touches settings.json (D29);
// never replaces a file the user changed (`install/user-content`, exit 3, nothing written).
// With `--role dev` (P5-17) it also writes `.claude/agents/continuum-gate-reviewer.md` and adds
// one PreToolUse entry to `.claude/settings.local.json`, keeping everything else in that file.
// With `--role tester` (P6-15) it adds only the pre-read PreToolUse entry to that file.

export interface InstallOptions {
  readonly json?: boolean;
  /** `dev` (claude-code only): also the Gate reviewer subagent and the pre-edit hook (P5-17);
   * `tester`: also the pre-read hook (P6-15). */
  readonly role?: InstallRole;
}

type Skills = Readonly<Record<string, string>>;

const CLAUDE_CODE = "claude-code";
const KIRO = "kiro";

function report(context: CliContext, isJson: boolean, outcome: InstallOutcome & { kind: "done" }) {
  if (isJson) {
    const data = { written: outcome.written, unchanged: outcome.unchanged };
    context.writeOut(jsonEnvelope(true, data, []));
    return;
  }
  if (outcome.written.length === 0) context.writeOut("nothing to install: already up to date\n");
  for (const file of outcome.written) context.writeOut(`wrote ${escapeControls(file)}\n`);
}

function refuse(context: CliContext, isJson: boolean, outcome: InstallOutcome): number {
  if (outcome.kind === "user-content") {
    const files = outcome.files.map((file) => JSON.stringify(file)).join(", ");
    const message = `would replace ${files} (${outcome.reason}); nothing was written`;
    writeUsageError(context, isJson, "install/user-content", message);
  } else if (outcome.kind === "unsafe") {
    const message = `${escapeControls(outcome.message)}; install never writes there`;
    writeUsageError(context, isJson, "usage/unsafe-path", message);
  }
  return EXIT_USAGE;
}

/** A missing entry is a build defect (stale embedded module): fail, never install without it. */
function embeddedHostFiles(host: string): Skills {
  const files = HOST_FILES[host];
  if (files === undefined) throw new Error(`no embedded host files for ${host}`);
  return files;
}

type Planner = (input: {
  skills: Skills;
  hostFiles: Skills;
  language: "vi" | "en";
  continuumVersion: string;
  role?: InstallRole;
}) => InstallWrites;

export async function runInstall(
  options: InstallOptions,
  context: CliContext,
  skills: Skills = SKILLS,
  hostFiles: Skills = embeddedHostFiles(CLAUDE_CODE),
): Promise<number> {
  return await installFor(planClaudeCode, options, context, skills, hostFiles);
}

export async function runInstallKiro(
  options: InstallOptions,
  context: CliContext,
  skills: Skills = SKILLS,
  hostFiles: Skills = embeddedHostFiles(KIRO),
): Promise<number> {
  return await installFor(planKiro, options, context, skills, hostFiles);
}

async function installFor(
  planInstall: Planner,
  options: InstallOptions,
  context: CliContext,
  skills: Skills,
  hostFiles: Skills,
): Promise<number> {
  const isJson = options.json === true;
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  const config = await readYamlFile(configPath(search.root), Config);
  if (!config.ok) {
    const findings = config.errors.map(loadErrorToFinding);
    context.writeOut(
      isJson
        ? jsonEnvelope(false, null, findings)
        : `${[...findings.map(formatFindingLine), "nothing installed: fix the problems above first"].join("\n")}\n`,
    );
    return EXIT_INVALID_FILES;
  }
  const plan = planInstall({
    skills,
    hostFiles,
    language: config.value.language,
    continuumVersion: pkg.version,
    ...(options.role === undefined ? {} : { role: options.role }),
  });
  const outcome = await applyInstall(search.root, plan);
  if (outcome.kind !== "done") return refuse(context, isJson, outcome);
  report(context, isJson, outcome);
  return EXIT_OK;
}
