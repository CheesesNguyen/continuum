import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parseHookInput, READ_TOOLS } from "../../src/adapters/claude-code/hook-input.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { devRepoFiles } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum hook pre-read --host claude-code` (P6-11): recorded Claude Code hook JSON in,
// exit 2 outside the Tester's allowlist, 0 inside it, 0 with a warning on bad input.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

async function hook(root: string, input: unknown, hostArgs: readonly string[] = []) {
  const io = captureOutput(root);
  const text = typeof input === "string" ? input : JSON.stringify(input);
  const context = { ...io.context, readStdin: () => Promise.resolve(text) };
  const exitCode = await run(["hook", "pre-read", "--host", "claude-code", ...hostArgs], context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const input = (tool: string, toolInput: Record<string, unknown>, cwd?: string) => ({
  session_id: "s1",
  hook_event_name: "PreToolUse",
  tool_name: tool,
  tool_input: toolInput,
  ...(cwd === undefined ? {} : { cwd }),
});

const TOOLS: readonly (readonly [string, string])[] = [
  ["Read", "file_path"],
  ["Grep", "path"],
  ["Glob", "path"],
  ["NotebookRead", "notebook_path"],
];

async function repo() {
  const root = await repos.create(await devRepoFiles());
  await mkdir(join(root, "src"), { recursive: true });
  await writeFile(join(root, "src/x.ts"), "export const x = 1;\n");
  await writeFile(join(root, "README.md"), "# demo\n");
  await mkdir(join(root, "tests/continuum"), { recursive: true });
  return root;
}

describe("hook pre-read", () => {
  test.each(TOOLS)("%s of source code exits 2", async (tool, field) => {
    const root = await repo();

    const result = await hook(root, input(tool, { [field]: join(root, "src/x.ts") }, root));

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("hook/read-outside");
  });

  test.each(TOOLS)("%s inside the allowlist exits 0", async (tool, field) => {
    const root = await repo();

    for (const path of [".continuum/config.yaml", "tests/continuum/a.test.ts", "README.md"]) {
      const result = await hook(root, input(tool, { [field]: join(root, path) }, root));
      expect(result, path).toEqual({ exitCode: 0, stdout: "", stderr: "" });
    }
  });

  test("the installed skill files under .claude/skills/ exit 0, the rest of .claude/ exits 2", async () => {
    const root = await repo();
    await mkdir(join(root, ".claude/skills/continuum-tester/references"), { recursive: true });
    await writeFile(join(root, ".claude/skills/continuum-tester/references/steps.md"), "# s\n");
    await symlink(join(root, "src"), join(root, ".claude/skills/lk"));

    const ok = await hook(
      root,
      input("Read", { file_path: ".claude/skills/continuum-tester/references/steps.md" }, root),
    );
    const outside = await hook(root, input("Read", { file_path: ".claude/agents/x.md" }, root));
    const linked = await hook(root, input("Read", { file_path: ".claude/skills/lk/x.ts" }, root));

    expect([ok.exitCode, outside.exitCode, linked.exitCode]).toEqual([0, 2, 2]);
  });

  test("a relative path is resolved against the session cwd", async () => {
    const root = await repo();

    const ok = await hook(root, input("Read", { file_path: "README.md" }, root));
    const bad = await hook(root, input("Read", { file_path: "src/x.ts" }, root));

    expect([ok.exitCode, bad.exitCode]).toEqual([0, 2]);
  });

  test("Grep and Glob with no path exit 2", async () => {
    const root = await repo();

    for (const tool of ["Grep", "Glob"]) {
      const result = await hook(root, input(tool, { pattern: "x" }, root));
      expect(result.exitCode, tool).toBe(2);
      expect(result.stderr).toContain("hook/read-outside");
    }
  });

  test("Read with no known path field warns and goes ahead", async () => {
    const root = await repo();

    const result = await hook(root, input("Read", { other: 1 }, root));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("hook pre-read");
  });

  test("a top-level folder, the repo root and a folded top-level folder exit 2", async () => {
    const root = await repo();

    for (const path of [root, "src", "SRC/x.ts", "./src/../src/x.ts"]) {
      const result = await hook(root, input("Read", { file_path: path }, root));
      expect(result.exitCode, path).toBe(2);
    }
  });

  test("`..` out of the Tester folder into src exits 2", async () => {
    const root = await repo();

    const result = await hook(
      root,
      input("Read", { file_path: "tests/continuum/../../src/x.ts" }, root),
    );

    expect(result.exitCode).toBe(2);
  });

  test("a symlink in the allowlist that points into src exits 2", async () => {
    const root = await repo();
    await symlink(join(root, "src"), join(root, "tests/continuum/lk"));
    await symlink(join(root, "src/x.ts"), join(root, "top.ts"));

    for (const path of ["tests/continuum/lk/x.ts", "top.ts", "tests/continuum/lk/../src/x.ts"]) {
      const result = await hook(root, input("Read", { file_path: path }, root));
      expect(result.exitCode, path).toBe(2);
    }
  });

  test("a symlink then `..` that lands in src exits 2", async () => {
    const root = await repo();
    await symlink(join(root, "src/sub"), join(root, "tests/continuum/lk2")).catch(() => undefined);
    await mkdir(join(root, "src/sub"), { recursive: true });
    await symlink(join(root, "src/sub"), join(root, "tests/continuum/lk3"));

    const result = await hook(
      root,
      input("Read", { file_path: "tests/continuum/lk3/../x.ts" }, root),
    );

    expect(result.exitCode).toBe(2);
  });

  test("a repo reached through a symlinked root still refuses src", async () => {
    const root = await repo();
    const alias = `${root}-alias`;
    await symlink(root, alias);

    const result = await hook(root, input("Read", { file_path: join(alias, "src/x.ts") }, alias));

    expect(result.exitCode).toBe(2);
  });

  test("a backslash path is refused", async () => {
    const root = await repo();

    const result = await hook(root, input("Read", { file_path: "tests\\continuum\\a.ts" }, root));

    expect(result.exitCode).toBe(2);
  });

  test("a path outside the repo is allowed", async () => {
    const root = await repo();

    const result = await hook(root, input("Read", { file_path: "/etc/hostname" }, root));

    expect(result.exitCode).toBe(0);
  });

  test("the folder comes from config dev.testerTests.dir", async () => {
    const root = await repos.create(
      await devRepoFiles({
        extra: {
          ".continuum/config.yaml":
            "schemaVersion: 1\nlanguage: vi\ndev:\n  testerTests:\n    dir: qa/\n    testers: [minh-le]\n",
        },
      }),
    );

    const inside = await hook(root, input("Read", { file_path: "qa/a.ts" }, root));
    const outside = await hook(root, input("Read", { file_path: "tests/continuum/a.ts" }, root));

    expect([inside.exitCode, outside.exitCode]).toEqual([0, 2]);
  });

  test("unparseable input exits 0 with a warning", async () => {
    const root = await repo();

    const result = await hook(root, "not json");

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("hook pre-read");
    expect(result.stderr).toContain("the read goes ahead");
  });

  test("input over 1 MiB exits 0 with a warning", async () => {
    const root = await repo();

    const result = await hook(root, "x".repeat(1024 * 1024 + 1));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("1 MiB");
  });

  test("an edit tool is ignored silently", async () => {
    const root = await repo();

    const result = await hook(root, input("Edit", { file_path: join(root, "src/x.ts") }, root));

    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  });

  test("outside any repo exits 0 with a warning", async () => {
    const io = captureOutput("/");
    const context = {
      ...io.context,
      readStdin: () => Promise.resolve(JSON.stringify(input("Read", { file_path: "/tmp/a" }, "/"))),
    };

    const exitCode = await run(["hook", "pre-read", "--host", "claude-code"], context);

    expect(exitCode).toBe(0);
    expect(io.stderr()).toContain("no .continuum/ folder");
  });

  test("a stdin read failure exits 0 with a warning", async () => {
    const root = await repo();
    const io = captureOutput(root);
    const context = { ...io.context, readStdin: () => Promise.reject(new Error("boom")) };

    const exitCode = await run(["hook", "pre-read", "--host", "claude-code"], context);

    expect(exitCode).toBe(0);
    expect(io.stderr()).toContain("boom");
  });

  test("an invalid config warns and uses the default folder", async () => {
    const root = await repos.create({
      ...(await devRepoFiles()),
      ".continuum/config.yaml": "schemaVersion: [\n",
    });

    const result = await hook(root, input("Read", { file_path: "tests/continuum/a.ts" }, root));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("config.yaml is invalid");
  });
});

describe("parseHookInput for read tools", () => {
  test("a read tool is parsed with READ_TOOLS and ignored by default", () => {
    const text = JSON.stringify(input("Grep", { path: "a" }));

    expect(parseHookInput(text, READ_TOOLS)).toMatchObject({ kind: "edit", paths: ["a"] });
    expect(parseHookInput(text)).toEqual({ kind: "other-tool", tool: "Grep" });
  });
});
