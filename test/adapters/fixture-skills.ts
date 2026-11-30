import { fileURLToPath } from "node:url";
import { collectSkillFiles } from "../../scripts/embed-skills.ts";

/** The two placeholder skills the install tests use until the real ones land in W2. */
export const FIXTURE_SKILLS_DIR = fileURLToPath(new URL("../fixtures/skills/", import.meta.url));

/** Skill path (`continuum-ba/SKILL.md`) → text, the shape of the embedded `SKILLS` module. */
export function fixtureSkills(): Readonly<Record<string, string>> {
  return Object.fromEntries(collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => [f.path, f.text]));
}
