import { readdir } from "node:fs/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// A bad embedded skill map is a build defect: the CLI must fail with exit 4 and write nothing.
vi.mock("../../src/embedded/skills.generated.ts", () => ({
  SKILLS: {
    "aaa/SKILL.md": "---\nname: aaa\n---\n",
    "continuum-ba/../../evil.md": "x",
  },
  HOST_FILES: { "claude-code": {} },
}));

const repos = tempRepos();
afterEach(repos.cleanup);

describe("continuum install claude-code with a bad embedded skill map", () => {
  test("exits 4 with internal/error under --json and writes nothing", async () => {
    // Arrange
    const root = await repos.create({
      ".continuum/config.yaml": "schemaVersion: 1\nlanguage: en\n",
    });
    const io = captureOutput(root);

    // Act
    const exitCode = await run(["install", "claude-code", "--json"], io.context);

    // Assert
    const envelope = JSON.parse(io.stdout()) as {
      ok: boolean;
      errors: { rule: string; message: string }[];
    };
    expect(exitCode).toBe(4);
    expect(envelope.ok).toBe(false);
    expect(envelope.errors[0]?.rule).toBe("internal/error");
    expect(envelope.errors[0]?.message).toContain("invalid embedded skill path");
    expect(await readdir(root)).toEqual([".continuum"]);
  });
});
