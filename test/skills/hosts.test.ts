import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import {
  checkFile,
  checkSpec,
  continuumInvocations,
  hostNames,
  loadHostFiles,
  loadSkills,
  parseInvocation,
} from "../helpers/skills.ts";

// P3-02 (D1 a): host-specific text lives in hosts/<host>/<skill>/references/, laid over the
// shared skill at install. The shared skills/ text stays host-neutral.

const ROOT = join(import.meta.dirname, "../..");
const SKILLS = join(ROOT, "skills");
const HOSTS = join(ROOT, "hosts");
const HOST_FILE = "continuum-ba/references/host.md";
const DEV_HOST_FILE = "continuum-dev/references/host.md";
const TESTER_HOST_FILE = "continuum-tester/references/host.md";
/** Commands that change Workflow state: host text never names them (no Step logic in hosts/). */
const STATE_COMMANDS = [["start"], ["step"], ["publish"], ["decision", "add"]];

const hostFilesOf = (host: string) => loadHostFiles(join(HOSTS, host));

describe("hosts/", () => {
  test("holds one folder per supported host", () => {
    expect(hostNames(HOSTS)).toEqual(["claude-code", "kiro"]);
  });

  test("hostNames refuses a root with no hosts", () => {
    expect(() => hostNames(join(HOSTS, "does-not-exist"))).toThrow(/no hosts/);
  });

  test.each(hostNames(HOSTS))("%s supplies the same host files as every other host", (host) => {
    expect(hostFilesOf(host).map((f) => f.path)).toEqual([
      HOST_FILE,
      DEV_HOST_FILE,
      TESTER_HOST_FILE,
    ]);
  });

  test.each(hostNames(HOSTS))("every file of %s belongs to a skill in skills/", (host) => {
    for (const file of hostFilesOf(host)) {
      const skill = file.path.slice(0, file.path.indexOf("/"));
      expect(existsSync(join(SKILLS, skill, "SKILL.md"))).toBe(true);
      expect(existsSync(join(SKILLS, file.path))).toBe(false);
    }
  });
});

describe.each(hostNames(HOSTS))("the skills as installed for %s", (host) => {
  test("pass the spec rules, every reference resolving in the skill or the overlay", () => {
    const problems = loadSkills(SKILLS).flatMap((skill) =>
      checkSpec(skill, join(HOSTS, host, skill.dirName)),
    );

    expect(problems).toEqual([]);
  });

  test("host files pass the content rules (English, no state edits, no plan in a command)", () => {
    const problems = hostFilesOf(host).flatMap((file) =>
      checkFile(file, file.path.slice(0, file.path.indexOf("/"))),
    );

    expect(problems).toEqual([]);
  });

  test("host files name no continuum command that changes state", () => {
    const named = hostFilesOf(host).flatMap((file) =>
      continuumInvocations(file.text).map((text) => parseInvocation(text).words),
    );

    for (const words of named) {
      const changesState = STATE_COMMANDS.some((command) =>
        command.every((word, index) => words[index] === word),
      );
      expect(changesState, words.join(" ")).toBe(false);
    }
  });
});

/** Every `"<Section>" in host.md` / `in [host.md](host.md)` the shared skill text quotes. */
function sectionsNamedIn(text: string): readonly string[] {
  const named = text.matchAll(
    /"([^"\n]+)" in (?:\[host\.md\]\(host\.md\)|host\.md|references\/host\.md)/g,
  );
  return [...new Set([...named].map((match) => match[1] ?? ""))];
}

const headingsOf = (text: string): readonly string[] =>
  text.split("\n").flatMap((line) => /^#{2,6} (.+)$/.exec(line)?.[1] ?? []);

describe("every host.md section the shared skill text names exists (W1 review M1)", () => {
  const shared = loadSkills(SKILLS).flatMap((skill) => skill.files.map((file) => file.text));
  const named = [...new Set(shared.flatMap(sectionsNamedIn))].sort();

  test("finds a named section in a sample line", () => {
    expect(sectionsNamedIn('see "Login" in [host.md](host.md) and "B c" in host.md')).toEqual([
      "Login",
      "B c",
    ]);
  });

  test("the shared text points to host.md as a file, not to a host-specific section", () => {
    expect(named).toEqual([]);
  });

  test.each(hostNames(HOSTS))("%s host.md has every named section as a heading", (host) => {
    const headings = headingsOf(readFileSync(join(HOSTS, host, HOST_FILE), "utf8"));

    expect(named.filter((section) => !headings.includes(section))).toEqual([]);
  });
});

describe("the shared skills/ text is host-neutral (D1 a)", () => {
  const files = loadSkills(SKILLS).flatMap((skill) =>
    skill.files.map((file) => ({ path: `${skill.dirName}/${file.path}`, text: file.text })),
  );

  test.each([
    [".claude", /\.claude\b/],
    [".kiro", /\.kiro\b/],
    ["the `! ` command form", /`! /],
    ["settings.local.json", /settings\.local\.json/],
  ])("no shared skill file names %s", (_label, pattern) => {
    expect(files.filter((file) => pattern.test(file.text)).map((f) => f.path)).toEqual([]);
  });

  test("continuum-ba needs its host file: without an overlay its reference is missing", () => {
    const [ba] = loadSkills(SKILLS).filter((skill) => skill.dirName === "continuum-ba");

    expect(ba === undefined ? [] : checkSpec(ba).map((p) => p.rule)).toContain(
      "spec/ref-missing:references/host.md",
    );
  });

  test("SKILL.md and git-plans.md each point the agent to references/host.md", () => {
    const skill = readFileSync(join(SKILLS, "continuum-ba/SKILL.md"), "utf8");
    const plans = readFileSync(join(SKILLS, "continuum-ba/references/git-plans.md"), "utf8");

    expect(skill).toContain("[references/host.md](references/host.md)");
    expect(plans).toContain("[host.md](host.md)");
  });
});

describe("the Claude Code host file keeps the moved text", () => {
  const text = readFileSync(join(HOSTS, "claude-code", HOST_FILE), "utf8");

  test.each([
    "**The only `!` command you may suggest is `! gh auth login`.**",
    "## Suggested permission rules (D29)",
    "## macOS sandbox note",
    "`.claude/settings.local.json`",
    "`x509: OSStatus -26276`",
  ])("contains %s", (passage) => {
    expect(text).toContain(passage);
  });
});
