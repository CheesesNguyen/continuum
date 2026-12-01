import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, test } from "vitest";

// Lints in-memory code as if it lived at a given path, to prove the boundary rules in
// eslint.config.js fire (and do not over-fire). No fixture files are written into src/, so the
// virtual paths are linted without type information; the boundary rules do not need it.

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const LINT_TIMEOUT_MS = 30_000;
const BOUNDARY_RULES = new Set([
  "no-restricted-imports",
  "no-restricted-syntax",
  "no-restricted-globals",
  "no-restricted-properties",
]);

const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfig: tseslint.configs.disableTypeChecked as Linter.Config,
});

async function boundaryErrors(filePath: string, code: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  const messages = result?.messages ?? [];
  const fatal = messages.filter((m) => m.fatal === true);
  if (fatal.length > 0) {
    throw new Error(`ESLint could not parse ${filePath}: ${fatal[0]?.message ?? ""}`);
  }
  return messages.flatMap((m) =>
    m.ruleId !== null && BOUNDARY_RULES.has(m.ruleId) ? [m.ruleId] : [],
  );
}

const importOf = (specifier: string): string =>
  `import * as mod from "${specifier}";\nexport const used = mod;\n`;

describe("lint boundaries", { timeout: LINT_TIMEOUT_MS }, () => {
  test.each([
    ["src/schemas/x.ts", "../io/yaml.ts"],
    ["src/schemas/x.ts", "../ids/sequential.ts"],
    ["src/schemas/x.ts", "../version/hash.ts"],
    ["src/schemas/x.ts", "../cli/main.ts"],
    ["src/ids/x.ts", "node:fs"],
    ["src/ids/x.ts", "fs"],
    ["src/ids/x.ts", "../io/yaml.ts"],
    ["src/version/x.ts", "yaml"],
    ["src/io/x.ts", "../cli/main.ts"],
    ["src/workflow/x.ts", "node:fs"],
    ["src/workflow/x.ts", "yaml"],
    ["src/workflow/x.ts", "commander"],
    ["src/workflow/x.ts", "../io/state.ts"],
    ["src/workflow/x.ts", "../cli/main.ts"],
    ["src/workflow/x.ts", "node:child_process"],
    ["src/plan/x.ts", "node:fs/promises"],
    ["src/plan/x.ts", "yaml"],
    ["src/plan/x.ts", "../io/git-dir.ts"],
    ["src/plan/x.ts", "../cli/output.ts"],
    ["src/plan/x.ts", "node:child_process"],
    ["src/cli/x.ts", "node:child_process"],
    ["src/cli/x.ts", "node:http"],
    ["src/adapters/claude-code/x.ts", "../../io/atomic-write.ts"],
    ["src/adapters/claude-code/x.ts", "../../cli/main.ts"],
    ["src/adapters/claude-code/x.ts", "../../schemas/config.ts"],
    ["src/adapters/claude-code/x.ts", "../../gate/readiness.ts"],
    ["src/adapters/claude-code/x.ts", "../../version/hash.ts"],
    ["src/adapters/claude-code/x.ts", "../../diff/diff.ts"],
    ["src/adapters/claude-code/x.ts", "node:fs"],
    ["src/adapters/claude-code/x.ts", "yaml"],
    ["src/adapters/claude-code/x.ts", "../kiro/install-plan.ts"],
    ["src/adapters/claude-code/x.ts", "../shared/../kiro/install-plan.ts"],
    ["src/adapters/kiro/x.ts", "../shared/../../io/install-write.ts"],
    ["src/adapters/claude-code/x.ts", "../../adapters/kiro/install-plan.ts"],
    ["src/adapters/kiro/x.ts", "../claude-code/install-plan.ts"],
    ["src/adapters/kiro/x.ts", "../../io/install-write.ts"],
    ["src/adapters/kiro/x.ts", "../../schemas/contract-version.ts"],
    ["src/adapters/kiro/x.ts", "../../render/ears.ts"],
    ["src/adapters/shared/x.ts", "../claude-code/install-plan.ts"],
    ["src/adapters/shared/x.ts", "../kiro/install-plan.ts"],
    ["src/adapters/shared/x.ts", "../../io/atomic-write.ts"],
    ["src/adapters/shared/x.ts", "../../schemas/config.ts"],
    ["src/adapters/shared/x.ts", "../../render/ears.ts"],
    ["src/adapters/shared/x.ts", "../../cli/main.ts"],
    ["src/adapters/shared/x.ts", "node:fs"],
    ["src/adapters/kiro/spec-render.ts", "../../render/markdown.ts"],
    ["src/adapters/kiro/spec-render.ts", "../../io/yaml.ts"],
    ["src/adapters/kiro/spec-render.ts", "../../gate/readiness.ts"],
    ["src/adapters/kiro/spec-render.ts", "../claude-code/install-plan.ts"],
    ["src/adapters/kiro/spec-render.ts", "node:fs"],
    ["src/io/install-write.ts", "../adapters/claude-code/install-plan.ts"],
    ["src/io/install-write.ts", "../adapters/kiro/install-plan.ts"],
    ["src/embedded/x.ts", "../schemas/common.ts"],
    ["src/embedded/x.ts", "./other.ts"],
    ["src/embedded/x.ts", "node:fs"],
    ["src/export/labels.ts", "docx"],
    ["src/export/x.ts", "node:fs"],
    ["src/export/x.ts", "../io/export-write.ts"],
    ["src/cli/x.ts", "docx"],
    ["src/io/x.ts", "docx"],
  ])("%s may not import %s", async (filePath, specifier) => {
    // Act
    const errors = await boundaryErrors(filePath, importOf(specifier));

    // Assert
    expect(errors).toContain("no-restricted-imports");
  });

  test.each([
    ["src/schemas/x.ts", "./common.ts"],
    ["src/schemas/x.ts", "zod"],
    ["src/ids/x.ts", "node:crypto"],
    ["src/io/x.ts", "node:fs"],
    ["src/adapters/claude-code/x.ts", "../../embedded/skills.generated.ts"],
    ["src/adapters/claude-code/x.ts", "node:crypto"],
    ["src/export/docx.ts", "docx"],
    ["src/adapters/claude-code/x.ts", "../shared/skill-install.ts"],
    ["src/adapters/kiro/x.ts", "../shared/skill-install.ts"],
    ["src/adapters/kiro/x.ts", "../../embedded/skills.generated.ts"],
    ["src/adapters/shared/x.ts", "../../embedded/skills.generated.ts"],
    ["src/adapters/shared/x.ts", "node:crypto"],
    ["src/adapters/kiro/spec-render.ts", "../../render/ears.ts"],
    ["src/io/install-write.ts", "../adapters/shared/skill-install.ts"],
  ])("%s may import %s", async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, importOf(specifier));

    expect(errors).toEqual([]);
  });

  test("src/adapters/kiro/spec-render.ts may import schemas/ for types only (C1b)", async () => {
    // Arrange
    const filePath = "src/adapters/kiro/spec-render.ts";
    const typeOnly =
      'import type { X } from "../../schemas/contract-version.ts";\nexport type Y = X;\n';

    // Act
    const typeErrors = await boundaryErrors(filePath, typeOnly);
    const valueErrors = await boundaryErrors(
      filePath,
      importOf("../../schemas/contract-version.ts"),
    );

    // Assert
    expect(typeErrors).toEqual([]);
    expect(valueErrors).toContain("no-restricted-imports");
  });

  test.each([
    ["fetch(...)", 'export const r = fetch("https://example.invalid");\n', "no-restricted-globals"],
    [
      "globalThis.fetch",
      'export const r = globalThis.fetch("https://example.invalid");\n',
      "no-restricted-properties",
    ],
    ["Bun.version", "export const v: unknown = Bun.version;\n", "no-restricted-globals"],
  ])("src/cli may not use %s", async (_label, code, rule) => {
    const errors = await boundaryErrors("src/cli/x.ts", code);

    expect(errors).toContain(rule);
  });
});

