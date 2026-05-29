# Requirements: Continuum

**Defined:** 2026-05-29
**Core Value:** When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every gate — catching drift before it compounds into rework.

## v1 Requirements

Requirements for initial release. Each maps to roadmap phases.

### Schema

- [ ] **SCHM-01**: Contract schema defines requirement structure (use case, acceptance criteria, constraints, priority)
- [ ] **SCHM-02**: Contract schema defines unique feature identifier that BA creates and DEV workflow inherits
- [ ] **SCHM-03**: Contract schema defines decision log format (what decided, why, what rejected)
- [ ] **SCHM-04**: Contract schema defines artifact linking (requirement → code changes, test cases)
- [ ] **SCHM-05**: Schema supports progressive structuring (freeform → semi-structured → fully structured)
- [ ] **SCHM-06**: Schema includes provenance metadata (distinguish "BA stated" vs "AI inferred")
- [ ] **SCHM-07**: Schema exports as JSON Schema for cross-boundary validation

### BA Workspace

- [ ] **BAWS-01**: BA can start guided AI conversation that asks methodology-aware questions (stakeholder analysis, edge cases, constraints)
- [ ] **BAWS-02**: BA can produce structured requirements output (use cases, user stories, acceptance criteria) conforming to contract schema
- [ ] **BAWS-03**: AI decomposes epics into use cases into acceptance criteria through guided conversation
- [ ] **BAWS-04**: BA can export artifacts to docx format matching quality of manual Word docs
- [ ] **BAWS-05**: BA can use templates for common artifact types (BRD, PRD, use case)
- [ ] **BAWS-06**: BA can switch UI language between Vietnamese and English
- [ ] **BAWS-07**: AI conversation responds in BA's chosen language

### DEV Workflow

- [ ] **DEVW-01**: DEV's coding agent stops at verification gates after each implementation phase
- [ ] **DEVW-02**: Gate shows what AI did and compares against BA artifacts
- [ ] **DEVW-03**: Gate waits for DEV approval before proceeding
- [ ] **DEVW-04**: Outside-voice AI reviewer at each gate catches surface-level drift
- [ ] **DEVW-05**: Outside-voice reviewer is informational by default, blocking only for critical drift
- [ ] **DEVW-06**: Traceability links connect requirement → acceptance criteria → implementation
- [ ] **DEVW-07**: Impact analysis shows affected downstream artifacts when requirement changes
- [ ] **DEVW-08**: DEV workflow installs as Claude Code hooks/skills/rules (one-click from Continuum)

### Platform

- [ ] **PLAT-01**: Electron desktop app runs on Mac, Windows, Linux
- [ ] **PLAT-02**: Platform manages Claude API tokens (BA never sees API key)
- [ ] **PLAT-03**: Token usage is cost-efficient (model routing: Haiku for formatting, Sonnet for reasoning)

## v2 Requirements

Deferred to future release. Tracked but not in current roadmap.

### BA Workspace (v2)

- **BAWS-10**: Decision log with rationale capture (WHY decisions were made)
- **BAWS-11**: Constraint and assumption tracking as first-class objects
- **BAWS-12**: Rich text block-based editing (Tiptap/ProseMirror level)
- **BAWS-13**: Offline capability (work without internet, sync when reconnected)
- **BAWS-14**: Search across all artifacts (full-text)
- **BAWS-15**: Version history and change tracking
- **BAWS-16**: Artifact completeness scoring (AI evaluates if requirements are complete/testable)
- **BAWS-17**: Copy/paste import from existing Word/Confluence docs

### DEV Workflow (v2)

- **DEVW-10**: Real-time drift detection (flags divergence as it happens)
- **DEVW-11**: Multi-format stakeholder views (same artifact, different audiences)

### Platform (v2)

- **PLAT-10**: QA View
- **PLAT-11**: PM View
- **PLAT-12**: Kiro CLI integration
- **PLAT-13**: Multi-provider LLM support

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| General-purpose project management (Gantt, sprints) | Jira/Linear own this |
| Wiki/knowledge base | Confluence/Notion own this |
| Real-time multi-user collaboration | Massive CRDT complexity; validate single-user first |
| Code generation from requirements | Coding agents already do this; provide input TO them |
| Diagramming tool | Miro/Lucidchart own this |
| Chat/messaging between BA and DEV | Slack/Teams own this |
| Test execution / CI integration | QA View is Phase 2 |
| Enterprise admin console | Premature; validate PMF first |
| Plugin marketplace | Premature abstraction |
| Approval workflow engine | Heavy process; simple status transitions suffice |
| Free tier | Validate paid value first |
| SSO/SAML | Enterprise feature, post-validation |
| Self-hosted option | Post-validation |
| Mobile app | Desktop-first |

## Traceability

Which phases cover which requirements. Updated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| SCHM-01 | — | Pending |
| SCHM-02 | — | Pending |
| SCHM-03 | — | Pending |
| SCHM-04 | — | Pending |
| SCHM-05 | — | Pending |
| SCHM-06 | — | Pending |
| SCHM-07 | — | Pending |
| BAWS-01 | — | Pending |
| BAWS-02 | — | Pending |
| BAWS-03 | — | Pending |
| BAWS-04 | — | Pending |
| BAWS-05 | — | Pending |
| BAWS-06 | — | Pending |
| BAWS-07 | — | Pending |
| DEVW-01 | — | Pending |
| DEVW-02 | — | Pending |
| DEVW-03 | — | Pending |
| DEVW-04 | — | Pending |
| DEVW-05 | — | Pending |
| DEVW-06 | — | Pending |
| DEVW-07 | — | Pending |
| DEVW-08 | — | Pending |
| PLAT-01 | — | Pending |
| PLAT-02 | — | Pending |
| PLAT-03 | — | Pending |

**Coverage:**
- v1 requirements: 25 total
- Mapped to phases: 0
- Unmapped: 25 ⚠️

---
*Requirements defined: 2026-05-29*
*Last updated: 2026-05-29 after initial definition*
