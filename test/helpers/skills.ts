import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";

export const STANDARD_KEYS = [
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
] as const;
export const BASE_SKILLS = ["continuum-elicit", "continuum-decompose", "continuum-resolve-review"];
export const SLOTS = ["elicit", "decompose", "resolve-review"];
export const WORKFLOW_SKILL = "continuum-ba";
export const MAX_BODY_LINES = 500;
export const MAX_DESCRIPTION_LENGTH = 1023;
const MAX_NAME_LENGTH = 64;
const NAME_RULE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const VIETNAMESE_LETTERS = /[ăâđêôơưàáạảãằắặẳẵầấậẩẫèéẹẻẽềếệểễìíịỉĩòóọỏõồốộổỗờớợởỡùúụủũừứựửữỳýỵỷỹ]/i;

export interface Skill {
  readonly dir: string;
  readonly dirName: string;
  readonly hasSkillFile: boolean;
  readonly frontmatter: Record<string, unknown>;
  readonly body: string;
  /** SKILL.md (as its body) and every references/*.md file, with paths relative to the skill. */
  readonly files: readonly SkillFile[];
}
export interface SkillFile {
  readonly path: string;
  readonly text: string;
}
export interface Problem {
  readonly skill: string;
  readonly rule: string;
}

/**
 * Loads every directory directly under `root`. A missing or empty root throws, so a test that
 * loops over the result can never pass by checking nothing.
 */
export function loadSkills(root: string): readonly Skill[] {
  const dirs = existsSync(root)
    ? readdirSync(root)
        .filter((entry) => statSync(join(root, entry)).isDirectory())
        .sort()
    : [];
  if (dirs.length === 0) throw new Error(`no skills found under ${root}`);
  return dirs.map((dirName) => loadSkill(join(root, dirName), dirName));
}

function referenceFiles(dir: string): readonly SkillFile[] {
  const refs = join(dir, "references");
  if (!existsSync(refs)) return [];
  return readdirSync(refs)
    .filter((name) => name.endsWith(".md"))
    .sort()
    .map((name) => ({
      path: `references/${name}`,
      text: readFileSync(join(refs, name), "utf8").normalize("NFC"),
    }));
}

function loadSkill(dir: string, dirName: string): Skill {
  const file = join(dir, "SKILL.md");
  if (!existsSync(file)) {
    return { dir, dirName, hasSkillFile: false, frontmatter: {}, body: "", files: [] };
  }
  const text = readFileSync(file, "utf8").normalize("NFC");
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const refs = referenceFiles(dir);
  if (match === null) {
    const files = [{ path: "SKILL.md", text }, ...refs];
    return { dir, dirName, hasSkillFile: true, frontmatter: {}, body: text, files };
  }
  const parsed: unknown = parse(match[1] ?? "");
  const frontmatter =
    typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  const body = match[2] ?? "";
  const files = [{ path: "SKILL.md", text: body }, ...refs];
  return { dir, dirName, hasSkillFile: true, frontmatter, body, files };
}

/** Removes fenced code blocks, which may hold examples in the BA's language. */
export function stripFences(text: string): string {
  return text.replace(/^```[^\n]*\n[\s\S]*?^```[^\n]*$/gm, "");
}

/**
 * Host folders under `root` (`hosts/<host>/`), sorted. A missing or empty root throws, like
 * loadSkills, so a per-host test can never pass by checking no host.
 */
export function hostNames(root: string): readonly string[] {
  const hosts = existsSync(root)
    ? readdirSync(root)
        .filter((entry) => statSync(join(root, entry)).isDirectory())
        .sort()
    : [];
  if (hosts.length === 0) throw new Error(`no hosts found under ${root}`);
  return hosts;
}

/** A host's overlay files, as `<skill>/references/<name>` paths with their text, sorted. */
export function loadHostFiles(hostDir: string): readonly SkillFile[] {
  return readdirSync(hostDir)
    .filter((skill) => statSync(join(hostDir, skill)).isDirectory())
    .sort()
    .flatMap((skill) =>
      referenceFiles(join(hostDir, skill)).map((file) => ({
        path: `${skill}/${file.path}`,
        text: file.text,
      })),
    );
}

/**
 * The spec rules. `overlayDir` is a host's folder for this skill (`hosts/<host>/<skill>`): a
 * reference resolves when it exists in the skill folder or in the overlay.
 */
export function checkSpec(skill: Skill, overlayDir?: string): readonly Problem[] {
  const problems: string[] = [];
  const { frontmatter: fm, body } = skill;
  if (!skill.hasSkillFile) return [{ skill: skill.dirName, rule: "spec/missing-skill-file" }];
  for (const key of Object.keys(fm)) {
    if (!(STANDARD_KEYS as readonly string[]).includes(key)) problems.push(`spec/key:${key}`);
  }
  const { name, description } = fm;
  if (name !== skill.dirName) problems.push("spec/name-differs-from-directory");
  if (typeof name !== "string" || !NAME_RULE.test(name) || name.length > MAX_NAME_LENGTH) {
    problems.push("spec/name-rule");
  }
  if (typeof description !== "string" || description.length < 1) {
    problems.push("spec/description-empty");
  } else {
    if (description.length > MAX_DESCRIPTION_LENGTH) problems.push("spec/description-too-long");
    if (!description.startsWith("Use when")) problems.push("spec/description-start");
  }
  if (body.split("\n").length > MAX_BODY_LINES) problems.push("spec/body-too-long");
  for (const ref of referencePaths(body)) {
    if (ref.slice("references/".length).includes("/")) problems.push(`spec/ref-too-deep:${ref}`);
    else if (!resolves(ref, skill.dir, overlayDir)) problems.push(`spec/ref-missing:${ref}`);
  }
  return problems.map((rule) => ({ skill: skill.dirName, rule }));
}

