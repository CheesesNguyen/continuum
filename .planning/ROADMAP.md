# Roadmap: Continuum

**Created:** 2026-05-29
**Granularity:** standard
**Mode:** mvp
**Phases:** 5
**Coverage:** 25/25 v1 requirements mapped

## Phases

- [ ] **Phase 1: Foundation & Schema** - Electron shell with token management and contract schema that both surfaces validate against
- [ ] **Phase 2: BA Conversation Core** - AI-guided conversation that produces structured requirements conforming to schema
- [ ] **Phase 3: BA Workspace Completeness** - Templates, docx export, and bilingual support for standalone BA value
- [ ] **Phase 4: DEV Gate Enforcement** - Claude Code hooks that stop at verification gates and compare against BA artifacts
- [ ] **Phase 5: Traceability & Integration** - Cross-surface linking from requirement to implementation with impact analysis

## Phase Details

### Phase 1: Foundation & Schema
**Goal:** A running Electron app with cost-efficient Claude API integration and a validated contract schema that defines the shared language between BA and DEV surfaces
**Mode:** mvp
**Depends on:** Nothing (first phase)
**Requirements:** PLAT-01, PLAT-02, PLAT-03, SCHM-01, SCHM-02, SCHM-03, SCHM-04, SCHM-05, SCHM-06, SCHM-07
**Success Criteria** (what must be TRUE):
1. User can launch the Electron app on Mac and it renders a shell window
2. App can send a prompt to Claude API and receive a streamed response (proving token management works)
3. Contract schema validates a sample requirement artifact (use case with acceptance criteria, constraints, priority, feature ID)
4. Schema accepts freeform text and progressively structures it without rejecting incomplete input
5. Schema exports as JSON Schema that an external tool can consume for validation
**Plans:** TBD
**UI hint:** yes

### Phase 2: BA Conversation Core
**Goal:** BA can have an AI-guided conversation that asks the right questions and produces structured requirements output conforming to the contract schema
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** BAWS-01, BAWS-02, BAWS-03
**Success Criteria** (what must be TRUE):
1. BA can start a conversation and the AI asks methodology-aware questions (stakeholder analysis, edge cases, constraints) rather than waiting for a blank prompt
2. Conversation produces a structured requirement artifact (use case with acceptance criteria) that passes schema validation
3. BA can decompose an epic into use cases into acceptance criteria through multi-turn guided conversation
**Plans:** TBD
**UI hint:** yes

### Phase 3: BA Workspace Completeness
**Goal:** BA workspace delivers standalone value that beats ChatGPT+docx — templates for fast starts, professional export, and bilingual support
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** BAWS-04, BAWS-05, BAWS-06, BAWS-07
**Success Criteria** (what must be TRUE):
1. BA can export a requirement artifact to docx that looks professional (headings, tables, formatting match manual Word quality)
2. BA can start from a template (BRD, PRD, use case) and the AI conversation adapts to that template structure
3. BA can switch UI language between Vietnamese and English, and the AI responds in the chosen language
**Plans:** TBD
**UI hint:** yes

### Phase 4: DEV Gate Enforcement
**Goal:** Developer's Claude Code agent stops at verification gates, shows what it did, compares against BA artifacts, and waits for approval before proceeding
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** DEVW-01, DEVW-02, DEVW-03, DEVW-04, DEVW-05, DEVW-08
**Success Criteria** (what must be TRUE):
1. DEV's coding agent stops at a gate after an implementation phase and cannot proceed without explicit approval
2. Gate displays what the AI implemented and how it maps to the relevant BA requirement artifact
3. Outside-voice AI reviewer flags drift between implementation and BA intent (informational by default, blocking only for critical drift)
4. DEV workflow installs into Claude Code as hooks/skills/rules from Continuum with minimal setup friction
**Plans:** TBD

### Phase 5: Traceability & Integration
**Goal:** Requirements, acceptance criteria, and implementation are linked end-to-end so changes propagate visibility across both surfaces
**Mode:** mvp
**Depends on:** Phase 2, Phase 4
**Requirements:** DEVW-06, DEVW-07
**Success Criteria** (what must be TRUE):
1. A traceability link connects a specific requirement to its acceptance criteria to the code changes that implement it
2. When a BA changes a requirement, impact analysis shows which downstream artifacts (code, tests) are affected
**Plans:** TBD

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|---------------|--------|-----------|
| 1. Foundation & Schema | 0/? | Not started | - |
| 2. BA Conversation Core | 0/? | Not started | - |
| 3. BA Workspace Completeness | 0/? | Not started | - |
| 4. DEV Gate Enforcement | 0/? | Not started | - |
| 5. Traceability & Integration | 0/? | Not started | - |

## Coverage

| Category | Requirements | Phase |
|----------|-------------|-------|
| Schema | SCHM-01, SCHM-02, SCHM-03, SCHM-04, SCHM-05, SCHM-06, SCHM-07 | 1 |
| BA Workspace | BAWS-01, BAWS-02, BAWS-03 | 2 |
| BA Workspace | BAWS-04, BAWS-05, BAWS-06, BAWS-07 | 3 |
| DEV Workflow | DEVW-01, DEVW-02, DEVW-03, DEVW-04, DEVW-05, DEVW-08 | 4 |
| DEV Workflow | DEVW-06, DEVW-07 | 5 |
| Platform | PLAT-01, PLAT-02, PLAT-03 | 1 |

**Mapped:** 25/25
**Orphaned:** 0

---
*Roadmap created: 2026-05-29*
