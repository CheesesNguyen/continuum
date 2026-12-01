import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import {
  BLOCK_BEGIN,
  BLOCK_END,
  CLAUDE_IMPORT,
  planInstall,
} from "../../src/adapters/claude-code/install-plan.ts";
import type { InstallInput, InstallPlan } from "../../src/adapters/claude-code/install-plan.ts";
import { fixtureHostFiles, fixtureSkills } from "./fixture-skills.ts";

const VERSION = "9.9.9";
const sha = (text: string) => `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

const input = (language: "vi" | "en") => ({
  skills: fixtureSkills(),
  language,
  continuumVersion: VERSION,
});

function planFor(language: "vi" | "en") {
  return planInstall(input(language));
}

const BA_FILES = [
  "SKILL.md",
  "references/answering-from-code.md",
  "references/escalations.md",
  "references/git-plans.md",
  "references/language.md",
  "references/review-plans.md",
  "references/slot-brief.md",
  "references/steps.md",
];

describe("planInstall", () => {
  test("puts each skill under .claude/skills/<name>/ with a manifest, sorted by skill", () => {
    // Act
    const plan = planFor("en");

    // Assert
    expect(plan.skills.map((s) => s.dir)).toEqual([
      ".claude/skills/continuum-ba",
      ".claude/skills/continuum-decompose",
      ".claude/skills/continuum-dev",
      ".claude/skills/continuum-elicit",
      ".claude/skills/continuum-implement",
      ".claude/skills/continuum-plan",
      ".claude/skills/continuum-resolve-review",
      ".claude/skills/continuum-test-automate",
      ".claude/skills/continuum-test-design",
      ".claude/skills/continuum-tester",
    ]);
    expect(plan.skills[0]?.files.map((f) => f.path)).toEqual([
      ".claude/skills/continuum-ba/SKILL.md",
      ".claude/skills/continuum-ba/references/answering-from-code.md",
      ".claude/skills/continuum-ba/references/escalations.md",
      ".claude/skills/continuum-ba/references/git-plans.md",
      ".claude/skills/continuum-ba/references/language.md",
      ".claude/skills/continuum-ba/references/review-plans.md",
      ".claude/skills/continuum-ba/references/slot-brief.md",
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

    const file = planFor("en").skills[0]?.files.find((f) =>
      f.path.endsWith("/references/steps.md"),
    );
    expect(file?.text).toBe(source);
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
    expect(Object.keys(manifest.files)).toEqual(BA_FILES);
    expect(manifest.files["SKILL.md"]).toBe(sha(skill?.files[0]?.text ?? ""));
    const steps = skill?.files.find((f) => f.path.endsWith("/references/steps.md"));
    expect(manifest.files["references/steps.md"]).toBe(sha(steps?.text ?? ""));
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

  test("keeps exactly three routing lines and does not route to a Base Skill (M3)", () => {
    // Act
    const lines = planFor("en")
      .agentsBlock.split("\n")
      .filter((line) => line.startsWith("- "));

    // Assert
    expect(lines).toEqual([
      "- When the user wants to start, write or change a requirement, use the continuum-ba skill.",
      "- When the user asks how the system works today, use the continuum-ba skill to answer from the code.",
      "- Rule: never run git yourself; follow the plans the CLI emits.",
    ]);
    for (const base of ["continuum-elicit", "continuum-decompose", "continuum-resolve-review"]) {
      expect(planFor("vi").agentsBlock).not.toContain(base);
    }
  });

  test("with language vi each of the three lines is followed by its Vietnamese twin", () => {
    const lines = planFor("vi")
      .agentsBlock.split("\n")
      .filter((line) => line.startsWith("- "));

    expect(lines).toHaveLength(6);
    expect(lines[1]).toBe(
      "- Khi người dùng muốn bắt đầu, viết hoặc thay đổi một yêu cầu, dùng skill continuum-ba.",
    );
    expect(lines[5]).toBe(
      "- Quy tắc: không bao giờ tự chạy git; làm theo các kế hoạch mà CLI đưa ra.",
    );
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

  test("golden: the plan is byte-identical to the one saved before the P3-01 split", async () => {
    // Arrange: written by the pre-split planInstall; the refactor proof (P3-01, S1).
    const golden = JSON.parse(
      await readFile(new URL("golden/claude-code/install-plan.json", import.meta.url), "utf8"),
    ) as { skills: InstallInput["skills"]; plan: InstallPlan };

    // Act
    const plan = planInstall({ skills: golden.skills, language: "vi", continuumVersion: "1.2.3" });

    // Assert
    const { skills, agentsBlock, claudeImport } = plan;
    expect({ skills, agentsBlock, claudeImport }).toEqual(golden.plan);
  });

  test("asks install-write to add the @AGENTS.md line to an existing CLAUDE.md only", () => {
    expect(planFor("en").pointer).toEqual({ path: "CLAUDE.md", line: "@AGENTS.md" });
  });

  test("installs the Claude Code host file into continuum-ba, covered by the manifest", () => {
    // Arrange
    const hostFiles = fixtureHostFiles("claude-code");

    // Act
    const plan = planInstall({ ...input("en"), hostFiles });

    // Assert
    const ba = plan.skills[0];
    const host = ba?.files.find((f) => f.path === ".claude/skills/continuum-ba/references/host.md");
    expect(host?.text).toBe(hostFiles["continuum-ba/references/host.md"]);
    expect(host?.text).toContain("`! gh auth login`");
    const manifest = JSON.parse(ba?.manifest.text ?? "{}") as { files: Record<string, string> };
    expect(Object.keys(manifest.files)).toContain("references/host.md");
  });

  test("without host files the plan is the shared skills alone", () => {
    expect(planInstall({ ...input("en"), hostFiles: {} })).toEqual(planFor("en"));
  });
});
