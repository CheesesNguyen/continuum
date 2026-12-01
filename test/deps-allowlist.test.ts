import { expect, test } from "vitest";
import pkg from "../package.json" with { type: "json" };

// CLI-01: the CLI is deterministic and makes no LLM calls. Any new runtime dependency
// must be added here on purpose, after review — never an LLM SDK or HTTP client.
const ALLOWED_RUNTIME_DEPENDENCIES = ["commander", "docx", "yaml", "zod"];

test("runtime dependencies are exactly the reviewed allowlist", () => {
  expect(Object.keys(pkg.dependencies).sort()).toEqual(ALLOWED_RUNTIME_DEPENDENCIES);
});

test("no dependencies arrive through optional or peer dependencies", () => {
  expect(pkg).not.toHaveProperty("optionalDependencies");
  expect(pkg).not.toHaveProperty("peerDependencies");
});
