import { createHash } from "node:crypto";

// What `continuum install claude-code` writes, as pure data (P2-12, D18). Wiring only: it
// reshapes the embedded skills for Claude Code and builds the AGENTS.md block. It reads and
// writes no file; src/io/install-write.ts does that.

export const BLOCK_BEGIN = "<!-- continuum:begin -->";
export const BLOCK_END = "<!-- continuum:end -->";
export const CLAUDE_IMPORT = "@AGENTS.md";
export const MANIFEST_FILE = ".continuum-manifest.json";
export const SKILLS_ROOT = ".claude/skills";

const SKILL_FILE = "SKILL.md";
const FRONTMATTER_FENCE = "---\n";
const FRONTMATTER_END = "\n---\n";
/** Claude Code-only frontmatter key; it is never in skills/ (D22). */
const ARGUMENT_HINT = 'argument-hint: "[feature id or request]"';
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

export interface InstallPlan {
  readonly skills: readonly PlannedSkill[];
  /** The whole block, markers included, without a trailing newline. */
  readonly agentsBlock: string;
  readonly claudeImport: string;
}

export interface InstallInput {
  /** Skill path (`continuum-ba/SKILL.md`) → text, as in the embedded module. */
  readonly skills: Readonly<Record<string, string>>;
  readonly language: InstallLanguage;
  readonly continuumVersion: string;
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
    en: "When a requirement still has open questions to ask the user, use the continuum-elicit skill.",
    vi: "Khi một yêu cầu còn câu hỏi mở cần hỏi người dùng, dùng skill continuum-elicit.",
  },
  {
    en: "When the requirements are clear enough to split into acceptance criteria, use the continuum-decompose skill.",
    vi: "Khi các yêu cầu đã đủ rõ để tách thành tiêu chí chấp nhận, dùng skill continuum-decompose.",
  },
  {
    en: "When a review comment has to become a Decision, use the continuum-resolve-review skill.",
    vi: "Khi một nhận xét review cần trở thành Decision, dùng skill continuum-resolve-review.",
  },
  {
    en: "Rule: never run git yourself; follow the plans the CLI emits.",
    vi: "Quy tắc: không bao giờ tự chạy git; làm theo các kế hoạch mà CLI đưa ra.",
  },
];

/**
 * `<skill-name>/SKILL.md` or `<skill-name>/references/<segments>`: relative, POSIX, no `.` or
 * `..` segment, no empty segment, and never the manifest name. A bad key is a defect of the
 * embedded map (a build problem), so `planInstall` throws instead of writing anywhere.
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
const sha256 = hashContent;

/** Adds the Claude Code-only key as the last frontmatter line; the rest stays byte for byte. */
function withClaudeFrontmatter(path: string, text: string): string {
  const end = text.startsWith(FRONTMATTER_FENCE) ? text.indexOf(FRONTMATTER_END) : -1;
  if (end === -1) throw new Error(`${path} has no frontmatter`);
  return `${text.slice(0, end)}\n${ARGUMENT_HINT}${text.slice(end)}`;
}

function planSkill(
  name: string,
  entries: readonly (readonly [string, string])[],
  continuumVersion: string,
): PlannedSkill {
  const dir = `${SKILLS_ROOT}/${name}`;
  const files = entries.map(([relative, text]) => ({
    path: `${dir}/${relative}`,
    text: relative === SKILL_FILE ? withClaudeFrontmatter(`${name}/${relative}`, text) : text,
  }));
  const hashes = entries.map(([relative], index): [string, string] => [
    relative,
    sha256(files[index]?.text ?? ""),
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

function blockFor(language: InstallLanguage): string {
  const lines = ROUTING_LINES.flatMap((line) =>
    language === "vi" ? [line.en, line.vi] : [line.en],
  );
  return [BLOCK_BEGIN, ...lines.map((line) => `- ${line}`), BLOCK_END].join("\n");
}

/** The files `install claude-code` writes, from the embedded skills. Pure and deterministic. */
export function planInstall(input: InstallInput): InstallPlan {
  return {
    skills: groupBySkill(input.skills).map(([name, entries]) =>
      planSkill(name, entries, input.continuumVersion),
    ),
    agentsBlock: blockFor(input.language),
    claudeImport: CLAUDE_IMPORT,
  };
}
