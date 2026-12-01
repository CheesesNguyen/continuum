import { lstat, mkdir, readFile, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { runInstall, runInstallKiro } from "../../src/cli/commands/install.ts";
import { run } from "../../src/cli/main.ts";
import { fixtureHostFiles, fixtureSkills } from "../adapters/fixture-skills.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// P5-17: `install claude-code --role dev` adds the Gate reviewer subagent and one PreToolUse hook
// entry in `.claude/settings.local.json`; it never touches `.claude/settings.json`.

const repos = tempRepos();
afterEach(repos.cleanup);

const EN_CONFIG = "schemaVersion: 1\nlanguage: en\n";
const SETTINGS = ".claude/settings.local.json";
const SHARED_SETTINGS = ".claude/settings.json";
const AGENT = ".claude/agents/continuum-gate-reviewer.md";
const DEV_HOST = "continuum-dev/references/host.md";
const COMMAND = "continuum hook pre-edit --host claude-code";
const OUR_GROUP = {
  matcher: "Edit|Write|MultiEdit|NotebookEdit",
  hooks: [{ type: "command", command: COMMAND }],
};

const pathOf = (root: string, relative: string) => join(root, ...relative.split("/"));
const read = (root: string, relative: string) => readFile(pathOf(root, relative), "utf8");

async function install(root: string, options: { json?: boolean; role?: "dev" } = { role: "dev" }) {
  const io = captureOutput(root);
  const hostFiles = fixtureHostFiles("claude-code");
  const exitCode = await runInstall(options, io.context, fixtureSkills(), hostFiles);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const repoWith = (files: Record<string, string> = {}) =>
  repos.create({ ".continuum/config.yaml": EN_CONFIG, ...files });

/** Every file under `root` → its text, to compare whole trees. */
async function snapshot(root: string): Promise<Record<string, string>> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  const files = entries.filter((entry) => entry.isFile());
  const pairs = await Promise.all(
    files.map(async (entry) => {
      const abs = join(entry.parentPath, entry.name);
      return [abs.slice(root.length + 1), await readFile(abs, "utf8")] as const;
    }),
  );
  return Object.fromEntries(pairs);
}

describe("continuum install claude-code --role dev", () => {
  test("golden: the plain install plus exactly the reviewer agent and the settings file", async () => {
    // Arrange
    const plain = await repoWith();
    const dev = await repoWith();
    await install(plain, {});

    // Act
    const result = await install(dev);

    // Assert
    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    const lines = result.stdout.split("\n").filter(Boolean);
    expect(lines).toContain(`wrote ${AGENT}`);
    expect(lines).toContain(`wrote ${SETTINGS}`);
    expect(lines).toContain("wrote .claude/skills/continuum-dev/references/host.md");
    expect(lines).toContain("wrote .claude/skills/continuum-plan/SKILL.md");
    expect(lines).toContain("wrote .claude/skills/continuum-implement/SKILL.md");
    const plainFiles = await snapshot(plain);
    const devFiles = await snapshot(dev);
    const extra = Object.keys(devFiles).filter((path) => !(path in plainFiles));
    expect(extra.sort()).toEqual([AGENT, SETTINGS].map((p) => p.split("/").join("/")).sort());
    for (const path of Object.keys(plainFiles)) expect(devFiles[path]).toBe(plainFiles[path]);
    expect(JSON.parse(await read(dev, SETTINGS))).toEqual({ hooks: { PreToolUse: [OUR_GROUP] } });
  });

  test("the installed agent has the exact line `tools: Read, Grep, Glob` (SPIKES gap 10)", async () => {
    const root = await repoWith();

    await install(root);

    const text = await read(root, AGENT);
    const frontmatter = text.split("\n---\n")[0]?.split("\n") ?? [];
    expect(frontmatter).toContain("tools: Read, Grep, Glob");
    expect(frontmatter.filter((line) => line.includes("tools"))).toHaveLength(1);
  });

  test("a second install changes nothing", async () => {
    // Arrange
    const root = await repoWith();
    await install(root);
    const before = await snapshot(root);

    // Act
    const again = await install(root);

    // Assert
    expect(again).toEqual({
      exitCode: 0,
      stdout: "nothing to install: already up to date\n",
      stderr: "",
    });
    expect(await snapshot(root)).toEqual(before);
  });

  test("keeps an existing user hook and every other key", async () => {
    // Arrange
    const user = {
      permissions: { allow: ["Bash(continuum *)"] },
      hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./x.sh" }] }] },
    };
    const root = await repoWith({ [SETTINGS]: JSON.stringify(user) });

    // Act
    const result = await install(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(await read(root, SETTINGS))).toEqual({
      ...user,
      hooks: { PreToolUse: [...user.hooks.PreToolUse, OUR_GROUP] },
    });
  });

  test("leaves a settings file that already runs our command byte for byte", async () => {
    const text = `{"hooks":{"PreToolUse":[{"matcher":"Edit","hooks":[{"type":"command","command":"${COMMAND}"}]}]}}`;
    const root = await repoWith({ [SETTINGS]: text });

    const result = await install(root);

    expect(result.stdout).not.toContain(SETTINGS);
    expect(await read(root, SETTINGS)).toBe(text);
  });

  test("never creates or changes .claude/settings.json", async () => {
    // Arrange
    const shared = '{"hooks":{}}';
    const root = await repoWith({ [SHARED_SETTINGS]: shared });
    const bare = await repoWith();

    // Act
    await install(root);
    await install(bare);

    // Assert
    expect(await read(root, SHARED_SETTINGS)).toBe(shared);
    expect(await readdir(pathOf(bare, ".claude"))).not.toContain("settings.json");
  });

  test("refuses a settings file that is not valid JSON: exit 3, nothing written", async () => {
    // Arrange
    const root = await repoWith({ [SETTINGS]: "{ broken" });

    // Act
    const result = await install(root, { role: "dev", json: true });

    // Assert
    expect(result.exitCode).toBe(3);
    const envelope = JSON.parse(result.stdout || result.stderr) as {
      errors: { rule: string; message: string }[];
    };
    expect(envelope.errors[0]?.rule).toBe("install/user-content");
    expect(envelope.errors[0]?.message).toContain(SETTINGS);
    expect(envelope.errors[0]?.message).toContain("not a valid JSON object");
    expect(await readdir(pathOf(root, ".claude"))).toEqual(["settings.local.json"]);
    expect(await read(root, SETTINGS)).toBe("{ broken");
  });

  test("refuses a reviewer agent file the user wrote: exit 3, nothing written", async () => {
    const root = await repoWith({ [AGENT]: "---\nname: mine\n---\n" });

    const result = await install(root);

    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain(AGENT);
    expect(await read(root, AGENT)).toBe("---\nname: mine\n---\n");
    expect(await readdir(pathOf(root, ".claude"))).toEqual(["agents"]);
  });

  test("refuses a symlinked settings file: exit 3, the link target untouched", async () => {
    // Arrange
    const root = await repoWith();
    const elsewhere = await repos.create({ "s.json": "{}" });
    await mkdir(pathOf(root, ".claude"));
    await symlink(join(elsewhere, "s.json"), pathOf(root, SETTINGS));

    // Act
    const result = await install(root, { role: "dev", json: true });

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stdout + result.stderr).toContain("usage/unsafe-path");
    expect(await readFile(join(elsewhere, "s.json"), "utf8")).toBe("{}");
    expect((await lstat(pathOf(root, SETTINGS))).isSymbolicLink()).toBe(true);
  });

  test.each([".claude", ".claude/agents"])(
    "refuses a symlinked %s folder: exit 3, nothing written there",
    async (folder) => {
      // Arrange
      const root = await repoWith();
      const elsewhere = await repos.create();
      if (folder !== ".claude") await mkdir(pathOf(root, ".claude"));
      await symlink(elsewhere, pathOf(root, folder));
      const before = await readdir(elsewhere);

      // Act
      const result = await install(root, { role: "dev", json: true });

      // Assert
      expect(result.exitCode).toBe(3);
      expect(result.stdout + result.stderr).toContain("usage/unsafe-path");
      expect(await readdir(elsewhere)).toEqual(before);
    },
  );

  test("the CLI accepts --role dev and refuses any other Role", async () => {
    // Arrange
    const root = await repoWith();
    const ok = captureOutput(root);
    const bad = captureOutput(root);

    // Act
    const okCode = await run(["install", "claude-code", "--role", "dev"], ok.context);
    const badCode = await run(["install", "claude-code", "--role", "ba"], bad.context);

    // Assert
    expect(okCode).toBe(0);
    expect(JSON.parse(await read(root, SETTINGS))).toEqual({ hooks: { PreToolUse: [OUR_GROUP] } });
    expect(badCode).not.toBe(0);
    expect(bad.stderr()).toMatch(/--role/);
  });
});

