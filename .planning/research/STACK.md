# Technology Stack

**Project:** Continuum
**Researched:** 2026-05-29
**Revised:** 2026-11-25 after host-agnostic pivot (ADR-0001). The Electron/React/tRPC stack is dropped; previous version in git history.
**Overall Confidence:** MEDIUM (host facts HIGH from official docs; CLI language and Confluence edition are open)

## What Continuum ships

There is no app. V1 ships four things, all installed into the user's repo and Host Agent:

1. **Formats** — Contract, Test Spec, Decision and Workflow-state schemas (source of truth for the protocol)
2. **`continuum` CLI** — deterministic state transitions, Gate checks, `verify` for CI, Confluence/Jira REST calls. Makes no LLM calls.
3. **Workflow skills** — Base Skills for every Slot, in the Agent Skills `SKILL.md` format
4. **Adapters** — per-host install + wiring (instruction files, skill locations, hooks, reviewer subagent)

## Recommended Stack

### Formats

| Technology | Version | Purpose | Why | Confidence |
|------------|---------|---------|-----|------------|
| Zod | 4.x (pin major) | Schema source of truth | Runtime validation + inferred types; native JSON Schema export | HIGH |
| JSON Schema (generated) | Draft 2020-12 | Interchange format | Lets non-TS tools (CI, other hosts) validate `.continuum/` files | HIGH |
| YAML or Markdown + frontmatter | — | On-disk file format | Contract must be readable/diffable by BAs' agents and in PR review; decided: YAML, ACs as EARS parts (ADR-0006) | MEDIUM |
| EARS syntax | — | Acceptance-criteria wording | Makes each AC testable (Readiness Gate); already familiar to Kiro users | HIGH |

### CLI — **decided: TypeScript + Zod single binary (ADR-0005)**

The CLI must run on every BA's, DEV's and Tester's machine and in CI. BAs may not have Node installed, so a single self-contained binary is strongly preferred.

| Option | Pros | Cons |
|--------|------|------|
| **TypeScript + Zod, compiled to a single binary (e.g. `bun build --compile`)** — recommended | Reuses Zod schemas directly; one language for schemas, CLI, docx export; no runtime needed on user machines | Binary size; compile-target matrix (macOS/Windows/Linux, x64/arm64) |
| TypeScript on Node, distributed via npm (`npx continuum`) | Simplest build | Requires Node on every machine — friction for BAs |
| Go single binary | Small, fast, trivial cross-compile | Schemas must be duplicated or generated from JSON Schema; two languages |

### Integrations (called by the CLI over REST, user's own token)

| Technology | Purpose | Notes | Confidence |
|------------|---------|-------|------------|
| Confluence REST API | Publish Contract Versions, set comment-only restrictions, read comments, verify Sign-off | **Cloud and Data Center APIs differ.** Vietnamese banks/telcos often run Data Center on-prem — which edition(s) V1 supports is open | MEDIUM |
| Jira REST API | One-way mirror: feature status, Escalations, Defects | Same Cloud vs Data Center split | MEDIUM |
| docx (npm) | Contract Version → docx export | Must match hand-made Word quality | HIGH |
| git (via the Host Agent) | Branch/commit/push/PR on behalf of the BA | Host Agent runs git; CLI only reads repo state | HIGH |
| GitHub / GitLab CI | Run `continuum verify` on PRs; branch protection + CODEOWNERS for `.continuum/` | Both must be supported for enterprise customers | MEDIUM |

### Host Adapters

Facts from official docs, researched 2026-11-22 and 2026-11-25.

