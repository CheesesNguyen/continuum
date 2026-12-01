import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { checkSpec, hostNames, loadSkills } from "../helpers/skills.ts";

const BAD = join(import.meta.dirname, "../fixtures/skills-bad");
const REAL = join(import.meta.dirname, "../../skills");
const HOSTS = join(import.meta.dirname, "../../hosts");

const EXPECTED_BAD: Readonly<Record<string, string>> = {
  "bad-frontmatter": "spec/key:model",
  "bad-name": "spec/name-differs-from-directory",
  "bad-desc": "spec/description-start",
  "too-long": "spec/body-too-long",
  "bad-ref": "spec/ref-missing:references/missing.md",
};

function rulesFor(root: string, name: string): readonly string[] {
  const skill = loadSkills(root).find((s) => s.dirName === name);
  return skill === undefined ? [] : checkSpec(skill).map((p) => p.rule);
}

describe("spec rules", () => {
  test.each(Object.entries(EXPECTED_BAD))("seeded bad skill %s fails %s", (name, rule) => {
    expect(rulesFor(BAD, name)).toContain(rule);
  });

  test("a reference deeper than one level fails", () => {
    const skill = {
      dir: BAD,
      dirName: "continuum-ba",
      hasSkillFile: true,
      frontmatter: { name: "continuum-ba", description: "Use when testing." },
      body: "See references/a/b.md",
      files: [],
    };
    expect(checkSpec(skill).map((p) => p.rule)).toContain("spec/ref-too-deep:references/a/b.md");
  });

  test("a directory without SKILL.md fails", () => {
    const skill = {
      dir: BAD,
      dirName: "x",
      hasSkillFile: false,
      frontmatter: {},
      body: "",
      files: [],
    };
    expect(checkSpec(skill)).toEqual([{ skill: "x", rule: "spec/missing-skill-file" }]);
  });

  test("loadSkills refuses a root with no skills", () => {
    expect(() => loadSkills(join(BAD, "does-not-exist"))).toThrow(/no skills/);
  });

  // A skill is installed with its host's files laid over it (P3-02), so it is checked per host.
  test.each(hostNames(HOSTS))(
    "every real skill under skills/ is valid as installed for %s",
    (host) => {
      const problems = loadSkills(REAL).flatMap((skill) =>
        checkSpec(skill, join(HOSTS, host, skill.dirName)),
      );

      expect(problems).toEqual([]);
    },
  );
});
