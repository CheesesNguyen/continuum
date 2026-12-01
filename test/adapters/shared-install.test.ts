import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  agentsBlock,
  BLOCK_BEGIN,
  BLOCK_END,
  hashContent,
  MANIFEST_FILE,
  planSkills,
} from "../../src/adapters/shared/skill-install.ts";
import { fixtureSkills } from "./fixture-skills.ts";

const VERSION = "9.9.9";
const ROOT = ".host/skills";
const sha = (text: string) => `sha256:${createHash("sha256").update(text, "utf8").digest("hex")}`;

describe("planSkills (shared by every host)", () => {
  test("puts each skill under the host's root with a manifest, sorted by skill", () => {
    // Act
    const skills = planSkills(fixtureSkills(), { root: ROOT }, VERSION);

    // Assert
    expect(skills.map((s) => s.dir)).toEqual([
      `${ROOT}/continuum-ba`,
      `${ROOT}/continuum-decompose`,
      `${ROOT}/continuum-dev`,
      `${ROOT}/continuum-elicit`,
      `${ROOT}/continuum-implement`,
      `${ROOT}/continuum-plan`,
      `${ROOT}/continuum-resolve-review`,
      `${ROOT}/continuum-test-automate`,
      `${ROOT}/continuum-test-design`,
      `${ROOT}/continuum-tester`,
    ]);
    expect(skills[0]?.manifest.path).toBe(`${ROOT}/continuum-ba/${MANIFEST_FILE}`);
  });

  test("copies every file byte for byte when the host adapts nothing", () => {
    // Arrange
    const source = fixtureSkills();

    // Act
    const skills = planSkills(source, { root: ROOT }, VERSION);

    // Assert
    const files = skills.flatMap((skill) => skill.files);
    expect(files).toHaveLength(Object.keys(source).length);
    for (const file of files) expect(file.text).toBe(source[file.path.slice(ROOT.length + 1)]);
  });

  test("lets the host adapt SKILL.md only, and hashes the adapted text", () => {
    // Arrange
    const adaptSkillFile = (_path: string, text: string) => `${text}adapted\n`;

    // Act
    const [skill] = planSkills(fixtureSkills(), { root: ROOT, adaptSkillFile }, VERSION);
    const manifest = JSON.parse(skill?.manifest.text ?? "{}") as {
      continuumVersion: string;
      files: Record<string, string>;
    };

    // Assert
    const skillFile = skill?.files.find((f) => f.path.endsWith("/SKILL.md"));
    const steps = skill?.files.find((f) => f.path.endsWith("/references/steps.md"));
    expect(skillFile?.text.endsWith("adapted\n")).toBe(true);
    expect(steps?.text.endsWith("adapted\n")).toBe(false);
    expect(manifest.continuumVersion).toBe(VERSION);
    expect(manifest.files["SKILL.md"]).toBe(sha(skillFile?.text ?? ""));
  });

  test("passes the embedded skill path to the host's adapter, for its error messages", () => {
    // Arrange
    const seen: string[] = [];
    const adaptSkillFile = (path: string, text: string) => {
      seen.push(path);
      return text;
    };

    // Act
    planSkills(
      { "a/SKILL.md": "x", "a/references/r.md": "y" },
      { root: ROOT, adaptSkillFile },
      "1",
    );

    // Assert
    expect(seen).toEqual(["a/SKILL.md"]);
  });

  test("rejects an unsafe embedded skill path before planning anything", () => {
    const plan = () => planSkills({ "a/../../x.md": "x" }, { root: ROOT }, VERSION);

    expect(plan).toThrow(/invalid embedded skill path/);
  });

  test("lays the host's files over the skill before hashing (P3-02)", () => {
    // Arrange
    const hostFiles = { "continuum-ba/references/host.md": "# Host\n" };

    // Act
    const [skill] = planSkills(fixtureSkills(), { root: ROOT, hostFiles }, VERSION);
    const manifest = JSON.parse(skill?.manifest.text ?? "{}") as { files: Record<string, string> };

    // Assert
    const paths = skill?.files.map((f) => f.path.slice(`${ROOT}/continuum-ba/`.length));
    expect(paths).toEqual([...(paths ?? [])].sort());
    expect(paths).toContain("references/host.md");
    expect(skill?.files.find((f) => f.path.endsWith("/host.md"))?.text).toBe("# Host\n");
    expect(manifest.files["references/host.md"]).toBe(sha("# Host\n"));
  });

  test("refuses a host file that would replace a shared skill file", () => {
    const hostFiles = { "continuum-ba/references/steps.md": "x" };

    const plan = () => planSkills(fixtureSkills(), { root: ROOT, hostFiles }, VERSION);

    expect(plan).toThrow(/host file "continuum-ba\/references\/steps\.md" would replace/);
  });

  test("refuses a host file for a skill that is not embedded", () => {
    const hostFiles = { "no-such-skill/references/host.md": "x" };

    const plan = () => planSkills(fixtureSkills(), { root: ROOT, hostFiles }, VERSION);

    expect(plan).toThrow(/host file "no-such-skill\/references\/host\.md" has no skill/);
  });

  test("checks host file paths like skill paths", () => {
    const hostFiles = { "continuum-ba/../x.md": "x" };

    const plan = () => planSkills(fixtureSkills(), { root: ROOT, hostFiles }, VERSION);

    expect(plan).toThrow(/invalid embedded skill path/);
  });

  test("hashContent hashes text and bytes alike", () => {
    expect(hashContent("abc")).toBe(sha("abc"));
    expect(hashContent(new TextEncoder().encode("abc"))).toBe(sha("abc"));
  });
});

describe("agentsBlock (shared by every host)", () => {
  test("is a host-neutral block between the markers", () => {
    const block = agentsBlock("vi");

    expect(block.startsWith(`${BLOCK_BEGIN}\n`)).toBe(true);
    expect(block.endsWith(`\n${BLOCK_END}`)).toBe(true);
    expect(block).not.toMatch(/claude|kiro/i);
  });
});
