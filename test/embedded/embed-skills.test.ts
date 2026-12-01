import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import {
  collectHostFiles,
  collectSkillFiles,
  embedSkills,
  render,
} from "../../scripts/embed-skills.ts";
import { FIXTURE_SKILLS_DIR } from "../adapters/fixture-skills.ts";

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const GENERATED = join(REPO_ROOT, "src", "embedded", "skills.generated.ts");
const HOSTS_DIR = join(REPO_ROOT, "hosts");
type HostMap = Record<string, Record<string, string>>;

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "continuum-embed-"));
  temps.push(dir);
  return dir;
}

function put(root: string, path: string, content: string | Uint8Array): void {
  const full = join(root, ...path.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** Decodes a rendered module by importing it, so Prettier's quoting and wrapping do not matter. */
async function moduleOf(source: string) {
  const file = join(tempDir(), "skills.generated.ts");
  writeFileSync(file, source, "utf8");
  return (await import(pathToFileURL(file).href)) as {
    SKILLS: Record<string, string>;
    HOST_FILES: HostMap;
  };
}

async function entriesOf(source: string): Promise<[string, string][]> {
  return Object.entries((await moduleOf(source)).SKILLS);
}

/** What the generated module should hold for hosts/: host → skill path → text. */
function hostMapOf(hostsDir: string): HostMap {
  return Object.fromEntries(
    Object.entries(collectHostFiles(hostsDir)).map(([host, files]) => [
      host,
      Object.fromEntries(files.map((f) => [f.path, f.text])),
    ]),
  );
}

describe("render", () => {
  test("sorts entries by path whatever the input order", async () => {
    // Arrange
    const files = [
      { path: "b/SKILL.md", text: "b" },
      { path: "a/references/z.md", text: "z" },
      { path: "a/SKILL.md", text: "a" },
    ];

    // Act
    const keys = (await entriesOf(await render(files))).map(([key]) => key);

    // Assert
    expect(keys).toEqual(["a/SKILL.md", "a/references/z.md", "b/SKILL.md"]);
  });

  test("is byte-identical across runs and independent of input order", async () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR);

    expect(await render([...files].reverse())).toBe(await render(files));
  });

  test("round-trips awkward text byte for byte through the formatted module", async () => {
    // Arrange: backticks, ${…}, quotes, backslashes, Vietnamese, CRLF, emoji, no final newline
    const text = "a `b` ${c} \"d\" 'e' \\n \\\\ Tiếng Việt\r\n😀 end";

    // Act
    const entries = await entriesOf(await render([{ path: "s/SKILL.md", text }]));

    // Assert
    expect(entries).toEqual([["s/SKILL.md", text]]);
  });

  test("renders an empty skills folder as an empty object", async () => {
    expect(await render([])).toContain(
      "export const SKILLS: Readonly<Record<string, string>> = {};",
    );
  });

  test("renders host files as HOST_FILES, hosts and paths sorted, text byte for byte", async () => {
    // Arrange
    const hosts = {
      zed: [{ path: "s/references/host.md", text: "z `x` ${y}\r\n" }],
      abc: [
        { path: "s/references/z.md", text: "2" },
        { path: "s/references/host.md", text: "1" },
      ],
    };

    // Act
    const mod = await moduleOf(await render([], undefined, hosts));

    // Assert
    expect(Object.keys(mod.HOST_FILES)).toEqual(["abc", "zed"]);
    expect(Object.keys(mod.HOST_FILES.abc ?? {})).toEqual([
      "s/references/host.md",
      "s/references/z.md",
    ]);
    expect(mod.HOST_FILES.zed?.["s/references/host.md"]).toBe("z `x` ${y}\r\n");
  });

  test("renders no hosts as an empty HOST_FILES", async () => {
    expect((await moduleOf(await render([]))).HOST_FILES).toEqual({});
  });
});

