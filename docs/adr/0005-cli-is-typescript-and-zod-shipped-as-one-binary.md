---
status: accepted
---

# The CLI is TypeScript + Zod, shipped as one self-contained binary

The `continuum` CLI must run on every BA's, DEV's and Tester's machine and in CI, and BAs at banks often have no Node runtime and no rights to install one. We write it in TypeScript with Zod 4 schemas as the single source for validation and JSON Schema export, develop and test it on Node with vitest, and compile it with `bun build --compile` into one binary per platform (macOS / Windows / Linux, x64 / arm64).

## Considered Options

- **npm package**: rejected — requires Node on BA machines.
- **Go binary**: rejected — smaller and simpler to cross-compile, but the schemas would live in a second language (hand-copied or generated from JSON Schema), and the docx export would need a second toolchain.

## Consequences

- Bun is used only to compile; nothing may depend on Bun-only runtime APIs, so the code runs the same under Node in tests.
- Binary size (tens of MB) and per-platform builds in CI are accepted costs.
