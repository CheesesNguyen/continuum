import { mkdir, symlink } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parseHookInput } from "../../src/adapters/claude-code/hook-input.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { devRepoFiles } from "../helpers/dev-fixture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// `continuum hook pre-edit --host claude-code` (P5-12, SC4): recorded Claude Code hook JSON in,
// exit 2 inside the Tester tests folder, 0 elsewhere, 0 with a warning on bad input.

const repos = tempRepos();
afterEach(async () => {
  await repos.cleanup();
});

async function hook(root: string, input: unknown) {
  const io = captureOutput(root);
  const text = typeof input === "string" ? input : JSON.stringify(input);
  const context = { ...io.context, readStdin: () => Promise.resolve(text) };
  const exitCode = await run(["hook", "pre-edit", "--host", "claude-code"], context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

const input = (tool: string, toolInput: Record<string, unknown>, cwd?: string) => ({
  session_id: "s1",
  hook_event_name: "PreToolUse",
  tool_name: tool,
  tool_input: toolInput,
  ...(cwd === undefined ? {} : { cwd }),
});

const CASES: readonly (readonly [string, string])[] = [
  ["Edit", "file_path"],
  ["Write", "file_path"],
  ["MultiEdit", "file_path"],
  ["NotebookEdit", "notebook_path"],
];

describe("hook pre-edit", () => {
  test.each(CASES)("%s inside the Tester folder exits 2", async (tool, field) => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(
      root,
      input(tool, { [field]: join(root, "tests/continuum/a.test.ts") }, root),
    );

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("hook/tester-test-protected");
    expect(result.stderr).toContain("tests/continuum/a.test.ts");
  });

  test.each(CASES)("%s outside the Tester folder exits 0", async (tool, field) => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(root, input(tool, { [field]: join(root, "src/a.ts") }, root));

    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  });

  test("a relative path, folded case and dot segments are protected", async () => {
    const root = await repos.create(await devRepoFiles());

    for (const path of [
      "tests/continuum/x.ts",
      "TESTS/Continuum/x.ts",
      "src/../tests/continuum/x.ts",
    ]) {
      const result = await hook(root, input("Edit", { file_path: path }, root));
      expect(result.exitCode, path).toBe(2);
    }
  });

  test("a feature's test-spec.yaml, test-runs/ and defects/ are protected", async () => {
    const root = await repos.create(await devRepoFiles());
    const base = ".continuum/features/password-reset";

    for (const path of [
      `${base}/test-spec.yaml`,
      `${base}/test-runs/TR-1.yaml`,
      `${base}/defects/DEF-1.yaml`,
      `${join(root, base)}/defects/DEF-1.yaml`,
      `.CONTINUUM/features/password-reset/DEFECTS/x.yaml`,
    ]) {
      const result = await hook(root, input("Write", { file_path: path }, root));
      expect(result.exitCode, path).toBe(2);
      expect(result.stderr, path).toContain("hook/tester-test-protected");
    }
  });

  test("other files in a feature folder are not protected", async () => {
    const root = await repos.create(await devRepoFiles());
    const base = ".continuum/features/password-reset";

    for (const path of [`${base}/state/dev.yaml`, `${base}/test-spec.yaml.bak`]) {
      const result = await hook(root, input("Write", { file_path: path }, root));
      expect(result.exitCode, path).toBe(0);
    }
  });

  test("a backslash path is normalised and protected", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(root, input("Write", { file_path: "tests\\continuum\\x.ts" }, root));

    expect(result.exitCode).toBe(2);
  });

  test("a path outside the repo is allowed", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(
      root,
      input("Edit", { file_path: "/tmp/elsewhere/tests/continuum/x.ts" }, root),
    );

    expect(result.exitCode).toBe(0);
  });

  test("every plausible path field is checked", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(
      root,
      input("MultiEdit", { file_path: "src/ok.ts", path: "tests/continuum/x.ts" }, root),
    );

    expect(result.exitCode).toBe(2);
  });

  test("a parent that is a symlink into the Tester folder exits 2", async () => {
    const root = await repos.create(await devRepoFiles());
    await mkdir(join(root, "tests/continuum"), { recursive: true });
    await symlink(join(root, "tests/continuum"), join(root, "src-link"));

    const result = await hook(
      root,
      input("Write", { file_path: join(root, "src-link/new.test.ts") }, root),
    );

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("symlink");
  });

  test("a symlink then `..` that lands in the Tester folder exits 2", async () => {
    const root = await repos.create(await devRepoFiles());
    await mkdir(join(root, "tests/continuum/sub"), { recursive: true });
    await mkdir(join(root, "src"), { recursive: true });
    await symlink(join(root, "tests/continuum/sub"), join(root, "src/lk"));

    // The OS resolves `src/lk/..` to tests/continuum; a text-only `..` makes it src/x.ts.
    const detour = `/usr/..${root}/src/lk/../x.ts`; // the root not written as the root text
    for (const path of ["src/lk/../x.ts", `${root}/src/lk/../x.ts`, detour]) {
      const result = await hook(root, input("Write", { file_path: path }, root));
      expect(result.exitCode).toBe(2);
    }
  });

  test("a symlink anywhere under the repo is refused even when it points elsewhere", async () => {
    const root = await repos.create(await devRepoFiles());
    await mkdir(join(root, "tests"), { recursive: true });
    await symlink("/tmp", join(root, "tests/continuum"));

    const result = await hook(root, input("Write", { file_path: "tests/continuum/x.ts" }, root));

    expect(result.exitCode).toBe(2);
  });

  test("a repo reached through a symlinked root still protects the folder", async () => {
    const root = await repos.create(await devRepoFiles());
    const holder = await repos.create({});
    const alias = join(holder, "alias");
    await symlink(root, alias);

    const result = await hook(
      root,
      input("Edit", { file_path: join(alias, "tests/continuum/x.ts") }, alias),
    );

    expect(result.exitCode).toBe(2);
  });

  test("the folder comes from config dev.testerTests.dir", async () => {
    const files = await devRepoFiles({
      extra: {
        ".continuum/config.yaml":
          "schemaVersion: 1\nlanguage: vi\ndev:\n  testerTests:\n    dir: qa/\n    testers: [minh-le]\n",
      },
    });
    const root = await repos.create(files);

    const inside = await hook(root, input("Edit", { file_path: "qa/a.ts" }, root));
    const outside = await hook(root, input("Edit", { file_path: "tests/continuum/a.ts" }, root));

    expect([inside.exitCode, outside.exitCode]).toEqual([2, 0]);
  });

  test("an invalid config warns and falls back to the default folder", async () => {
    const root = await repos.create(
      await devRepoFiles({ extra: { ".continuum/config.yaml": "nonsense: [\n" } }),
    );

    const result = await hook(root, input("Edit", { file_path: "tests/continuum/a.ts" }, root));

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("config.yaml is invalid");
  });

  test.each(["", "not json", "[1]", '{"tool_name": 5}', '{"tool_name":"Edit"}'])(
    "unparseable input %j exits 0 with a warning",
    async (text) => {
      const root = await repos.create(await devRepoFiles());

      const result = await hook(root, text);

      expect(result.exitCode).toBe(0);
      expect(result.stderr).toContain("hook pre-edit");
      expect(result.stderr).toContain("verify is authoritative");
    },
  );

  test("an edit tool with no known path field warns and goes ahead", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(root, input("NotebookEdit", { cell_id: "c1" }, root));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("no path field");
  });

  test("another tool is ignored silently", async () => {
    const root = await repos.create(await devRepoFiles());

    const result = await hook(root, input("Bash", { command: "ls" }, root));

    expect(result).toEqual({ exitCode: 0, stdout: "", stderr: "" });
  });

  test("input over 1 MiB exits 0 with a warning", async () => {
    const root = await repos.create(await devRepoFiles());
    const big = JSON.stringify(
      input("Write", { file_path: "tests/continuum/a.ts", content: "x".repeat(1024 * 1024) }, root),
    );

    const result = await hook(root, big);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("1 MiB");
  });

  test("outside any repo exits 0 with a warning", async () => {
    const root = await repos.create({});

    const result = await hook(root, input("Edit", { file_path: "tests/continuum/a.ts" }, root));

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("no .continuum/");
  });

  test("a stdin read failure exits 0 with a warning", async () => {
    const root = await repos.create(await devRepoFiles());
    const io = captureOutput(root);
    const context = { ...io.context, readStdin: () => Promise.reject(new Error("boom")) };

    const exitCode = await run(["hook", "pre-edit", "--host", "claude-code"], context);

    expect(exitCode).toBe(0);
    expect(io.stderr()).toContain("boom");
  });
});

describe("parseHookInput", () => {
  test("keeps the session cwd and de-duplicates paths", () => {
    const parsed = parseHookInput(
      JSON.stringify(input("Edit", { file_path: "a", path: "a" }, "/w")),
    );

    expect(parsed).toEqual({ kind: "edit", tool: "Edit", paths: ["a"], cwd: "/w" });
  });

  test("a non-object tool_input is invalid", () => {
    const parsed = parseHookInput('{"tool_name":"Write","tool_input":"x"}');

    expect(parsed.kind).toBe("invalid");
  });
});
