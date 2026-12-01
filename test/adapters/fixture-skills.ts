import { fileURLToPath } from "node:url";
import { collectHostFiles, collectSkillFiles } from "../../scripts/embed-skills.ts";

/** The real skills in `skills/`, the source the install tests use. */
export const FIXTURE_SKILLS_DIR = fileURLToPath(new URL("../../skills/", import.meta.url));

/** Skill path (`continuum-ba/SKILL.md`) → text, the shape of the embedded `SKILLS` module. */
export function fixtureSkills(): Readonly<Record<string, string>> {
  return Object.fromEntries(collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => [f.path, f.text]));
}

/** The real `hosts/<host>/` files, keyed like skills: `continuum-ba/references/host.md`. */
export function fixtureHostFiles(host: string): Readonly<Record<string, string>> {
  const hostsDir = fileURLToPath(new URL("../../hosts/", import.meta.url));
  const files = collectHostFiles(hostsDir)[host] ?? [];
  return Object.fromEntries(files.map((f) => [f.path, f.text]));
}
