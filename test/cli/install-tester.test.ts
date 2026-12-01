import { lstat, mkdir, readFile, readdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { runInstall, runInstallKiro } from "../../src/cli/commands/install.ts";
import { run } from "../../src/cli/main.ts";
import { fixtureHostFiles, fixtureSkills } from "../adapters/fixture-skills.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// P6-15: `install claude-code --role tester` adds one PreToolUse read hook entry to
// `.claude/settings.local.json`, never the DEV pre-edit hook, never `.claude/settings.json`.

const repos = tempRepos();
afterEach(repos.cleanup);

const EN_CONFIG = "schemaVersion: 1\nlanguage: en\n";
const SETTINGS = ".claude/settings.local.json";
const SHARED_SETTINGS = ".claude/settings.json";
const TESTER_HOST = "continuum-tester/references/host.md";
const READ_COMMAND = "continuum hook pre-read --host claude-code";
const EDIT_COMMAND = "continuum hook pre-edit --host claude-code";
const READ_GROUP = {
  matcher: "Read|Grep|Glob|NotebookRead",
  hooks: [{ type: "command", command: READ_COMMAND }],
};
const EDIT_GROUP = {
  matcher: "Edit|Write|MultiEdit|NotebookEdit",
  hooks: [{ type: "command", command: EDIT_COMMAND }],
};

type Role = "dev" | "tester";

const pathOf = (root: string, relative: string) => join(root, ...relative.split("/"));
const read = (root: string, relative: string) => readFile(pathOf(root, relative), "utf8");

async function install(
  root: string,
  options: { json?: boolean; role?: Role } = { role: "tester" },
) {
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

describe("continuum install claude-code --role tester", () => {
  test("golden: the plain install plus exactly the settings file with the read hook", async () => {
    // Arrange
    const plain = await repoWith();
    const tester = await repoWith();
    await install(plain, {});

    // Act
    const result = await install(tester);

    // Assert
    expect(result).toMatchObject({ exitCode: 0, stderr: "" });
    const plainResult = await install(await repoWith(), {});
    const plainLines = plainResult.stdout.split("\n").filter(Boolean);
    const lines = result.stdout.split("\n").filter(Boolean);
    expect(lines.filter((line) => !plainLines.includes(line))).toEqual([`wrote ${SETTINGS}`]);
    expect(lines).toContain(`wrote .claude/skills/${TESTER_HOST}`);
    const plainFiles = await snapshot(plain);
    const testerFiles = await snapshot(tester);
    expect(Object.keys(testerFiles).filter((path) => !(path in plainFiles))).toEqual([SETTINGS]);
    for (const path of Object.keys(plainFiles)) expect(testerFiles[path]).toBe(plainFiles[path]);
    expect(await read(tester, SETTINGS)).toBe(
      `${JSON.stringify({ hooks: { PreToolUse: [READ_GROUP] } }, null, 2)}\n`,
    );
  });

  test("never adds the DEV pre-edit hook or the Gate reviewer agent", async () => {
    const root = await repoWith();

    await install(root);

    expect(await read(root, SETTINGS)).not.toContain(EDIT_COMMAND);
    expect(await readdir(pathOf(root, ".claude"))).toEqual(["settings.local.json", "skills"]);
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

  test("keeps an existing user hook, the DEV hook and every other key", async () => {
    // Arrange
    const user = {
      permissions: { allow: ["Bash(continuum *)"] },
      hooks: {
        PreToolUse: [
          { matcher: "Bash", hooks: [{ type: "command", command: "./x.sh" }] },
          EDIT_GROUP,
        ],
      },
    };
    const root = await repoWith({ [SETTINGS]: JSON.stringify(user) });

    // Act
    const result = await install(root);

    // Assert
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(await read(root, SETTINGS))).toEqual({
      ...user,
      hooks: { PreToolUse: [...user.hooks.PreToolUse, READ_GROUP] },
    });
  });

  test("leaves a settings file that already runs the read command byte for byte", async () => {
    const text = `{"hooks":{"PreToolUse":[{"matcher":"Read","hooks":[{"type":"command","command":"${READ_COMMAND}"}]}]}}`;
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
    const result = await install(root, { role: "tester", json: true });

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

  test("refuses a symlinked settings file: exit 3, the link target untouched", async () => {
    // Arrange
    const root = await repoWith();
    const elsewhere = await repos.create({ "s.json": "{}" });
    await mkdir(pathOf(root, ".claude"));
    await symlink(join(elsewhere, "s.json"), pathOf(root, SETTINGS));

    // Act
    const result = await install(root, { role: "tester", json: true });

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stdout + result.stderr).toContain("usage/unsafe-path");
    expect(await readFile(join(elsewhere, "s.json"), "utf8")).toBe("{}");
    expect((await lstat(pathOf(root, SETTINGS))).isSymbolicLink()).toBe(true);
  });

  test("refuses a symlinked .claude folder: exit 3, nothing written there", async () => {
    // Arrange
    const root = await repoWith();
    const elsewhere = await repos.create();
    await symlink(elsewhere, pathOf(root, ".claude"));
    const before = await readdir(elsewhere);

    // Act
    const result = await install(root, { role: "tester", json: true });

    // Assert
    expect(result.exitCode).toBe(3);
    expect(result.stdout + result.stderr).toContain("usage/unsafe-path");
    expect(await readdir(elsewhere)).toEqual(before);
  });

  test("the CLI accepts --role tester", async () => {
    // Arrange
    const root = await repoWith();
    const io = captureOutput(root);

    // Act
    const code = await run(["install", "claude-code", "--role", "tester"], io.context);

    // Assert
    expect(code).toBe(0);
    expect(JSON.parse(await read(root, SETTINGS))).toEqual({ hooks: { PreToolUse: [READ_GROUP] } });
  });

  test("--role dev then --role tester leaves both hooks, each once", async () => {
    // Arrange
    const root = await repoWith();
    await install(root, { role: "dev" });

    // Act
    await install(root, { role: "tester" });
    await install(root, { role: "dev" });

    // Assert
    expect(JSON.parse(await read(root, SETTINGS))).toEqual({
      hooks: { PreToolUse: [EDIT_GROUP, READ_GROUP] },
    });
  });
});

describe("install kiro and the Tester", () => {
  test("gets the Tester skills and its own host file, and no hook", async () => {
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
    expect(await read(root, `.kiro/skills/${TESTER_HOST}`)).toBe(
      fixtureHostFiles("kiro")[TESTER_HOST],
    );
    expect(io.stdout()).toContain("wrote .kiro/skills/continuum-tester/SKILL.md");
    expect(io.stdout()).toContain("wrote .kiro/skills/continuum-test-design/SKILL.md");
    expect(io.stdout()).toContain("wrote .kiro/skills/continuum-test-automate/SKILL.md");
    expect(await readdir(root)).not.toContain(".claude");
    expect(await readdir(pathOf(root, ".kiro"))).toEqual(["skills"]);
  });
});

describe("the Tester host files", () => {
  const claude = fixtureHostFiles("claude-code")[TESTER_HOST] ?? "";
  const kiro = fixtureHostFiles("kiro")[TESTER_HOST] ?? "";

  test("Claude Code explains the read hook, its Bash limit and how to start the session", () => {
    expect(claude).toContain("## The read hook");
    expect(claude).toContain(READ_COMMAND);
    expect(claude).toContain("--role tester");
    expect(claude).toMatch(/does not see shell reads/);
    expect(claude).toContain("## Starting the Tester session");
  });

  test("Kiro has no hook, keeps the rule in the skill only and says it is untested", () => {
    expect(kiro).toMatch(/no hook/i);
    expect(kiro).not.toContain("pre-read");
    expect(kiro).toMatch(/without a live Kiro run/);
  });

  test.each([
    ["claude-code", claude],
    ["kiro", kiro],
  ])("%s covers login failures for fetch, push and gh, on tester/<feature>", (_host, text) => {
    expect(text).toMatch(/^## Login/m);
    for (const word of ["fetch", "push", "gh pr view", "gh pr create", "gh api user"]) {
      expect(text).toContain(word);
    }
    expect(text).toContain("tester/<feature>");
  });
});
