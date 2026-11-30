import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import {
  continuumInvocations,
  loadSkills,
  parseInvocation,
  type Skill,
} from "../helpers/skills.ts";

const BAD = join(import.meta.dirname, "../fixtures/skills-bad");
const REAL = join(import.meta.dirname, "../../skills");

/** Runs the real Commander program in-process and returns the help text, or null on failure. */
async function helpOf(path: readonly string[]): Promise<string | null> {
  let out = "";
  const code = await run([...path, "--help"], {
    cwd: process.cwd(),
    writeOut: (text) => (out += text),
    writeErr: () => undefined,
  });
  const usage = ["continuum", ...path].join(" ");
  return code === 0 && out.startsWith(`Usage: ${usage}`) ? out : null;
}

async function problemsIn(text: string): Promise<readonly string[]> {
  const problems: string[] = [];
  for (const invocation of continuumInvocations(text)) {
    const { words, options } = parseInvocation(invocation);
    const path: string[] = [];
    for (const word of words) {
      if ((await helpOf([...path, word])) === null) break;
      path.push(word);
    }
    if (path.length === 0 && words.length > 0) {
      problems.push(`cli/unknown-command:${words[0] ?? ""}`);
      continue;
    }
    const help = (await helpOf(path)) ?? "";
    for (const option of options) {
      if (!new RegExp(`(^|[\\s,])${option}(?![\\w-])`, "m").test(help)) {
        problems.push(`cli/unknown-option:${option}`);
      }
    }
  }
  return problems;
}

/** Every file of every skill (SKILL.md and references/*), as [label, text]. */
const filesOf = (skills: readonly Skill[]) =>
  skills.flatMap((s) => s.files.map((f) => [`${s.dirName}/${f.path}`, f.text] as const));

describe("continuum references", () => {
  test("the seeded bad skill fails on a bad command and a bad option", async () => {
    const skill = loadSkills(BAD).find((s) => s.dirName === "bad-command");
    expect(await problemsIn(skill?.body ?? "")).toEqual([
      "cli/unknown-command:frobnicate",
      "cli/unknown-option:--nope",
    ]);
  });

  test("a bad command in a references/ file is found", async () => {
    const skill = loadSkills(BAD).find((s) => s.dirName === "bad-refs-content");
    const text = skill?.files.find((f) => f.path === "references/extra.md")?.text ?? "";
    expect(await problemsIn(text)).toEqual(["cli/unknown-command:frobnicate"]);
  });

  test("known commands, subcommands and options pass", async () => {
    const text =
      "Run `continuum decision add --input draft.yaml` then `continuum check <feature> --json`.";
    expect(await problemsIn(text)).toEqual([]);
  });

  test.each(filesOf(loadSkills(REAL)))("real file %s names real commands", async (_n, text) => {
    expect(await problemsIn(text)).toEqual([]);
  });
});
