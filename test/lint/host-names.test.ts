import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// Host-name guard (Phase 3, P3-08, SC4): the shared core stays host-blind. No file in `src/`
// may name a host folder or file (`.claude`, `.kiro`, `CLAUDE.md`, `Claude Code`, `kiro`), comments included,
// except the Adapters and the wiring the plan lists.

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));

const HOST_NAME = /\.claude|\.kiro|claude\.md|claude code|kiro/i;

/** Paths under `src/` (with `/`) that may name a host: a trailing `/` allows a folder. */
const ALLOWED = [
  "adapters/",
  "cli/commands/install.ts",
  "cli/commands/export-kiro-spec.ts",
  "cli/main.ts",
  "io/install-write.ts",
  "io/spec-write.ts",
  "embedded/",
] as const;

const isAllowed = (path: string): boolean =>
  ALLOWED.some((allowed) => (allowed.endsWith("/") ? path.startsWith(allowed) : path === allowed));

async function sourceFiles(): Promise<string[]> {
  const entries = await readdir(SRC, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(SRC.length).split("\\").join("/"))
    .sort();
}

/** `path:line: text` for every line of `text` that names a host. */
function hits(path: string, text: string): string[] {
  return text
    .split("\n")
    .flatMap((line, index) =>
      HOST_NAME.test(line) ? [`${path}:${String(index + 1)}: ${line}`] : [],
    );
}

describe("host-name guard", () => {
  test("no file outside the Adapters and their wiring names a host", async () => {
    // Arrange
    const files = (await sourceFiles()).filter((path) => !isAllowed(path));

    // Act
    const found = await Promise.all(
      files.map(async (path) => hits(path, await readFile(join(SRC, path), "utf8"))),
    );

    // Assert
    expect(files.length).toBeGreaterThan(0);
    expect(found.flat()).toEqual([]);
  });

  test.each([
    ["// see .claude/skills", true],
    ["const dir = '.kiro/specs';", true],
    ["// edits CLAUDE.md", true],
    ["/* Kiro reads this */", true],
    ["// any host agent", false],
    ["// Claude Code is a Host Agent", true],
    ["// a Host Agent sandbox", false],
  ])("the pattern flags %j: %s", (line, flagged) => {
    expect(hits("x.ts", line).length > 0).toBe(flagged);
  });

  test.each([
    ["adapters/kiro/install-plan.ts", true],
    ["adapters/shared/skill-install.ts", true],
    ["embedded/skills.generated.ts", true],
    ["cli/main.ts", true],
    ["cli/commands/install.ts", true],
    ["cli/commands/status.ts", false],
    ["io/state.ts", false],
    ["workflow/ba-steps.ts", false],
  ])("%s is allowed: %s", (path, allowed) => {
    expect(isAllowed(path)).toBe(allowed);
  });
});
