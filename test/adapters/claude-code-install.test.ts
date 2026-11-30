import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  BLOCK_BEGIN,
  BLOCK_END,
  CLAUDE_IMPORT,
  planInstall,
} from "../../src/adapters/claude-code/install-plan.ts";
import { fixtureSkills } from "./fixture-skills.ts";

const VERSION = "9.9.9";
const sha = (text: string) => `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

function planFor(language: "vi" | "en") {
  return planInstall({ skills: fixtureSkills(), language, continuumVersion: VERSION });
}

describe("planInstall", () => {
  test("puts each skill under .claude/skills/<name>/ with a manifest, sorted by skill", () => {
    // Act
    const plan = planFor("en");

    // Assert
    expect(plan.skills.map((s) => s.dir)).toEqual([
      ".claude/skills/continuum-ba",
      ".claude/skills/continuum-elicit",
    ]);
    expect(plan.skills[0]?.files.map((f) => f.path)).toEqual([
      ".claude/skills/continuum-ba/SKILL.md",
      ".claude/skills/continuum-ba/references/steps.md",
    ]);
    expect(plan.skills[0]?.manifest.path).toBe(
      ".claude/skills/continuum-ba/.continuum-manifest.json",
    );
  });

  test("adds Claude Code-only frontmatter to SKILL.md and leaves the rest byte for byte", () => {
    // Arrange
    const source = fixtureSkills()["continuum-ba/SKILL.md"] ?? "";

    // Act
    const installed = planFor("en").skills[0]?.files[0]?.text ?? "";

    // Assert
    expect(installed).toMatch(/^---\nname: continuum-ba\n[\s\S]*\nargument-hint: .+\n---\n/);
    expect(installed.replace(/^argument-hint: .*\n/m, "")).toBe(source);
  });

  test("copies references/ files unchanged", () => {
    const source = fixtureSkills()["continuum-ba/references/steps.md"];

    expect(planFor("en").skills[0]?.files[1]?.text).toBe(source);
  });

  test("the manifest holds the version and the sha256 of every installed file, sorted", () => {
    // Act
    const skill = planFor("en").skills[0];
    const manifest = JSON.parse(skill?.manifest.text ?? "{}") as {
      continuumVersion: string;
      files: Record<string, string>;
    };

    // Assert
    expect(manifest.continuumVersion).toBe(VERSION);
    expect(Object.keys(manifest.files)).toEqual(["SKILL.md", "references/steps.md"]);
    expect(manifest.files["SKILL.md"]).toBe(sha(skill?.files[0]?.text ?? ""));
    expect(manifest.files["references/steps.md"]).toBe(sha(skill?.files[1]?.text ?? ""));
  });

  test("the AGENTS.md block is between the markers and names continuum-ba exactly", () => {
    const { agentsBlock } = planFor("en");

    expect(agentsBlock.startsWith(`${BLOCK_BEGIN}\n`)).toBe(true);
    expect(agentsBlock.endsWith(`\n${BLOCK_END}`)).toBe(true);
    expect(agentsBlock).toContain(
      "When the user wants to start, write or change a requirement, use the continuum-ba skill.",
    );
    expect(agentsBlock).toMatch(/how the system works today/);
    expect(agentsBlock).toContain("never run git yourself; follow the plans the CLI emits");
  });

  test("names the next skill on every hand-off line", () => {
    const { agentsBlock } = planFor("en");

    expect(agentsBlock).toContain("use the continuum-decompose skill");
    expect(agentsBlock).toContain("use the continuum-resolve-review skill");
  });

  test("repeats each line in Vietnamese when the language is vi, and only then", () => {
    const vi = planFor("vi").agentsBlock;
    const en = planFor("en").agentsBlock;

    expect(vi).toContain("dùng skill continuum-ba");
    expect(vi).toContain("use the continuum-ba skill");
    expect(en).not.toMatch(/[ăâđêôơư]/);
  });

  test("is identical across runs and exposes the CLAUDE.md import line", () => {
    expect(planFor("vi")).toEqual(planFor("vi"));
    expect(planFor("vi").claudeImport).toBe(CLAUDE_IMPORT);
    expect(CLAUDE_IMPORT).toBe("@AGENTS.md");
  });

  test("plans only the block when there are no skills", () => {
    const plan = planInstall({ skills: {}, language: "en", continuumVersion: VERSION });

    expect(plan.skills).toEqual([]);
    expect(plan.agentsBlock).toContain(BLOCK_BEGIN);
  });

  test("fails when a SKILL.md has no frontmatter", () => {
    expect(() =>
      planInstall({ skills: { "s/SKILL.md": "# no" }, language: "en", continuumVersion: VERSION }),
    ).toThrow(/s\/SKILL\.md/);
  });

  test.each([
    ["a .. segment", "continuum-ba/../../../evil.md"],
    ["a leading ..", "../../x/SKILL.md"],
    ["an absolute path", "/etc/continuum-ba/SKILL.md"],
    ["no file segment", "README.md"],
    ["a trailing slash", "continuum-ba/"],
    ["an empty segment", "continuum-ba//SKILL.md"],
    ["a . segment", "continuum-ba/./SKILL.md"],
    ["a backslash", "continuum-ba\\..\\SKILL.md"],
    ["the manifest name", "continuum-ba/.continuum-manifest.json"],
    ["a skill name with upper case", "Continuum-BA/SKILL.md"],
    ["a dot-prefixed skill name", ".claude/SKILL.md"],
    ["the empty key", ""],
  ])("rejects a skill key with %s as an embedded-map defect", (_label, key) => {
    // Arrange
    const skills = { ...fixtureSkills(), [key]: "---\nname: x\n---\n" };

    // Act
    const plan = () => planInstall({ skills, language: "en", continuumVersion: VERSION });

    // Assert
    expect(plan).toThrow(/invalid embedded skill path/);
  });

  test("accepts nested references paths made of safe segments", () => {
    const skills = {
      "continuum-ba/SKILL.md": "---\nname: a\n---\n",
      "continuum-ba/references/a/b-1.md": "x",
    };

    const plan = planInstall({ skills, language: "en", continuumVersion: VERSION });

    expect(plan.skills[0]?.files.map((f) => f.path)).toEqual([
      ".claude/skills/continuum-ba/SKILL.md",
      ".claude/skills/continuum-ba/references/a/b-1.md",
    ]);
  });
});
