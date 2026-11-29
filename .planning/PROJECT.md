# Continuum

## What This Is

A set of standard, opinionated workflows for BA, DEV and Tester that run inside whatever AI agent each person already uses — Claude Code, Kiro, Codex or Antigravity. Continuum standardises the protocol between Roles (the Contract, Gates, Handoff, Escalation, Defects) and checks it deterministically in each Host Agent and in CI; it does not replace anyone's agent, and it does not dictate how anyone works inside a Step.

Vocabulary is defined in [GLOSSARY.md](../GLOSSARY.md); key decisions are recorded in [docs/adr/](../docs/adr/).

## Core Value

When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every Gate — catching drift before it compounds into rework.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] BA produces a Contract through a guided Workflow inside their own Host Agent, without touching git
- [ ] Required Reviewers comment on and sign off a Contract Version on Confluence; feedback becomes Decisions in the repo
- [ ] Handoff to DEV and Tester happens automatically when a Contract Version becomes Contract Ready
- [ ] DEV Workflow runs autonomously through Gates and only stops on Escalation, routed to the Role that owns the question
- [ ] Tester designs tests from the Contract independently of the implementation; DEV Gates must pass them
- [ ] Any in-progress Workflow continues on a different Host Agent without losing state (Host Switch)
- [ ] `continuum verify` in CI is the authoritative check of the protocol, regardless of which Host Agent was used
- [ ] People can plug their own skills into any Step; Continuum's Base Skills are the fallback

### Out of Scope

- Own desktop or web app — Continuum runs inside Host Agents (ADR-0001)
- Continuum-operated infrastructure (servers, hosted sync, dashboards) — V1 ships as workflows, Adapters and a CLI
- PM View and any PM dashboard — Phase 2 of the product, after V1 validated
- UI/UX Role
- Product acceptance (UAT) — V1 "nghiệm thu" means Sign-off of the requirements document only
- Test-management tool integration (Xray, Zephyr), performance and security testing
- Two-way content sync with Confluence/Jira — they are Review Surface and notification only (ADR-0002)
- Features spanning multiple repositories — V1 assumes one repo or monorepo per feature
- Unattended runs started by CI without a person — DEV starts the DEV Workflow from their own host
- General workflow engine / user-defined Workflows — organisations may only add or tighten Steps and Gates (ADR-0003)
- Adapter for non-technical BAs who do not use an agent
- Enterprise auth (SSO/SAML), self-hosted option, free tier
- Pricing model — decide after V1 validated

## Context

- Founder observes the full BA→DEV→Tester flow and sees AI bypassing specialised expertise (SA, Techlead, senior BA, Tester) at critical checkpoints.
- 2026-11-22 pivot: users will not switch platforms, and switching Host Agent mid-feature (e.g. out of quota) must not change the way of working. BAs increasingly work in agents too, but lack standard tooling for it.
- Large organisations require formal review, comments and Sign-off ("nghiệm thu tài liệu") before requirements reach DEV; those reviewers work in Confluence, not in git.
- BAs value the codebase as their source of truth, so the Contract lives next to the code.
- The value is the cross-Role protocol, not better skills: people already have AI skills they trust, and no single-role agent can replicate the BA→DEV→Tester thread.
- Target: organisations that HAVE expertise but let AI bypass it. Not for organisations lacking expertise entirely.
- V1 BA target narrows to BAs who already work in an agent.
- Building from conviction — validate with a working product.

## Constraints

- **Host Agents (V1)**: Claude Code, Kiro, Codex, Antigravity. Build order Claude Code → Kiro → Codex → Antigravity; if the shared core needs heavy changes at host #2, stop and fix the abstraction before adding more.
- **Lowest common denominator**: the shared core may rely only on what all four hosts provide — SKILL.md skills, AGENTS.md, shell commands, files in the repo. Hooks and subagents are Tier 2 enhancements, never required for correctness.
- **Enforcement**: in-host hooks give early feedback; CI (`continuum verify`) is the authoritative backstop.
- **Tokens**: users' own Host Agent pays for all AI work; the Continuum CLI makes no LLM calls.
- **Determinism**: every state transition and Gate check that can be code is done by the CLI, not by the LLM.
- **Schema-first**: Contract, Test Spec and Decision formats must be designed and validated with real BA output before Workflow code.
- **Wedge discipline**: three Roles (BA, DEV, Tester) and four hosts. Progress is measured by what Gates catch and by the end-to-end scenario passing, never by integration breadth.

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Run inside existing Host Agents, not a separate app | Users won't switch platforms; Host Switch must not change the way of working | Accepted 2026-11-22 — ADR-0001 |
| Repo is the only place Contract content is edited; Confluence is a Review Surface | Agents need the Contract versioned next to code; orgs need familiar review; two-way sync is too costly | Accepted 2026-11-22 — ADR-0002 |
| Fix the protocol, not the method (Slots + Base Skills) | Adoption depends on letting people keep their own skills; the protocol is the moat | Accepted 2026-11-25 — ADR-0003 |
| Outside skills fill one Slot; Base Skills distilled from spec-kit / ecc / e2e, self-contained; Gate evidence deterministic | Whole pipelines would bypass the Gates; run-time dependencies break Host Switch | Accepted 2026-11-25 — ADR-0004 |
| CLI is TypeScript + Zod compiled to one binary | BAs lack Node; one schema source for validation and JSON Schema | Accepted 2026-11-29 — ADR-0005 |
| A Clarification is published as a new Contract Version that keeps Contract Ready; only a Change needs fresh Sign-off | Versions are immutable yet BAs reword after every review round; DEV must always read the current wording | Accepted 2026-11-29 |
| Contract files are YAML; ACs stored as EARS parts; Fields, Messages, Supporting material | Gate must check form deterministically, in Vietnamese too; 6 real BA documents are 35–75% field tables | Accepted 2026-11-29 — ADR-0006 |
| Autonomous after Contract Ready; humans only on Escalation | "Clear requirements, then build without intervention" without giving up verification against BA intent | Accepted 2026-11-22 |
| Contract Ready = Readiness Gate + Sign-off of all Required Reviewers, verified on the Review Surface | Formal acceptance in large orgs; agents could otherwise forge Sign-off in repo files | Accepted 2026-11-25 |
| Tester is a V1 Role and a mandatory Required Reviewer | Tests designed from the Contract without seeing the code are the only truly independent check | Accepted 2026-11-25 |
| Two-tier Adapters; CLI as core, MCP optional | Hooks are a guardrail, not an enforcement boundary (OpenAI's own docs); CLI works in every host and in CI | Accepted 2026-11-25 |
| No Continuum-operated infrastructure in V1 | Simplest; no customer data through our systems (important for banks) | Accepted 2026-11-25 |
| Electron BA View | — | Superseded 2026-11-22 by ADR-0001 |
| Claude-only V1 / platform pays tokens | — | Superseded 2026-11-22 — model and cost belong to the Host Agent |
| Claude Code only (no Kiro V1) | — | Superseded 2026-11-25 — four hosts |
| Two Roles only (BA + DEV) | — | Superseded 2026-11-25 — narrow Tester added |
| Schema-first development | Schema is the bridge — wrong schema = architectural failure discovered late | Kept |
| Build from conviction | Founder has unique cross-role visibility; validate with working product | Kept |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions (and an ADR if hard to reverse, surprising and a real trade-off)
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-11-25 after host-agnostic pivot (grilling session 2026-11-22 → 2026-11-25)*
