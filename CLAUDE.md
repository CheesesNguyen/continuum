## Project

**Continuum**

A set of standard, opinionated workflows for BA, DEV and Tester that run inside whatever AI agent each person already uses — Claude Code, Kiro, Codex or Antigravity. Continuum standardises the protocol between Roles (Contract, Gates, Handoff, Escalation, Defects), stores it as files in the code repo, and enforces it with a deterministic `continuum` CLI, in-host hooks where available, and CI as the final backstop. Confluence is the Review Surface for comments and Sign-off; Jira is a one-way notification mirror. There is no Continuum app and no Continuum-operated server in V1.

**Core Value:** When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every Gate — catching drift before it compounds into rework.

### Read first

- [GLOSSARY.md](GLOSSARY.md) — canonical vocabulary. Use these terms exactly; avoid the listed synonyms.
- [docs/adr/](docs/adr/) — ADR-0001 run inside Host Agents · ADR-0002 repo is the only place Contract content is edited · ADR-0003 fix the protocol, not the method · ADR-0004 outside skills fill one Slot; Base Skills are distilled · ADR-0005 CLI is TypeScript + Zod as one binary · ADR-0006 Contract is YAML, ACs stored as EARS parts
- [.planning/PROJECT.md](.planning/PROJECT.md), [REQUIREMENTS.md](.planning/REQUIREMENTS.md), [ROADMAP.md](.planning/ROADMAP.md), [STATE.md](.planning/STATE.md)
- `design-doc-20260518.md` is the original (pre-pivot) design doc — historical; its Electron and Claude-only parts are superseded.

### Constraints

- **Host Agents (V1)**: Claude Code, Kiro, Codex, Antigravity. Build order Claude Code → Kiro → Codex → Antigravity.
- **Lowest common denominator**: the shared core may rely only on `SKILL.md` skills, `AGENTS.md`, shell commands and repo files. Hooks and subagents are Tier 2 enhancements, never required for correctness.
- **Enforcement**: hooks give early feedback; `continuum verify` in CI is authoritative.
- **Determinism**: every state transition and Gate check that can be code lives in the CLI. The CLI makes no LLM calls; all AI work runs in the user's Host Agent on the user's tokens.
- **Adapters are wiring only**: no Workflow logic in host-specific code.
- **Schema-first**: Contract, Test Spec, Decision and Workflow-state formats are designed and validated with real BA output before Workflow code.
- **Wedge discipline**: three Roles (BA, DEV, Tester). Progress is measured by what Gates catch and by the end-to-end scenario passing — never by number of hosts or integrations.

## Technology Stack

Full rationale and alternatives: [.planning/research/STACK.md](.planning/research/STACK.md).

| Area | Choice | Status |
|------|--------|--------|
| Formats | Zod 4 schemas (pin major) → JSON Schema (Draft 2020-12); EARS-style acceptance criteria | Decided |
| On-disk format | YAML under `.continuum/`; ACs stored as EARS parts (ADR-0006) | Decided |
| CLI | TypeScript + Zod, compiled to one binary with `bun build --compile` (ADR-0005) | Decided |
| Workflow skills | Agent Skills `SKILL.md` Base Skills, one per Slot | Decided |
| Adapters | Per-host wiring for Claude Code, Kiro, Codex, Antigravity | Decided |
| Integrations | Confluence + Jira REST with the user's token (Cloud vs Data Center open); `docx` for export | Phase 4 |
| CI | GitHub / GitLab running `continuum verify` | Decided |
| Tooling | vitest 3, ESLint 9 (flat config), Prettier 3 | Decided |

## What NOT to Use

| Technology | Why Not |
|------------|---------|
| Electron, React, tRPC, Tailwind, Zustand, any app UI | No app in V1 (ADR-0001) |
| `@anthropic-ai/sdk` or any LLM SDK in the CLI | AI work belongs to the Host Agent; the CLI is deterministic |
| A database or hosted backend | All state is files in the repo; no Continuum infrastructure |
| Host-native plan/spec storage as state (Kiro specs, Antigravity plans, Claude sessions) | Breaks Host Switch; only as derived output inside an Adapter |
| Two-way sync with Confluence/Jira | Content flows out, feedback flows in (ADR-0002) |
| Any approval or Sign-off represented only by a file an agent can write | Forgeable; Sign-off is confirmed on the Review Surface |

## Conventions

Not yet established — no code exists yet. Follow `.planning/research/ARCHITECTURE.md` for proposed repo structure and component boundaries until Phase 1 settles them.
