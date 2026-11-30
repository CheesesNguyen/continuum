import { fileURLToPath } from "node:url";
import { collectSkillFiles } from "../../scripts/embed-skills.ts";

/** The real skills in `skills/`, the source the install tests use. */
export const FIXTURE_SKILLS_DIR = fileURLToPath(new URL("../../skills/", import.meta.url));

/** Skill path (`continuum-ba/SKILL.md`) → text, the shape of the embedded `SKILLS` module. */
export function fixtureSkills(): Readonly<Record<string, string>> {
  return Object.fromEntries(collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => [f.path, f.text]));
}