| | Claude Code | Kiro | Codex | Antigravity |
|---|---|---|---|---|
| Instruction file | `CLAUDE.md` (add `@AGENTS.md`) | `AGENTS.md`, `.kiro/steering/` | `AGENTS.md` | `AGENTS.md`, `.agents/rules/` |
| Skills dir | `.claude/skills/` | `.kiro/skills/` | `.agents/skills/` | `.agents/skills/` |
| Hooks config | `.claude/settings.json` | `.kiro/hooks/*.json` | `.codex/hooks.json` | `.agents/hooks.json` |
| `PreToolUse` can block | Yes | Yes (exit-code semantics inconsistent in docs) | Yes (fails open on bad output) | Yes |
| Can block finishing | Yes | CLI V3 only (unverified); IDE no | Yes | Yes |
| Fresh-context subagent | Yes | Yes | Yes (fresh context unverified) | Yes |
| Adapter tier in V1 | Tier 2 | Tier 2 | Tier 2 | Tier 1 (Tier 2 in V2) |

Shared core relies only on the lowest common denominator: `SKILL.md` skills, `AGENTS.md`, shell commands, repo files. Codex and Antigravity share `.agents/skills/`.

### Tooling

| Library | Version | Purpose |
|---------|---------|---------|
| vitest | 3.x | Unit + integration tests for CLI and schemas |
| ESLint | 9.x | Linting (flat config) |
| Prettier | 3.x | Formatting |

## Alternatives Considered

| Category | Recommended | Alternative | Why Not |
|----------|-------------|-------------|---------|
| Core interface | CLI | MCP server | MCP prompts not documented in Antigravity/Codex; CI has no agent to host MCP. MCP may wrap the CLI later (V2-03) |
| Enforcement | In-host hooks + CI `verify` | Hooks only | Hooks are a guardrail, not an enforcement boundary (OpenAI's own docs); Kiro IDE can't block at Stop |
| Contract storage | Repo (`.continuum/`) | Confluence as source | ADR-0002 |
| Schema validation | Zod 4 | AJV + hand-written JSON Schema | Verbose, poor DX; Zod-first with JSON Schema export gives both |
| Gate reviewer | Host's own subagent | Continuum-paid API call | No Continuum infrastructure or token bill in V1 |

## What NOT to Use

| Technology | Why Not |
|------------|---------|
| Electron, React, tRPC, Tailwind, Zustand | No app in V1 (ADR-0001) |
| `@anthropic-ai/sdk` or any LLM SDK in the CLI | All AI work happens in the user's Host Agent; the CLI is deterministic |
| A database | All state is files in the repo |
| A hosted backend | No Continuum-operated infrastructure in V1 |
| Host-specific features in the shared core (Kiro specs, Claude dynamic workflows, Antigravity plans) | Breaks Host Switch; use them only as derived output inside an Adapter |

## Version Pinning Strategy

- **Zod**: pin major (`4.x.x`). Schema compatibility is critical.
- **Format schemas**: every file carries a schema version; additive-only within a major.
- **Host integrations**: record the host version each Adapter was tested against; re-run the Adapter test suite on host releases.
- **All others**: caret (`^`) for minor/patch.

## Sources

- Claude Code: [memory](https://code.claude.com/docs/en/memory), [skills](https://code.claude.com/docs/en/skills), [hooks](https://code.claude.com/docs/en/hooks), [sub-agents](https://code.claude.com/docs/en/sub-agents)
- Kiro: [steering](https://kiro.dev/docs/steering/), [skills](https://kiro.dev/docs/skills/), [hooks](https://kiro.dev/docs/hooks/), [specs](https://kiro.dev/docs/specs/), [mcp](https://kiro.dev/docs/mcp/)
- Codex: [AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md), [skills](https://learn.chatgpt.com/docs/build-skills), [hooks](https://learn.chatgpt.com/docs/hooks), [approvals](https://learn.chatgpt.com/docs/agent-approvals-security), [non-interactive](https://learn.chatgpt.com/docs/non-interactive-mode)
- Antigravity: [discovery](https://antigravity.google/docs/customization-discovery/), [hooks](https://antigravity.google/docs/hooks/), [subagents](https://antigravity.google/docs/subagents/), [mcp](https://antigravity.google/docs/mcp/)
- [Zod](https://github.com/colinhacks/zod) — TypeScript-first schema validation
