# Continuum

## What This Is

An AI-integrated SDLC platform that inserts structured checkpoints into AI-assisted workflows, bridging BA and DEV roles through a shared contract artifact schema. BA View is an Electron desktop app where BAs do their requirements thinking with AI assistance. DEV workflow is a Claude Code extension that forces verification gates against BA-produced artifacts at each implementation phase.

## Core Value

When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every gate — catching drift before it compounds into rework.

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] BA can produce structured requirements (use cases, acceptance criteria, constraints, decision log) through guided AI conversations
- [ ] DEV workflow stops at gates, shows what AI did, verifies against BA artifacts, waits for approval
- [ ] Contract schema connects BA output to DEV verification seamlessly
- [ ] BA View exports docx for stakeholders who need traditional documents
- [ ] Outside-voice AI reviewer at each gate catches surface-level drift
- [ ] Bilingual UI (Vietnamese + English)

### Out of Scope

- QA View — Phase 2 roadmap
- PM View — Phase 2 roadmap
- UI/UX View — future
- Multi-provider LLM (V1 = Claude only)
- Enterprise auth (SSO/SAML)
- Self-hosted option
- Free tier
- Kiro CLI integration — verify feasibility first, roadmap if supported
- Other coding agents (Codex CLI, Gemini CLI, Cursor)
- Mobile app
- Pricing model — decide after V1 validated

## Context

- Founder observes full BA→DEV flow and sees AI bypassing specialized expertise (SA, Techlead, senior BA) at critical checkpoints
- BA View must beat ChatGPT+docx on BA's own terms — standalone value day one
- Organization pays for cross-role coherence; BA is user, org is buyer
- Target: orgs that HAVE expertise but let AI bypass it. Not for orgs lacking expertise entirely
- Building from conviction — no pre-build interviews. Validate with working product
- BA View is a workspace where BA does their thinking (not a post-decision capture tool)
- Platform absorbs AI token cost, charges subscription

## Constraints

- **Tech stack (BA View)**: Electron — cross-platform desktop app
- **Tech stack (DEV)**: Claude Code hooks/skills/rules — no separate app for DEV
- **AI provider**: Claude only for V1 — simplifies integration, single provider relationship
- **Token economics**: Platform pays tokens, must design for cost efficiency
- **Schema-first**: Contract artifact schema must be designed and validated before app code
- **Wedge discipline**: Two roles only (BA + DEV). Resist expanding to QA/PM/UI until V1 validated

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Electron over Tauri/web | Cross-platform, mature ecosystem, BA needs desktop-class UX | — Pending |
| Claude-only V1 | Simplifies integration, single token billing relationship | — Pending |
| Schema-first development | Schema is the bridge — wrong schema = architectural failure discovered late | — Pending |
| Workspace over capture tool | BA needs to do thinking here, not just structure post-decisions | — Pending |
| Platform pays tokens | Removes friction for BA adoption, org pays subscription | — Pending |
| Build from conviction | Founder has unique cross-role visibility; validate with working product | — Pending |
| Claude Code only (no Kiro V1) | Kiro hook model unverified; Claude Code hooks are sufficient and proven | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-05-29 after initialization*
