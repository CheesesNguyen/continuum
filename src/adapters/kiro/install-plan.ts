import type { InstallLanguage, PlannedSkill } from "../shared/skill-install.ts";
import { agentsBlock, planSkills } from "../shared/skill-install.ts";

// What `continuum install kiro` writes, as pure data (P3-05). Wiring only: the Kiro skills root
// and nothing else. SKILL.md stays byte for byte (Kiro's skill frontmatter keys are the Agent
// Skills ones), there is no pointer file (Kiro reads AGENTS.md by itself), and the AGENTS.md
// block is the one every host writes. It reads and writes no file; src/io/install-write.ts does.
// Source: https://kiro.dev/docs/skills/ and https://kiro.dev/docs/steering/ (fetched 2026-12-01).

export const SKILLS_ROOT = ".kiro/skills";

export interface InstallPlan {
  readonly skills: readonly PlannedSkill[];
  /** The whole block, markers included, without a trailing newline. */
  readonly agentsBlock: string;
}

export interface InstallInput {
  /** Skill path (`continuum-ba/SKILL.md`) → text, as in the embedded module. */
  readonly skills: Readonly<Record<string, string>>;
  /** This host's files from `hosts/kiro/`, keyed like skills. */
  readonly hostFiles?: Readonly<Record<string, string>>;
  readonly language: InstallLanguage;
  readonly continuumVersion: string;
}

/** The files `install kiro` writes, from the embedded skills. Pure and deterministic. */
export function planInstall(input: InstallInput): InstallPlan {
  const layout = { root: SKILLS_ROOT, hostFiles: input.hostFiles ?? {} };
  return {
    skills: planSkills(input.skills, layout, input.continuumVersion),
    agentsBlock: agentsBlock(input.language),
  };
}
