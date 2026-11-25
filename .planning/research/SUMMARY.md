# Project Research Summary

**Project:** Continuum
**Domain:** Host-agnostic workflow protocol for BA, DEV and Tester
**Researched:** 2026-05-29
**Revised:** 2026-11-25 after host-agnostic pivot
**Confidence:** MEDIUM

## Executive Summary

Continuum is no longer an app. It is a set of standard Workflows for BA, DEV and Tester that run inside the AI agent each person already uses (Claude Code, Kiro, Codex, Antigravity). The protocol between Roles — Contract, Gates, Handoff, Escalation, Defects — lives as files in the code repo and is enforced by a deterministic `continuum` CLI, in-host hooks where available, and CI as the final backstop. Confluence is where large organisations review and sign off; Jira is a notification mirror.

Research on 2026-11-22/25 confirmed all four hosts support `SKILL.md` skills, `AGENTS.md`, blocking `PreToolUse` hooks and fresh-context subagents — enough to run Workflows in-host. None of them carries plan state across hosts, so all state must live in the repo.

## Recommended Stack

See [STACK.md](STACK.md). Zod 4 schemas → JSON Schema; CLI (language open — recommended TypeScript compiled to a single binary); `SKILL.md` Base Skills; thin per-host Adapters; Confluence/Jira over REST with the user's token; docx export. No LLM SDK, no database, no backend.

## Table Stakes (must have)

1. Contract format that BAs' agents can produce and DEV/Tester agents can verify against
2. BA Workflow that beats "BA using an agent with no standard tooling"
3. Confluence review + Sign-off that fits how large orgs already accept requirements
4. Gates that are near-invisible when on track and loud only on drift
5. Host Switch with zero state loss
6. CI enforcement that does not depend on hooks
7. Bring-your-own skills with Base Skill fallback

## Differentiators

1. Cross-Role thread: BA intent → DEV Gates → Tester verification, on any host
2. Review feedback becomes Decisions that DEV Gates enforce ("legal rejected X in round 2")
3. Tester-designed tests the DEV agent cannot edit — a truly independent check
4. Escalations and Defects routed to the Role that owns them
5. Formal, verifiable Sign-off tied to an immutable Contract Version

## Critical Pitfalls

See [PITFALLS.md](PITFALLS.md). Highest: schema too rigid or too loose (P2), hallucinated requirements passing as BA intent (P3), Gates as bureaucracy or rubber stamps (P4), forgeable Sign-off/approvals (P5), Adapter drift across four hosts (P7), Confluence Cloud vs Data Center (P8).

## Suggested Build Order

See [ROADMAP.md](../ROADMAP.md) — 7 phases, Formats + CLI first, second host (Kiro) immediately after the first Workflow to validate the abstraction.

## Gaps to Address

- CLI language and distribution (single binary vs npm) — Phase 1
- Confluence/Jira Cloud vs Data Center support — Phase 4
- How a Sign-off is expressed and verifiable on Confluence — Phase 4
- Kiro hook exit-code semantics; Codex `.git` read-only sandbox; Antigravity hooks in auto-approve — Phases 3 and 7
- Gate reviewer token cost on users' plans — Phase 5
- How much BA reasoning happens in agent conversations vs meetings (design-doc priority-one question)