describe("install without --role and install kiro stay as they were", () => {
  test("without --role no agent and no settings file are written", async () => {
    const root = await repoWith();

    await install(root, {});

    expect(await readdir(pathOf(root, ".claude"))).toEqual(["skills"]);
  });

  test("an existing broken settings file does not stop a plain install", async () => {
    const root = await repoWith({ [SETTINGS]: "{ broken" });

    const result = await install(root, {});

    expect(result.exitCode).toBe(0);
    expect(await read(root, SETTINGS)).toBe("{ broken");
  });

  test("install kiro gets the DEV skills and its own host file, and no hook or agent", async () => {
    // Arrange
    const root = await repoWith();
    const io = captureOutput(root);

    // Act
    const exitCode = await runInstallKiro(
      {},
      io.context,
      fixtureSkills(),
      fixtureHostFiles("kiro"),
    );

    // Assert
    expect(exitCode).toBe(0);
    const kiroHost = await read(root, `.kiro/skills/${DEV_HOST}`);
    expect(kiroHost).toBe(fixtureHostFiles("kiro")[DEV_HOST]);
    expect(io.stdout()).toContain("wrote .kiro/skills/continuum-plan/SKILL.md");
    expect(io.stdout()).toContain("wrote .kiro/skills/continuum-implement/SKILL.md");
    expect(await readdir(root)).not.toContain(".claude");
    expect(await readdir(pathOf(root, ".kiro"))).toEqual(["skills"]);
  });
});

describe("the DEV host files", () => {
  const claude = fixtureHostFiles("claude-code")[DEV_HOST] ?? "";
  const kiro = fixtureHostFiles("kiro")[DEV_HOST] ?? "";

  test("Claude Code starts the reviewer as the continuum-gate-reviewer subagent", () => {
    expect(claude).toContain("## Fresh-context reviewer");
    expect(claude).toContain("continuum-gate-reviewer");
  });

  test("Kiro falls back to a fresh reading in the same session and has no hook", () => {
    expect(kiro).toContain("## Fresh-context reviewer");
    expect(kiro).not.toContain("continuum-gate-reviewer");
    expect(kiro).toMatch(/same session/);
    expect(kiro).toMatch(/no hook/i);
  });

  test.each([
    ["claude-code", claude],
    ["kiro", kiro],
  ])("%s covers login and sandbox failures for fetch, push and gh", (_host, text) => {
    expect(text).toMatch(/^## Login/m);
    for (const word of ["fetch", "push", "gh pr create", "gh api user"]) {
      expect(text).toContain(word);
    }
  });
});