function resolves(ref: string, dir: string, overlayDir: string | undefined): boolean {
  return (
    existsSync(join(dir, ref)) || (overlayDir !== undefined && existsSync(join(overlayDir, ref)))
  );
}

function referencePaths(body: string): readonly string[] {
  const found = body.match(/references\/[^\s)`'"\]]+/g) ?? [];
  return [...new Set(found.map((path) => path.replace(/[.,;:]+$/, "")))];
}

/** Repo paths a skill may name: its own folder's files are never written as repo paths at all. */
const OUTSIDE_PATHS = ["docs/", "GLOSSARY.md", "src/", "test/", "scripts/"] as const;
const Q_MARKER = /\[Q(<n>|\d+)\]/;
const C_MARKER = /\[C(<n>|\d+)\]/;

function namesPath(line: string, path: string): boolean {
  const at = line.indexOf(path);
  if (at < 0) return false;
  if (path.endsWith("/")) return at === 0 || !/[\w.-]/.test(line.charAt(at - 1));
  return true;
}

/** The per-file content rules; a host's overlay files get them too (P3-02). */
export function checkFile(file: SkillFile, skillName: string): readonly string[] {
  const problems: string[] = [];
  file.text.split("\n").forEach((line, index) => {
    const names = /\b(state|versions)\//.test(line);
    const putsPlanInShell = /shell/i.test(line) && /\bplan\b/i.test(line);
    if ((names || putsPlanInShell) && !/never/i.test(line)) {
      problems.push(`content/unguarded-line:${file.path}:${String(index + 1)}`);
    }
  });
  if (VIETNAMESE_LETTERS.test(stripFences(file.text))) {
    problems.push(`content/not-english:${file.path}`);
  }
  for (const path of OUTSIDE_PATHS) {
    if (file.text.split("\n").some((line) => namesPath(line, path))) {
      problems.push(`content/outside-path:${file.path}:${path}`);
    }
  }
  if (skillName !== "continuum-elicit" && Q_MARKER.test(file.text)) {
    problems.push(`content/q-marker-outside-elicit:${file.path}`);
  }
  return problems;
}

/** Content rules, run over SKILL.md and every references/ file of the skill. */
export function checkContent(skill: Skill): readonly Problem[] {
  const problems = skill.files.flatMap((file) => checkFile(file, skill.dirName));
  if (BASE_SKILLS.includes(skill.dirName) && !saysNeverChangesState(skill.body)) {
    problems.push("content/base-skill-state");
  }
  if (skill.dirName === WORKFLOW_SKILL) {
    for (const name of [...BASE_SKILLS, ...SLOTS]) {
      if (!skill.body.includes(name)) problems.push(`content/ba-names:${name}`);
    }
    if (!skill.files.some((file) => C_MARKER.test(file.text))) problems.push("content/ba-c-marker");
  }
  if (skill.dirName === "continuum-elicit" && !hasQuestionBlock(skill.body)) {
    problems.push("content/question-block");
  }
  return problems.map((rule) => ({ skill: skill.dirName, rule }));
}

/** True when the text says, in one sentence, that it never changes Workflow state. */
export function saysNeverChangesState(text: string): boolean {
  return /never[^.\n]*(chang|writ|move|advanc)[^.\n]*workflow state/i.test(text);
}

export const QUESTION_BLOCKS: Readonly<Record<"vi" | "en", readonly string[]>> = {
  vi: ["Câu hỏi:", "Đề xuất:", "Lý do:"],
  en: ["Question:", "Recommended:", "Reason:"],
};

/** The fenced question block: the `[Q<n>]` marker, then each language's labels in order. */
export function hasQuestionBlock(text: string): boolean {
  const fences = text.match(/^```[^\n]*\n[\s\S]*?^```/gm) ?? [];
  return fences.some((fence) => {
    const lines = fence.split("\n").map((line) => line.trim());
    if (!lines.includes("[Q<n>]")) return false;
    return Object.values(QUESTION_BLOCKS).every((labels) => labelsInOrder(fence, labels));
  });
}

function labelsInOrder(text: string, labels: readonly string[]): boolean {
  let from = 0;
  for (const label of labels) {
    const at = text.indexOf(label, from);
    if (at < 0) return false;
    from = at + label.length;
  }
  return true;
}

/** Every `continuum <command> [options]` named in code spans or fenced lines. */
export function continuumInvocations(body: string): readonly string[] {
  const found: string[] = [];
  for (const span of body.matchAll(/`(continuum [^`\n]*)`/g)) found.push(span[1] ?? "");
  for (const fence of body.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)) {
    for (const line of (fence[1] ?? "").split("\n")) {
      const trimmed = line.trim().replace(/^\$ /, "");
      if (trimmed.startsWith("continuum ")) found.push(trimmed);
    }
  }
  return found;
}

export interface Invocation {
  readonly words: readonly string[];
  readonly options: readonly string[];
}

export function parseInvocation(text: string): Invocation {
  const tokens = text.split(/\s+/).slice(1);
  const words: string[] = [];
  for (const token of tokens) {
    if (!/^[a-z][a-z-]*$/.test(token)) break;
    words.push(token);
  }
  const options = tokens.flatMap((token) => /^(--?[A-Za-z][\w-]*)/.exec(token)?.[1] ?? []);
  return { words, options };
}
