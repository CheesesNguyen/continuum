import { createHash } from "node:crypto";

// What every host's install shares, as pure data (P3-01, S1): grouping the embedded skills by
// name, the skill-path check, the manifest and the AGENTS.md block. Wiring only: a host adapter
// supplies its skills root and an optional SKILL.md adaptation. It reads and writes no file;
// src/io/install-write.ts does that.

export const BLOCK_BEGIN = "<!-- continuum:begin -->";
export const BLOCK_END = "<!-- continuum:end -->";
export const MANIFEST_FILE = ".continuum-manifest.json";

const SKILL_FILE = "SKILL.md";
const JSON_INDENT = 2;

export type InstallLanguage = "vi" | "en";

export interface PlannedFile {
  /** Repo-relative path with `/` separators. */
  readonly path: string;
  readonly text: string;
}

export interface PlannedSkill {
  readonly name: string;
  readonly dir: string;
  /** SKILL.md and references/, sorted by path; the manifest is not among them. */
  readonly files: readonly PlannedFile[];
  readonly manifest: PlannedFile;
}

/** How one host lays the embedded skills out. */
export interface SkillLayout {
  /** Repo-relative folder that holds one folder per skill. */
  readonly root: string;
  /** Rewrites a SKILL.md for the host; `path` is the embedded key, for error messages. */
  readonly adaptSkillFile?: (path: string, text: string) => string;
  /**
   * The host's own files (`hosts/<host>/`), keyed like skills, laid over the skills before
   * hashing (P3-02). They add files; they never replace a shared one.
   */
  readonly hostFiles?: Readonly<Record<string, string>>;
}

interface Line {
  readonly en: string;
  readonly vi: string;
}

const ROUTING_LINES: readonly Line[] = [
  {
    en: "When the user wants to start, write or change a requirement, use the continuum-ba skill.",
    vi: "Khi người dùng muốn bắt đầu, viết hoặc thay đổi một yêu cầu, dùng skill continuum-ba.",
  },
  {
    en: "When the user asks how the system works today, use the continuum-ba skill to answer from the code.",
    vi: "Khi người dùng hỏi hệ thống hiện đang hoạt động thế nào, dùng skill continuum-ba để trả lời từ mã nguồn.",
  },
  {
    en: "Rule: never run git yourself; follow the plans the CLI emits.",
    vi: "Quy tắc: không bao giờ tự chạy git; làm theo các kế hoạch mà CLI đưa ra.",
  },
];

/**
 * `<skill-name>/SKILL.md` or `<skill-name>/references/<segments>`: relative, POSIX, no `.` or
 * `..` segment, no empty segment, and never the manifest name. A bad key is a defect of the
 * embedded map (a build problem), so `planSkills` throws instead of writing anywhere.
 */
const SKILL_PATH =
  /^[a-z0-9]+(?:-[a-z0-9]+)*\/(?:SKILL\.md|references\/(?:[A-Za-z0-9][A-Za-z0-9._-]*\/)*[A-Za-z0-9][A-Za-z0-9._-]*)$/;

function assertSafeSkillPaths(paths: readonly string[]): void {
  for (const path of paths) {
    if (!SKILL_PATH.test(path))
      throw new Error(`invalid embedded skill path ${JSON.stringify(path)}`);
  }
}

function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** `sha256:<hex>` of a text (as UTF-8) or of raw bytes; the form manifests record. */
export const hashContent = (content: string | Uint8Array): string =>
  `sha256:${createHash("sha256").update(content).digest("hex")}`;

const unchanged = (_path: string, text: string): string => text;

function planSkill(
  name: string,
  entries: readonly (readonly [string, string])[],
  layout: SkillLayout,
  continuumVersion: string,
): PlannedSkill {
  const dir = `${layout.root}/${name}`;
  const adapt = layout.adaptSkillFile ?? unchanged;
  const files = entries.map(([relative, text]) => ({
    path: `${dir}/${relative}`,
    text: relative === SKILL_FILE ? adapt(`${name}/${relative}`, text) : text,
  }));
  const hashes = entries.map(([relative], index): [string, string] => [
    relative,
    hashContent(files[index]?.text ?? ""),
  ]);
  const manifest = { continuumVersion, files: Object.fromEntries(hashes) };
  return {
    name,
    dir,
    files,
    manifest: {
      path: `${dir}/${MANIFEST_FILE}`,
      text: `${JSON.stringify(manifest, null, JSON_INDENT)}\n`,
    },
  };
}

function groupBySkill(skills: Readonly<Record<string, string>>) {
  assertSafeSkillPaths(Object.keys(skills));
  const groups = new Map<string, [string, string][]>();
  for (const path of Object.keys(skills).sort(compareText)) {
    const slash = path.indexOf("/");
    const name = path.slice(0, slash);
    const group = groups.get(name) ?? [];
    group.push([path.slice(slash + 1), skills[path] ?? ""]);
    groups.set(name, group);
  }
  return [...groups.entries()].sort(([a], [b]) => compareText(a, b));
}

const skillOf = (path: string): string => path.slice(0, path.indexOf("/"));

/** The skills with the host's files added; a host file may not replace or stand alone. */
function overlay(
  skills: Readonly<Record<string, string>>,
  hostFiles: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  assertSafeSkillPaths(Object.keys(hostFiles));
  const names = new Set(Object.keys(skills).map(skillOf));
  for (const path of Object.keys(hostFiles)) {
    if (path in skills)
      throw new Error(`host file ${JSON.stringify(path)} would replace a skill file`);
    if (!names.has(skillOf(path)))
      throw new Error(`host file ${JSON.stringify(path)} has no skill`);
  }
  return { ...skills, ...hostFiles };
}

/** The embedded skills laid out for one host, each with its manifest. Pure and deterministic. */
export function planSkills(
  skills: Readonly<Record<string, string>>,
  layout: SkillLayout,
  continuumVersion: string,
): PlannedSkill[] {
  assertSafeSkillPaths(Object.keys(skills));
  const merged = overlay(skills, layout.hostFiles ?? {});
  return groupBySkill(merged).map(([name, entries]) =>
    planSkill(name, entries, layout, continuumVersion),
  );
}

/** The Continuum block for AGENTS.md, markers included, without a trailing newline. */
export function agentsBlock(language: InstallLanguage): string {
  const lines = ROUTING_LINES.flatMap((line) =>
    language === "vi" ? [line.en, line.vi] : [line.en],
  );
  return [BLOCK_BEGIN, ...lines.map((line) => `- ${line}`), BLOCK_END].join("\n");
}
