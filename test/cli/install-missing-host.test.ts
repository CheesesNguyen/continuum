import { readdir } from "node:fs/promises";
import { afterEach, describe, expect, test, vi } from "vitest";
import { runInstall } from "../../src/cli/commands/install.ts";
import { captureOutput } from "../helpers/capture.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// A stale embedded module without the claude-code host files is a build defect: install must
// fail, never write a SKILL.md that links a host.md it did not install (W1 review L3).
vi.mock("../../src/embedded/skills.generated.ts", () => ({
  SKILLS: { "aaa/SKILL.md": "---\nname: aaa\n---\n" },
  HOST_FILES: {},
}));

const repos = tempRepos();
afterEach(repos.cleanup);

describe("continuum install claude-code with no embedded claude-code host files", () => {
  test("a missing claude-code entry in HOST_FILES is an internal error, not a silent skip", async () => {
    // Arrange: the map above has no "claude-code" key (W1 review L3).
    const root = await repos.create({
      ".continuum/config.yaml": "schemaVersion: 1\nlanguage: en\n",
    });
    const io = captureOutput(root);

    // Act
    const run = runInstall({ json: true }, io.context, { "aaa/SKILL.md": "---\nname: aaa\n---\n" });

    // Assert
    await expect(run).rejects.toThrow(/no embedded host files for claude-code/);
    expect(await readdir(root)).toEqual([".continuum"]);
  });
});
