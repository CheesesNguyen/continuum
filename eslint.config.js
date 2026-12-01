// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";

// Boundaries from .planning/phases/01-protocol-cli-core/PLAN.md: the core stays pure and
// deterministic (CLI-01), and nothing may depend on Bun-only APIs (ADR-0005).
const both = (names, message) =>
  names.flatMap((n) => [n, `node:${n}`]).map((name) => ({ name, message }));
const NO_NETWORK = "The CLI makes no network calls or subprocesses (CLI-01).";
const PURE = "Pure layer: do file I/O in src/io/.";
const DOCX_ONLY = {
  name: "docx",
  message: "Only src/export/docx.ts imports docx (the clock is frozen around it, W0-5).",
};
const NETWORK_AND_BUN = [
  { name: "bun", message: "Bun is only the compiler (ADR-0005)." },
  { name: "undici", message: NO_NETWORK },
  ...both(["http", "https", "http2", "net", "tls", "dgram", "child_process"], NO_NETWORK),
  DOCX_ONLY,
];
const IO_MODULES = [
  ...both(["fs", "fs/promises"], PURE),
  { name: "yaml", message: "Pure layer: parse YAML in src/io/." },
  { name: "commander", message: "Pure layer: argument parsing lives in src/cli/." },
];
const restrict = (paths, patterns = []) => ({
  "no-restricted-imports": ["error", { paths, patterns }],
});

export default tseslint.config(
  { ignores: ["dist/", "coverage/", "node_modules/", ".planning/", ".remember/"] },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  { languageOptions: { parserOptions: { projectService: true } } },
  { files: ["**/*.js"], ...tseslint.configs.disableTypeChecked },
  {
    rules: {
      ...restrict(NETWORK_AND_BUN),
      "no-restricted-properties": [
        "error",
        { object: "globalThis", property: "fetch", message: NO_NETWORK },
        { object: "globalThis", property: "Bun", message: "Bun is only the compiler." },
      ],
      "no-restricted-globals": [
        "error",
        { name: "Bun", message: "Bun is only the compiler." },
        "fetch",
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "AssignmentExpression[left.object.name='globalThis'][left.property.name='Date']",
          message: "Only src/export/docx.ts may replace globalThis.Date (W0-5).",
        },
      ],
    },
  },
  {
    files: ["src/schemas/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [
        {
          group: [
            "**/io/**",
            "**/cli/**",
            "**/gate/**",
            "**/diff/**",
            "**/ids/**",
            "**/version/**",
            "**/ready/**",
            "**/render/**",
          ],
          message: "schemas/ imports only zod and other schemas.",
        },
      ],
    ),
  },
  {
    files: ["src/{ids,version,gate,diff,ready,render}/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [{ group: ["**/io/**", "**/cli/**"], message: "Pure layer: no I/O or CLI imports." }],
    ),
  },
  {
    files: ["src/io/**/*.ts"],
    rules: restrict(NETWORK_AND_BUN, [
      {
        group: ["**/gate/**", "**/diff/**", "**/cli/**"],
        message: "io/ must not depend on gate/, diff/ or cli/.",
      },
    ]),
  },
  {
    files: ["src/workflow/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [{ group: ["**/io/**", "**/cli/**"], message: "Pure layer: no I/O or CLI imports." }],
    ),
  },
  {
    files: ["src/plan/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [{ group: ["**/io/**", "**/cli/**"], message: "Pure layer: no I/O or CLI imports." }],
    ),
  },
  {
    files: ["src/adapters/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [
        {
          group: [
            "**/io/**",
            "**/cli/**",
            "**/schemas/**",
            "**/gate/**",
            "**/diff/**",
            "**/ids/**",
            "**/version/**",
            "**/ready/**",
            "**/render/**",
            "**/workflow/**",
            "**/plan/**",
          ],
          message: "adapters/ is wiring only: it imports embedded/ and nothing else.",
        },
      ],
    ),
  },
  {
    files: ["src/embedded/**/*.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [{ group: ["**"], message: "embedded/ is generated text and imports nothing." }],
    ),
  },
  {
    files: ["src/{export,handoff}/*.ts"],
    ignores: ["src/export/docx.ts"],
    rules: restrict(
      [...NETWORK_AND_BUN, ...IO_MODULES],
      [{ group: ["**/io/**", "**/cli/**"], message: "Pure layer: no I/O or CLI imports." }],
    ),
  },
  {
    // The one file that may import docx and replace globalThis.Date (W0-5).
    files: ["src/export/docx.ts"],
    rules: {
      ...restrict(
        [...NETWORK_AND_BUN.filter((entry) => entry !== DOCX_ONLY), ...IO_MODULES],
        [{ group: ["**/io/**", "**/cli/**"], message: "Pure layer: no I/O or CLI imports." }],
      ),
      "no-restricted-syntax": "off",
    },
  },
);