describe("globalThis.Date is replaced only in src/export/docx.ts (W0-5)", () => {
  const assignment = "export function freeze(): void {\n  globalThis.Date = Date;\n}\n";

  test.each(["src/export/x.ts", "src/cli/x.ts", "src/io/x.ts", "src/gate/x.ts"])(
    "%s may not assign it",
    async (filePath) => {
      const errors = await boundaryErrors(filePath, assignment);

      expect(errors).toContain("no-restricted-syntax");
    },
  );

  test("src/export/docx.ts may", async () => {
    const errors = await boundaryErrors("src/export/docx.ts", assignment);

    expect(errors).not.toContain("no-restricted-syntax");
  });
});

/**
 * What `no-restricted-imports` cannot see (L7): dynamic `import("…")`, `require("…")`, a
 * process call by name, `fetch(` and the `Bun` global.
 */
const FORBIDDEN_IN_SRC =
  /child_process|\bspawn\(|\bexecFile\(|\bexecSync\(|\b(?:import|require)\(\s*["'`](?:node:)?(?:http|https|http2|net|tls|dgram|child_process|bun|undici)["'`]|\bfetch\(|\bBun\./;

describe("the src/ grep catches what lint cannot (L7)", () => {
  test.each([
    'const cp = await import("node:child_process");',
    "const http = require('http');",
    "const net = await import(`node:net`);",
    'const tls = require("node:tls");',
    "const r = fetch(url);",
    "const v = Bun.version;",
  ])("%s is caught", (line) => {
    expect(FORBIDDEN_IN_SRC.test(line)).toBe(true);
  });

  test.each(['import { join } from "node:path";', 'await import("./local.ts");', "prefetch(x)"])(
    "%s is not",
    (line) => {
      expect(FORBIDDEN_IN_SRC.test(line)).toBe(false);
    },
  );
});

describe("no process calls in src/ (ADR-0007)", () => {
  test("no file in src/ calls a process, the network or Bun, statically or dynamically", async () => {
    // Arrange
    const srcDir = join(REPO_ROOT, "src");
    const files = (await readdir(srcDir, { recursive: true })).filter((f) => f.endsWith(".ts"));

    // Act
    const offenders: string[] = [];
    for (const file of files) {
      const text = await readFile(join(srcDir, file), "utf8");
      if (FORBIDDEN_IN_SRC.test(text)) offenders.push(file);
    }

    // Assert
    expect(files.length).toBeGreaterThan(0);
    expect(offenders).toEqual([]);
  });
});
