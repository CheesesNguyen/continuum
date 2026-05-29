# Project Research Summary

**Project:** Continuum
**Domain:** AI-integrated SDLC platform (BA workspace + DEV verification gates)
**Researched:** 2026-05-29
**Confidence:** MEDIUM-HIGH

## Executive Summary

Continuum is a two-surface system: an Electron desktop app where Business Analysts create structured requirements through AI-guided conversation, and a Claude Code extension where developers hit verification gates that enforce alignment with those requirements. The bridge between them is a shared contract schema — JSON artifacts validated by Zod at both boundaries.

The recommended approach is schema-first development with progressive structuring. The schema must support freeform-to-structured evolution (not force premature rigidity) while including provenance metadata from day one.

## Recommended Stack

- **Electron 35 + electron-vite**: Desktop shell with fast HMR, cross-platform distribution
- **React 19 + TypeScript 5.7+**: Renderer UI with concurrent features for streaming AI UX
- **electron-trpc + tRPC 11**: Type-safe IPC with subscription support for streaming responses
- **Zod v4**: Schema source of truth — runtime validation, static types, JSON Schema export
- **@anthropic-ai/sdk**: Official Claude TypeScript SDK for streaming conversations
- **Claude Code Hooks/Skills/Commands**: DEV gate enforcement via PreToolUse/Stop lifecycle
- **SQLite (better-sqlite3)**: Local-first artifact storage, offline-capable
- **Zustand**: Lightweight state management for desktop app scope

## Table Stakes (must have)

- AI conversation for requirements elicitation (guided, not blank prompt)
- Structured requirements output (use cases, user stories, acceptance criteria)
- Export to docx/PDF (stakeholder sharing)
- Version history and change tracking
- Templates for common artifact types
- Bilingual support (Vietnamese + English)
- Offline capability

## Differentiators

- Contract schema bridging BA-to-DEV (core platform value)
- AI-guided requirements decomposition (methodology-aware)
- Verification gates in DEV workflow (no competitor does this)
- Decision log with rationale capture
- Artifact completeness scoring
- Constraint and assumption tracking

## Critical Pitfalls

1. **Token cost spiral** — Per-workspace budgets from day one, model routing (Haiku for formatting, Sonnet for reasoning)
2. **Schema too rigid** — Progressive structuring (freeform → semi-structured → fully structured)
3. **AI hallucination in requirements** — Provenance tracking, confidence scoring, distinguish "BA stated" vs "AI inferred"
4. **DEV gates feel bureaucratic** — Informational by default, <30s interaction for pass cases
5. **Electron memory bloat** — Conversation virtualization, session persistence, memory budgets

## Suggested Build Order

| Phase | Focus | Rationale |
|-------|-------|-----------|
| 1 | Contract Schema | Foundation both surfaces validate against |
| 2 | BA View Core | Standalone BA value; validates schema with real usage |
| 3 | DEV Workflow | Gate enforcement using stable schema + existing BA artifacts |
| 4 | Integration & Polish | Connects surfaces, adds traceability |

## Gaps to Address

- Rich text editor choice (Tiptap vs ProseMirror vs custom)
- Token cost modeling (per-conversation estimates needed)
- Claude Code hooks stability (known bugs with additionalContext)
- BA workflow validation with real users
- Offline sync strategy for team scenarios (acceptable for V1 single-user)

---
*Research completed: 2026-05-29*
*Ready for roadmap: yes*
