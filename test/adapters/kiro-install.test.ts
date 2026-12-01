import { describe, expect, test } from "vitest";
import { planInstall as planClaude } from "../../src/adapters/claude-code/install-plan.ts";
import { planInstall, SKILLS_ROOT } from "../../src/adapters/kiro/install-plan.ts";
import { fixtureHostFiles, fixtureSkills } from "./fixture-skills.ts";

const VERSION = "9.9.9";
const MAX_NAME = 64;
const MAX_DESCRIPTION = 1024;
const MAX_BODY = 30_000;
const KIRO_KEYS = ["name", "description", "license", "compatibility", "metadata"];

const plan = (language: "vi" | "en" = "en") =>
  planInstall({
    skills: fixtureSkills(),
    hostFiles: fixtureHostFiles("kiro"),
    language,
    continuumVersion: VERSION,
  });

describe("kiro planInstall", () => {
  test("puts each skill under .kiro/skills/<name>/ and has no pointer edit", () => {
    // Act
    const result = plan();

    // Assert
    expect(SKILLS_ROOT).toBe(".kiro/skills");
    expect(result.skills.map((s) => s.dir)).toEqual([
      ".kiro/skills/continuum-ba",
      ".kiro/skills/continuum-decompose",
      ".kiro/skills/continuum-dev",
      ".kiro/skills/continuum-elicit",
      ".kiro/skills/continuum-implement",
      ".kiro/skills/continuum-plan",
      ".kiro/skills/continuum-resolve-review",
      ".kiro/skills/continuum-test-automate",
      ".kiro/skills/continuum-test-design",
      ".kiro/skills/continuum-tester",
    ]);
    expect("pointer" in result).toBe(false);
  });

  test("SKILL.md is byte for byte the source, and the Kiro host.md is laid over the skill", () => {
    // Arrange
    const source = fixtureSkills()["continuum-ba/SKILL.md"];
    const ba = plan().skills[0];

    // Assert
    expect(ba?.files.find((f) => f.path.endsWith("/SKILL.md"))?.text).toBe(source);
    const host = ba?.files.find((f) => f.path.endsWith("/references/host.md"));
    expect(host?.text).toBe(fixtureHostFiles("kiro")["continuum-ba/references/host.md"]);
    expect(host?.text).toContain("# Host: Kiro");
    const manifest = JSON.parse(ba?.manifest.text ?? "{}") as { files: Record<string, string> };
    expect(Object.keys(manifest.files)).toContain("references/host.md");
  });

  test("every installed SKILL.md meets Kiro's documented limits", () => {
    for (const skill of plan().skills) {
      // Arrange
      const text = skill.files.find((f) => f.path.endsWith("/SKILL.md"))?.text ?? "";
      const end = text.indexOf("\n---\n");
      const front = text.slice(4, end);
      const keys = [...front.matchAll(/^([A-Za-z-]+):/gm)].map((m) => m[1] ?? "");
      const name = /^name: (.+)$/m.exec(front)?.[1] ?? "";
      const description = /^description: ?([\s\S]*?)(?=\n[A-Za-z-]+:|$)/m.exec(front)?.[1] ?? "";

      // Assert
      expect(keys.every((key) => KIRO_KEYS.includes(key))).toBe(true);
      expect(name).toBe(skill.name);
      expect(name.length).toBeLessThanOrEqual(MAX_NAME);
      expect(description.length).toBeGreaterThan(0);
      expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
      expect(text.slice(end).length).toBeLessThan(MAX_BODY);
    }
  });

  test("skill files equal Claude Code's except argument-hint and host.md", () => {
    // Arrange
    const claude = planClaude({
      skills: fixtureSkills(),
      hostFiles: fixtureHostFiles("claude-code"),
      language: "en",
      continuumVersion: VERSION,
    });
    const strip = (path: string, text: string) =>
      path.endsWith("/SKILL.md") ? text.replace(/^argument-hint: .*\n/m, "") : text;
    const relative = (dir: string, path: string) => path.slice(dir.length + 1);

    // Assert
    plan().skills.forEach((skill, index) => {
      const other = claude.skills[index];
      const kiroFiles = skill.files.filter((f) => !f.path.endsWith("/host.md"));
      const claudeFiles = (other?.files ?? []).filter((f) => !f.path.endsWith("/host.md"));
      expect(kiroFiles.map((f) => relative(skill.dir, f.path))).toEqual(
        claudeFiles.map((f) => relative(other?.dir ?? "", f.path)),
      );
      expect(kiroFiles.map((f) => strip(f.path, f.text))).toEqual(
        claudeFiles.map((f) => strip(f.path, f.text)),
      );
    });
  });

  test("the AGENTS.md block equals Claude Code's, in both languages", () => {
    for (const language of ["en", "vi"] as const) {
      const claude = planClaude({
        skills: fixtureSkills(),
        hostFiles: fixtureHostFiles("claude-code"),
        language,
        continuumVersion: VERSION,
      });
      expect(plan(language).agentsBlock).toBe(claude.agentsBlock);
    }
  });

  test("is deterministic", () => {
    expect(plan()).toEqual(plan());
  });
});