describe("collectSkillFiles", () => {
  test("returns every file under each skill folder with `/` paths, sorted", () => {
    const files = collectSkillFiles(FIXTURE_SKILLS_DIR).map((f) => f.path);

    expect(files).toEqual([
      "continuum-ba/SKILL.md",
      "continuum-ba/references/answering-from-code.md",
      "continuum-ba/references/escalations.md",
      "continuum-ba/references/git-plans.md",
      "continuum-ba/references/language.md",
      "continuum-ba/references/review-plans.md",
      "continuum-ba/references/slot-brief.md",
      "continuum-ba/references/steps.md",
      "continuum-decompose/SKILL.md",
      "continuum-decompose/references/contract-format.md",
      "continuum-decompose/references/ears.md",
      "continuum-decompose/references/restructuring.md",
      "continuum-decompose/references/self-review.md",
      "continuum-dev/SKILL.md",
      "continuum-dev/references/escalation.md",
      "continuum-dev/references/gate-review.md",
      "continuum-dev/references/steps.md",
      "continuum-elicit/SKILL.md",
      "continuum-elicit/references/contract-format.md",
      "continuum-elicit/references/recording.md",
      "continuum-elicit/references/taxonomy.md",
      "continuum-implement/SKILL.md",
      "continuum-plan/SKILL.md",
      "continuum-resolve-review/SKILL.md",
      "continuum-resolve-review/references/comment-to-decision.md",
      "continuum-resolve-review/references/decision-format.md",
      "continuum-test-automate/SKILL.md",
      "continuum-test-design/SKILL.md",
      "continuum-tester/SKILL.md",
      "continuum-tester/references/classify.md",
      "continuum-tester/references/steps.md",
      "continuum-tester/references/verify.md",
    ]);
  });

  test("returns nothing for an empty folder and for a missing one", () => {
    const dir = tempDir();

    expect(collectSkillFiles(dir)).toEqual([]);
    expect(collectSkillFiles(join(dir, "absent"))).toEqual([]);
  });

  test("ignores files directly in skills/ such as a README", () => {
    const dir = tempDir();
    put(dir, "README.md", "# about");
    put(dir, "s/SKILL.md", "x");

    expect(collectSkillFiles(dir).map((f) => f.path)).toEqual(["s/SKILL.md"]);
  });

  test("fails on invalid UTF-8, naming the file", () => {
    const dir = tempDir();
    put(dir, "s/SKILL.md", Uint8Array.from([0x61, 0xff, 0xfe, 0x62]));

    expect(() => collectSkillFiles(dir)).toThrow(/s\/SKILL\.md/);
  });
});

describe("collectHostFiles", () => {
  test("returns each host's files below hosts/<host>/, with skill paths, sorted", () => {
    const hosts = collectHostFiles(HOSTS_DIR);

    expect(Object.keys(hosts)).toEqual(["claude-code", "kiro"]);
    for (const files of Object.values(hosts)) {
      expect(files.map((f) => f.path)).toEqual([
        "continuum-ba/references/host.md",
        "continuum-dev/references/host.md",
        "continuum-tester/references/host.md",
      ]);
    }
  });

  test("returns nothing for a missing folder, and skips files beside the host folders", () => {
    const dir = tempDir();
    put(dir, "README.md", "# about");
    put(dir, "h/s/references/host.md", "x");

    expect(collectHostFiles(join(dir, "absent"))).toEqual({});
    expect(collectHostFiles(dir)).toEqual({ h: [{ path: "s/references/host.md", text: "x" }] });
  });
});

describe("embedSkills", () => {
  test("writes the rendered module, and writes nothing when a file is not UTF-8", async () => {
    // Arrange
    const dir = tempDir();
    const out = join(dir, "out", "skills.generated.ts");
    put(dir, "skills/s/SKILL.md", "hello");

    // Act
    await embedSkills(join(dir, "skills"), out, join(dir, "hosts"));

    // Assert
    expect(readFileSync(out, "utf8")).toBe(
      await render([{ path: "s/SKILL.md", text: "hello" }], out),
    );
    put(dir, "hosts/h/s/references/host.md", "host");
    await embedSkills(join(dir, "skills"), out, join(dir, "hosts"));
    expect((await moduleOf(readFileSync(out, "utf8"))).HOST_FILES).toEqual({
      h: { "s/references/host.md": "host" },
    });
    put(dir, "skills/t/SKILL.md", Uint8Array.from([0xc3, 0x28]));
    const before = readFileSync(out, "utf8");
    await expect(embedSkills(join(dir, "skills"), out, join(dir, "hosts"))).rejects.toThrow();
    expect(readFileSync(out, "utf8")).toBe(before);
  });
});

describe("skills.generated.ts", () => {
  test("equals a fresh embed-skills run over skills/ and hosts/ (drift check)", async () => {
    // Arrange
    const skills = collectSkillFiles(join(REPO_ROOT, "skills"));
    const fresh = await render(skills, GENERATED, collectHostFiles(HOSTS_DIR));

    // Act
    const committed = readFileSync(GENERATED, "utf8");

    // Assert
    expect(committed).toBe(fresh);
  });

  test("decodes to every SKILL.md and reference file exactly", async () => {
    // Arrange
    const files = collectSkillFiles(join(REPO_ROOT, "skills"));

    // Act
    const decoded = Object.fromEntries(await entriesOf(readFileSync(GENERATED, "utf8")));

    // Assert
    expect(Object.keys(decoded)).toEqual(files.map((f) => f.path));
    for (const file of files) expect(decoded[file.path]).toBe(file.text);
  });

  test("decodes to every host file exactly", async () => {
    const mod = await moduleOf(readFileSync(GENERATED, "utf8"));

    expect(mod.HOST_FILES).toEqual(hostMapOf(HOSTS_DIR));
  });

  test("is Prettier-formatted: formatting it again changes nothing", async () => {
    const text = readFileSync(GENERATED, "utf8");

    const skills = collectSkillFiles(join(REPO_ROOT, "skills"));
    expect(await render(skills, GENERATED, collectHostFiles(HOSTS_DIR))).toBe(text);
  });
});
