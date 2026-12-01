import type { InstallLanguage, PlannedSkill } from "../shared/skill-install.ts";
import { agentsBlock, planSkills } from "../shared/skill-install.ts";
import type { PlannedFile } from "../shared/skill-install.ts";
import {
  REVIEWER_AGENT,
  REVIEWER_AGENT_PATH,
  SETTINGS_LOCAL_PATH,
  withPreEditHook,
  withPreReadHook,
} from "./settings-plan.ts";

// What `continuum install claude-code` writes, as pure data (P2-12, D18). Wiring only: the
// Claude Code skills root, the Claude Code-only frontmatter line and the CLAUDE.md import; the
// rest is shared with every host (src/adapters/shared/). It reads and writes no file;
// src/io/install-write.ts does that.

export { BLOCK_BEGIN, BLOCK_END } from "../shared/skill-install.ts";
export type { InstallLanguage, PlannedFile, PlannedSkill } from "../shared/skill-install.ts";

export const CLAUDE_IMPORT = "@AGENTS.md";
export const SKILLS_ROOT = ".claude/skills";

const CLAUDE_FILE = "CLAUDE.md";
const FRONTMATTER_FENCE = "---\n";
const FRONTMATTER_END = "\n---\n";
/** Claude Code-only frontmatter key; it is never in skills/ (D22). */
const ARGUMENT_HINT = 'argument-hint: "[feature id or request]"';

/** A line install-write adds to an existing file, which it never creates. */
export interface PointerEdit {
  readonly path: string;
  readonly line: string;
}

/** An edit of a settings file (`""` when absent); undefined refuses it. */
export interface SettingsEdit {
  readonly path: string;
  readonly edit: (text: string) => string | undefined;
}

export interface InstallPlan {
  readonly skills: readonly PlannedSkill[];
  /** The whole block, markers included, without a trailing newline. */
  readonly agentsBlock: string;
  readonly claudeImport: string;
  readonly pointer: PointerEdit;
  /** `--role dev` only: the Gate reviewer subagent (P5-17). */
  readonly files?: readonly PlannedFile[];
  /** `--role dev` or `tester`: our PreToolUse hook in `.claude/settings.local.json`. */
  readonly settings?: SettingsEdit;
}

export type InstallRole = "dev" | "tester";

export interface InstallInput {
  /** Skill path (`continuum-ba/SKILL.md`) → text, as in the embedded module. */
  readonly skills: Readonly<Record<string, string>>;
  /** This host's files from `hosts/claude-code/`, keyed like skills (P3-02). */
  readonly hostFiles?: Readonly<Record<string, string>>;
  readonly language: InstallLanguage;
  readonly continuumVersion: string;
  /** `dev` adds the reviewer subagent and the pre-edit hook; `tester` only the pre-read hook
   * (P6-15); absent adds none of them. */
  readonly role?: InstallRole;
}

/** Adds the Claude Code-only key as the last frontmatter line; the rest stays byte for byte. */
function withClaudeFrontmatter(path: string, text: string): string {
  const end = text.startsWith(FRONTMATTER_FENCE) ? text.indexOf(FRONTMATTER_END) : -1;
  if (end === -1) throw new Error(`${path} has no frontmatter`);
  return `${text.slice(0, end)}\n${ARGUMENT_HINT}${text.slice(end)}`;
}

/** The files `install claude-code` writes, from the embedded skills. Pure and deterministic. */
export function planInstall(input: InstallInput): InstallPlan {
  const layout = {
    root: SKILLS_ROOT,
    adaptSkillFile: withClaudeFrontmatter,
    hostFiles: input.hostFiles ?? {},
  };
  const plan = {
    skills: planSkills(input.skills, layout, input.continuumVersion),
    agentsBlock: agentsBlock(input.language),
    claudeImport: CLAUDE_IMPORT,
    pointer: { path: CLAUDE_FILE, line: CLAUDE_IMPORT },
  };
  if (input.role === "tester") {
    return { ...plan, settings: { path: SETTINGS_LOCAL_PATH, edit: withPreReadHook } };
  }
  if (input.role !== "dev") return plan;
  return {
    ...plan,
    files: [{ path: REVIEWER_AGENT_PATH, text: REVIEWER_AGENT }],
    settings: { path: SETTINGS_LOCAL_PATH, edit: withPreEditHook },
  };
}
