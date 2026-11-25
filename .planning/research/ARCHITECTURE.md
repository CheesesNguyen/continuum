# Architecture Patterns

**Domain:** Host-agnostic workflow protocol for BA, DEV and Tester
**Researched:** 2026-05-29
**Revised:** 2026-11-25 after host-agnostic pivot (ADR-0001..0003). The two-surface Electron + Claude Code architecture is replaced; previous version in git history.

Vocabulary: [GLOSSARY.md](../../GLOSSARY.md).

## Recommended Architecture

Continuum has no runtime of its own. It is a protocol stored in the repo, a deterministic CLI that enforces it, and skills that let any Host Agent follow it.

```
  BA's Host Agent          DEV's Host Agent          Tester's Host Agent
 (Claude/Kiro/Codex/AG)   (any of the four)          (any of the four)
 ┌──────────────────┐     ┌──────────────────┐       ┌──────────────────┐
 │ Base/own skills  │     │ Base/own skills  │       │ Base/own skills  │
 │ Adapter wiring   │     │ hooks (Tier 2)   │       │ Adapter wiring   │
 └────────┬─────────┘     └────────┬─────────┘       └────────┬─────────┘
          │  continuum CLI          │  continuum CLI           │  continuum CLI
          ▼                         ▼                          ▼
 ┌───────────────────────── code repo ──────────────────────────────────┐
 │ .continuum/  Contract Versions · Decisions · Test Spec · state files │
 │ src/ … (code)        tests/continuum/ … (Tester-owned tests)          │
 └───────┬──────────────────────────────┬───────────────────────────────┘
         │ publish (one-way)            │ PR
         ▼                              ▼
 ┌─────────────────┐  comments,  ┌─────────────────────────────┐
 │ Confluence      │  Sign-off   │ CI: continuum verify        │
 │ (Review Surface)│ ──────────▶ │ (authoritative backstop)    │
 └─────────────────┘  pulled in  └─────────────────────────────┘
 ┌─────────────────┐
 │ Jira (mirror)   │ ◀── status, Escalations, Defects (one-way)
 └─────────────────┘
```

## Component Boundaries

| Component | Owns | Never does |
|-----------|------|-----------|
| **Formats** (`.continuum/`) | Contract Versions, Decisions, Test Spec, Workflow state, Sign-off records (mirrors) | Hold anything only a host can read |
| **CLI** | State transitions, Readiness Gate, Contract/Test Spec validation, `verify`, Confluence/Jira REST, docx export | Call an LLM; trust a Sign-off it cannot confirm on the Review Surface |
| **Workflow Skills** | One per Role: walking the Steps, handing each Slot a Slot Brief, running Gates (incl. the reviewer prompt), raising Escalations | Get replaced by a person's own skill |
| **Base Skills** | Default method inside each Slot (elicitation, decomposition, phase planning, test design…), distilled and self-contained (ADR-0004) | Change state directly — the Workflow Skill calls the CLI |
| **Adapters** | Copy/symlink skills to the host's dirs, wire `AGENTS.md`, install hooks and reviewer subagent | Contain Workflow logic (if an Adapter needs logic, it belongs in the CLI) |
| **Hooks (Tier 2)** | Early, in-host blocking (e.g. DEV agent editing Tester tests, writes before Contract Ready) | Be the only enforcement — CI repeats every rule |
| **CI (`verify`)** | Final, host-independent enforcement on every PR | Depend on which host produced the change |
| **Confluence** | Human review: comments and Sign-off | Hold authoritative Contract content (ADR-0002) |
| **Jira** | Notifying humans: Ready for Dev, Escalations, Defects | Hold authoritative state |

## Data Flow

### BA → Contract Ready → Handoff
1. BA runs the BA Workflow in their host; skills elicit and decompose; CLI validates as they go.
2. *Publish* Step: host commits `.continuum/` on a branch, opens a PR; CLI creates an immutable Contract Version and publishes it to Confluence (comment-only).
3. Reviewers comment; BA's agent pulls comments; BA resolves each into a Decision; new version if content changes (prior Sign-offs invalidated, open comments carried forward).
4. Required Reviewers (Tester mandatory) give Sign-off on Confluence; CLI confirms each against Confluence and mirrors it into the repo.
5. Readiness Gate passes + all Sign-offs → Contract Ready → `.continuum/`-only PR auto-merges → **Handoff**; Jira story → Ready for Dev.

