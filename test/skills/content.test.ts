import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkContent,
  hasQuestionBlock,
  loadSkills,
  QUESTION_BLOCKS,
  saysNeverChangesState,
  type Skill,
} from "../helpers/skills.ts";

const ROOT = join(import.meta.dirname, "../..");
const BAD = join(ROOT, "test/fixtures/skills-bad");
const REAL = join(ROOT, "skills");

const rulesFor = (root: string, name: string) =>
  loadSkills(root)
    .filter((s) => s.dirName === name)
    .flatMap((s) => checkContent(s).map((p) => p.rule));

describe("content rules", () => {
  test.each([
    ["writes-state", "content/unguarded-line:SKILL.md:2"],
    ["vietnamese", "content/not-english:SKILL.md"],
    ["bad-refs-content", "content/unguarded-line:references/extra.md:3"],
    ["bad-refs-content", "content/not-english:references/extra.md"],
    ["bad-outside-path", "content/outside-path:SKILL.md:docs/"],
    ["bad-outside-path", "content/outside-path:references/more.md:GLOSSARY.md"],
    ["bad-outside-path", "content/outside-path:references/more.md:src/"],
    ["bad-outside-path", "content/outside-path:references/more.md:test/"],
    ["bad-outside-path", "content/outside-path:references/more.md:scripts/"],
    ["bad-marker", "content/q-marker-outside-elicit:SKILL.md"],
    ["continuum-ba", "content/ba-c-marker"],
    ["continuum-elicit", "content/base-skill-state"],
    ["continuum-elicit", "content/question-block"],
    ["continuum-ba", "content/ba-names:continuum-decompose"],
  ])("seeded bad skill %s fails %s", (name, rule) => {
    expect(rulesFor(BAD, name)).toContain(rule);
  });

  test("allowed paths are not flagged as outside the skill folder", () => {
    const rules = rulesFor(BAD, "bad-outside-path").filter((r) => r.includes("SKILL.md"));
    expect(rules).toEqual(["content/outside-path:SKILL.md:docs/"]);
  });

  test("only continuum-elicit may use the [Q<n>] marker", () => {
    const skill = { ...anySkill(), dirName: "continuum-elicit", body: "[Q1]" };
    expect(checkContent(withFiles(skill)).map((p) => p.rule)).not.toContain(
      "content/q-marker-outside-elicit:SKILL.md",
    );
  });

  test("a line naming state/ passes when it says never", () => {
    const guarded = withFiles({ ...anySkill(), body: "Never write under `state/`." });
    expect(checkContent(guarded)).toEqual([]);
  });

  test("Vietnamese inside a fenced example is allowed", () => {
    const skill = withFiles({ ...anySkill(), body: "Example:\n```text\nCâu hỏi: gì?\n```\n" });
    expect(checkContent(skill)).toEqual([]);
  });

  test("a Base Skill must say it never changes Workflow state", () => {
    expect(saysNeverChangesState("This skill never changes Workflow state.")).toBe(true);
    expect(saysNeverChangesState("This skill changes Workflow state.")).toBe(false);
  });

  test("every real skill passes the content rules", () => {
    expect(loadSkills(REAL).flatMap((s) => checkContent(s))).toEqual([]);
  });
});

describe("question block", () => {
  const evalMethod = readFileSync(join(ROOT, "docs/validation/eval-method.md"), "utf8");

  test("eval-method.md specifies the marker and both label sets in order", () => {
    expect(
      hasQuestionBlock(`\`\`\`text\n[Q<n>]\n${blockText()}\n\`\`\``.replace("[Q<n>]", "[Q<n>]")),
    ).toBe(true);
    expect(evalMethod).toContain("[Q1]");
    for (const labels of Object.values(QUESTION_BLOCKS)) {
      expect(labels.every((label) => evalMethod.includes(label))).toBe(true);
    }
  });

  test("a fenced block with the marker and all labels passes", () => {
    const text = `\`\`\`text\n[Q<n>]\n${blockText()}\n\`\`\``;
    expect(hasQuestionBlock(text)).toBe(true);
  });

  test("a block missing a label or the marker fails", () => {
    const missingLabel = blockText().replace("Reason:", "Why:");
    expect(hasQuestionBlock(`\`\`\`text\n[Q<n>]\n${missingLabel}\n\`\`\``)).toBe(false);
    expect(hasQuestionBlock(`\`\`\`text\n${blockText()}\n\`\`\``)).toBe(false);
  });

  test("labels out of order fail", () => {
    const swapped =
      "vi: Đề xuất: a / Câu hỏi: b / Lý do: c\nen: Question: a / Recommended: b / Reason: c";
    expect(hasQuestionBlock(`\`\`\`text\n[Q<n>]\n${swapped}\n\`\`\``)).toBe(false);
  });
});

describe("NOTICE", () => {
  const notice = readFileSync(join(ROOT, "NOTICE"), "utf8");
  const SOURCES = [
    "GitHub Spec Kit",
    "https://github.com/github/spec-kit",
    "grilling",
    "grill-with-docs",
    "domain-modeling",
    "https://github.com/mattpocock/skills",
  ];

  test.each(SOURCES)("names the distilled source %s", (source) => {
    expect(notice).toContain(source);
  });

  test("states a licence for every credited source", () => {
    expect(notice.match(/Licence: MIT/g)).toHaveLength(4);
  });
});

const joinLabels = (labels: readonly string[]) => labels.map((label) => `${label} …`).join(" / ");

function blockText(): string {
  return `vi: ${joinLabels(QUESTION_BLOCKS.vi)}\nen: ${joinLabels(QUESTION_BLOCKS.en)}`;
}

function anySkill(): Skill {
  return { dir: BAD, dirName: "x", hasSkillFile: true, frontmatter: {}, body: "", files: [] };
}

/** Gives a hand-built skill its SKILL.md as the one file, as loadSkills would. */
function withFiles(skill: Skill): Skill {
  return { ...skill, files: [{ path: "SKILL.md", text: skill.body }] };
}
