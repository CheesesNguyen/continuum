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
    ["src/cli/x.ts", "node:child_process"],
    ["src/cli/x.ts", "node:http"],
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
  ])("%s may import %s", async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, importOf(specifier));

    expect(errors).toEqual([]);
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