### After Handoff (DEV and Tester in parallel)
- **DEV:** starts DEV Workflow in own host → plan → phases → after each phase a Gate: fresh-context reviewer compares against Contract + Decisions, Tester's tests run. Pass → continue autonomously. Serious drift / unanswerable question → **Escalation** (state file + Jira issue to owning Role) → answer becomes Decision or Change → DEV resumes.
- **Tester:** Test Design from the Contract Version without reading code → Test Spec → automatable cases written into `tests/continuum/` (DEV agents may not edit) → Verify when code is done → failed case = **Defect** routed to DEV / BA / Tester.

### Host Switch
All state is in `.continuum/`. A new host reads `AGENTS.md`, finds the active Workflow and Step via the CLI, and continues. Personal skills missing on the new host fall back to Base Skills.

## Patterns to Follow

- **Content flows out, feedback flows in.** Repo is the only place Contract content changes; everything external is a projection or a source of comments.
- **Deterministic core, probabilistic edges.** Anything checkable by code (IDs, coverage, signatures, states) is the CLI's job; LLMs only do judgment inside Slots and the Gate reviewer.
- **Verify at the boundary you trust.** Sign-off is confirmed on Confluence, not from repo files; Tester-test immutability is enforced in CI, not only by hooks.
- **Immutable versions.** Every review, Sign-off, Test Spec and Handoff points at a Contract Version ID.
- **Lowest common denominator in the core.** If only some hosts support a mechanism, it is a Tier 2 enhancement, never required for correctness.

## Anti-Patterns to Avoid

- **Logic in Adapters.** Four copies of the same rule drift apart. Adapters are wiring only.
- **Using host-native plan storage as state** (Antigravity brain dir, Kiro specs, Claude session). Breaks Host Switch.
- **Agent-writable approvals.** Any approval or Sign-off an agent can create by writing a file is forgeable.
- **Two-way sync with Confluence/Jira.** Conflicts and silent loss (ADR-0002).
- **DEV agent writing the tests that judge it.** Collapses the independent check (ADR-0003).

## Build Order (Dependencies)

See [ROADMAP.md](../ROADMAP.md). Formats + CLI → BA Workflow on Claude Code → Kiro + Host Switch (validate the abstraction early) → Review/Sign-off/Handoff → DEV Workflow + Gates + CI → Tester Workflows → Codex, Antigravity, end-to-end.

## Repository Structure (proposed, settle in Phase 1)

```
continuum/
├── packages/
│   ├── formats/      # Zod schemas + JSON Schema export
│   ├── cli/          # continuum CLI (verify, gates, publish, Confluence/Jira, docx)
│   └── skills/       # Base Skills (SKILL.md), one dir per Slot
├── adapters/
│   ├── claude-code/
│   ├── kiro/
│   ├── codex/
│   └── antigravity/
└── e2e/              # end-to-end scenario across host combinations
```

Installed into a customer repo:

```
.continuum/
├── config.*          # Required Reviewers, added/tightened Gates, Confluence/Jira targets
├── contracts/<feature>/   # Contract Versions, Decisions
├── test-specs/<feature>/
├── state/            # active Workflows, Gate results, Escalations, Defects, Sign-off mirrors
└── skills/           # team skills (installed into every host)
tests/continuum/      # Tester-owned automated tests (path configurable)
```

## Scalability Considerations

| Concern | V1 stance |
|---------|-----------|
| Many concurrent features | One directory per feature; state files per Workflow to avoid merge conflicts |
| Large Contracts | Split per requirement file so diffs and agent context stay small |
| Gate reviewer token cost | Paid by the user's host plan; keep reviewer prompts narrow (see PITFALLS) |
| Multi-repo features | Out of scope (V2-04) |
