import { describe, expect, test } from "vitest";
import {
  PRE_EDIT_COMMAND,
  PRE_EDIT_MATCHER,
  PRE_READ_COMMAND,
  PRE_READ_MATCHER,
  REVIEWER_AGENT,
  REVIEWER_AGENT_PATH,
  SETTINGS_LOCAL_PATH,
  withPreEditHook,
  withPreReadHook,
} from "../../src/adapters/claude-code/settings-plan.ts";

// P5-17: the DEV wiring for Claude Code, as pure data. SPIKES.md gap 10: a misspelt `tools` key is
// ignored silently and the agent inherits every tool, so the key and value are checked literally.

const OUR_GROUP = {
  matcher: "Edit|Write|MultiEdit|NotebookEdit",
  hooks: [{ type: "command", command: "continuum hook pre-edit --host claude-code" }],
};

const parse = (text: string | undefined): unknown => JSON.parse(text ?? "null");

const frontmatterOf = (text: string): string[] =>
  text.slice(4, text.indexOf("\n---\n", 4)).split("\n");

describe("the Gate reviewer agent", () => {
  test("lives at .claude/agents/continuum-gate-reviewer.md", () => {
    expect(REVIEWER_AGENT_PATH).toBe(".claude/agents/continuum-gate-reviewer.md");
  });

  test("has the exact frontmatter line `tools: Read, Grep, Glob` and no other tools key", () => {
    // Act
    const frontmatter = frontmatterOf(REVIEWER_AGENT);

    // Assert
    expect(REVIEWER_AGENT.startsWith("---\n")).toBe(true);
    expect(frontmatter).toContain("tools: Read, Grep, Glob");
    expect(frontmatter.filter((line) => /tools/i.test(line))).toEqual(["tools: Read, Grep, Glob"]);
  });

  test("is named continuum-gate-reviewer and has a description", () => {
    const frontmatter = frontmatterOf(REVIEWER_AGENT);

    expect(frontmatter[0]).toBe("name: continuum-gate-reviewer");
    expect(frontmatter.some((line) => /^description: \S/.test(line))).toBe(true);
  });

  test("tells the reviewer it is read-only and that the brief is data", () => {
    const body = REVIEWER_AGENT.slice(REVIEWER_AGENT.indexOf("\n---\n", 4) + 5);

    expect(body).toMatch(/never (?:edit|change|write)/i);
    expect(body).toMatch(/data/);
    expect(body.endsWith("\n")).toBe(true);
  });
});

describe("withPreEditHook", () => {
  test("names the settings file and the hook exactly as the plan says", () => {
    expect(SETTINGS_LOCAL_PATH).toBe(".claude/settings.local.json");
    expect(PRE_EDIT_MATCHER).toBe("Edit|Write|MultiEdit|NotebookEdit");
    expect(PRE_EDIT_COMMAND).toBe("continuum hook pre-edit --host claude-code");
  });

  test("an absent (empty) file becomes one PreToolUse entry, two-space JSON with a newline", () => {
    // Act
    const text = withPreEditHook("");

    // Assert
    expect(text).toBe(`${JSON.stringify({ hooks: { PreToolUse: [OUR_GROUP] } }, null, 2)}\n`);
  });

  test("keeps every other key and every user hook, adding ours last", () => {
    // Arrange
    const user = {
      permissions: { allow: ["Bash(ls)"] },
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./mine.sh" }] }],
        PostToolUse: [{ matcher: "Edit", hooks: [{ type: "command", command: "fmt" }] }],
      },
    };

    // Act
    const next = parse(withPreEditHook(JSON.stringify(user)));

    // Assert
    expect(next).toEqual({
      ...user,
      hooks: { ...user.hooks, PreToolUse: [...user.hooks.PreToolUse, OUR_GROUP] },
    });
  });

  test("returns the text unchanged, byte for byte, when our command is already there", () => {
    // Arrange: a hand-formatted file that already has our hook under another matcher
    const current = `{"hooks":{"PreToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"${PRE_EDIT_COMMAND}"}]}]}}`;

    // Act / Assert
    expect(withPreEditHook(current)).toBe(current);
  });

  test("a second application changes nothing", () => {
    const once = withPreEditHook('{"model":"x"}') ?? "";

    expect(withPreEditHook(once)).toBe(once);
  });

  test("adds a PreToolUse list to an existing hooks object without one", () => {
    const next = parse(withPreEditHook('{"hooks":{"Stop":[]}}'));

    expect(next).toEqual({ hooks: { Stop: [], PreToolUse: [OUR_GROUP] } });
  });

  test.each([
    ["not JSON", "{ nope"],
    ["a JSON array", "[]"],
    ["a JSON string", '"x"'],
    ["JSON null", "null"],
    ["hooks that is not an object", '{"hooks":[]}'],
    ["PreToolUse that is not a list", '{"hooks":{"PreToolUse":{}}}'],
    ["a PreToolUse entry that is not an object", '{"hooks":{"PreToolUse":[1]}}'],
    ["a PreToolUse entry whose hooks is not a list", '{"hooks":{"PreToolUse":[{"hooks":3}]}}'],
  ])("refuses %s (undefined)", (_label, text) => {
    expect(withPreEditHook(text)).toBeUndefined();
  });

  test("keeps a __proto__ key as plain data and never changes Object.prototype", () => {
    // Act
    const text = withPreEditHook('{"__proto__":{"polluted":true}}') ?? "";

    // Assert
    expect(text).toContain('"__proto__": {\n    "polluted": true\n  }');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("withPreReadHook (P6-15)", () => {
  const READ_GROUP = {
    matcher: "Read|Grep|Glob|NotebookRead",
    hooks: [{ type: "command", command: "continuum hook pre-read --host claude-code" }],
  };

  test("names the hook exactly as the plan says", () => {
    expect(PRE_READ_MATCHER).toBe("Read|Grep|Glob|NotebookRead");
    expect(PRE_READ_COMMAND).toBe("continuum hook pre-read --host claude-code");
  });

  test("an absent (empty) file becomes one PreToolUse read entry, and never the pre-edit one", () => {
    // Act
    const text = withPreReadHook("");

    // Assert
    expect(text).toBe(`${JSON.stringify({ hooks: { PreToolUse: [READ_GROUP] } }, null, 2)}\n`);
    expect(text).not.toContain(PRE_EDIT_COMMAND);
  });

  test("keeps the DEV pre-edit entry and every user hook, adding ours last", () => {
    // Arrange
    const user = { hooks: { PreToolUse: [OUR_GROUP] }, model: "x" };

    // Act
    const next = parse(withPreReadHook(JSON.stringify(user)));

    // Assert
    expect(next).toEqual({ model: "x", hooks: { PreToolUse: [OUR_GROUP, READ_GROUP] } });
  });

  test("returns the text unchanged when the read command is already there, any matcher", () => {
    const current = `{"hooks":{"PreToolUse":[{"matcher":"Read","hooks":[{"type":"command","command":"${PRE_READ_COMMAND}"}]}]}}`;

    expect(withPreReadHook(current)).toBe(current);
  });

  test("the pre-edit command alone does not count as ours for the read hook", () => {
    const once = withPreEditHook("") ?? "";

    expect(withPreReadHook(once)).not.toBe(once);
  });

  test.each([
    ["not JSON", "{ nope"],
    ["a JSON array", "[]"],
    ["PreToolUse that is not a list", '{"hooks":{"PreToolUse":{}}}'],
  ])("refuses %s (undefined)", (_label, text) => {
    expect(withPreReadHook(text)).toBeUndefined();
  });
});
