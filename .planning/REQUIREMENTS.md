# Requirements: Continuum

**Defined:** 2026-05-29
**Rewritten:** 2026-11-25 after host-agnostic pivot (previous version in git history)
**Core Value:** When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every Gate — catching drift before it compounds into rework.

Terms are defined in [GLOSSARY.md](../GLOSSARY.md).

## v1 Requirements

### Contract & Protocol

- [ ] **CTRT-01**: Contract format lives in `.continuum/` in the code repo, with stable IDs for feature, requirements and acceptance criteria
- [ ] **CTRT-02**: Requirements are user stories (who, what, why) with a priority and a statement of how each is tested on its own; priority is P1/P2/P3; a constraint (performance, permission) is a Requirement stated through ACs; acceptance criteria are written in EARS-style syntax so each one is testable; priority and independent test may be AI-inferred and BA-confirmed
- [ ] **CTRT-03**: Each published Contract Version is an immutable snapshot; Review, Sign-off and Handoff always reference a specific version
- [ ] **CTRT-04**: Every Contract item records provenance (BA stated vs AI inferred and BA-confirmed)
- [ ] **CTRT-05**: Decision format records what was decided, who raised it, who decided, why, and what was rejected
- [ ] **CTRT-06**: Readiness Gate checks mechanically: every AC in a recognised EARS pattern, no Open Questions or unresolved reviewer conflicts, every requirement identified and covered by at least one AC, every Field fully described (type, mandatory, limits, format, default), every Message an AC refers to exists and every Message is used, every AI-inferred item confirmed. It checks form, not meaning; ambiguity is left to Required Reviewers
- [ ] **CTRT-07**: Contract Ready = Readiness Gate passed + Sign-off from every Required Reviewer on that version; any Change produces a new, not-Ready version; a version whose differences are all Clarifications inherits Contract Ready and Required Reviewers are notified
- [ ] **CTRT-08**: Post-Ready edits are classified as Clarification (no AC pass/fail outcome changes; published as a new version that keeps Contract Ready without fresh Sign-off) or Change (new version, fresh Sign-off, in-flight build pauses at next Gate); the CLI classifies any edit to AC wording, constraints or scope as a Change by default, the BA may downgrade it to a Clarification only with a stated reason, and any Required Reviewer can escalate a Clarification to a Change
- [ ] **CTRT-09**: Workflow state (current Step, Gate results, Escalations, Defects, Sign-off records) is stored as files in the repo
- [ ] **CTRT-10**: All formats (Contract, Test Spec, Decision, Workflow state) export as JSON Schema
- [ ] **CTRT-11**: A Requirement may list Fields (structured: type, mandatory, limits, format, default) and a Contract holds a Message catalogue (errors, notices, email templates) that ACs refer to by ID; mockups, design links, background and outside documents are Supporting material, never checked by a Gate; an outside document a Requirement depends on that does not exist yet is an Open Question

### CLI

- [ ] **CLI-01**: `continuum` CLI performs every state transition and Gate check deterministically, with no LLM calls
- [ ] **CLI-02**: `continuum verify` runs in CI and fails a PR that merges feature code without a Contract Ready version, with open Escalations, with failing Tester tests, with non-Tester edits to Tester tests, or with removed/loosened Continuum Gates
- [ ] **CLI-03**: CLI talks to Confluence and Jira over REST with the user's own token (no Continuum server)

### BA Workflow

- [ ] **BA-01**: BA Workflow guides requirements analysis through three Slots — Elicit (coverage scan over a fixed taxonomy, one question at a time with a recommendation, inferred items marked AI-inferred, unsettled points recorded as Open Questions), Decompose (epic → requirement → AC with a self-review for ambiguity, duplication, conflict and coverage gaps) and Resolve Review (each comment → Decision) — and produces a Contract
- [ ] **BA-02**: BA never runs git: Start / Publish / Update Steps let the Host Agent pull, branch, commit, push and open PRs; Contract merge conflicts are asked in business terms
- [ ] **BA-03**: BA can ask questions about current system behaviour and get answers read from the codebase
- [ ] **BA-04**: Workflow converses in the BA's chosen language (Vietnamese or English)

### Review & Sign-off

- [ ] **REV-01**: Publishing a Contract Version creates/updates a Confluence page, restricted to comment-only where permissions allow
- [ ] **REV-02**: BA's agent pulls comments in; BA resolves each into a Decision; unresolved comments carry forward to the next version labelled with their origin version
- [ ] **REV-03**: Direct edits to the Confluence page are diffed into suggested changes for the BA and the page is re-published from the repo
- [ ] **REV-04**: Project configures Required Reviewers; Tester is mandatory by default; organisations may add reviewers but not remove the Tester
- [ ] **REV-05**: Sign-off counts only when verified on Confluence from the reviewer's own account for that exact version; the repo record is a mirror and a new version invalidates prior Sign-offs
- [ ] **REV-06**: Conflicting reviewer feedback blocks readiness until a Decision names who decided; projects may designate a tie-breaker
- [ ] **REV-07**: A Contract Version can be exported to docx for organisations that need a paper sign-off

### Handoff

- [ ] **HND-01**: Handoff happens when a Contract Ready version is merged to the main branch; PRs touching only `.continuum/` auto-merge once the version is Ready
- [ ] **HND-02**: Jira is mirrored one-way: the feature story moves to Ready for Dev on Handoff, and Escalations and Defects are mirrored as issues assigned to the owning Role

### DEV Workflow

- [ ] **DEV-01**: DEV starts the DEV Workflow from their own Host Agent: plan → phase breakdown → implement per phase → Gate after each phase; each phase declares the ACs it completes and the CLI checks that the phases together cover every AC
- [ ] **DEV-02**: Gates run autonomously: a fresh-context reviewer checks each phase against the Contract and its Decisions; passing Gates continue without a human
- [ ] **DEV-03**: Serious drift or a question the Contract cannot answer raises an Escalation: Workflow stops, question is recorded and routed to the owning Role, the answer becomes a Decision (or a Change), and the Workflow resumes
- [ ] **DEV-04**: DEV Gates run the Tester's automated tests; DEV-side agents cannot edit them, and a disputed test becomes an Escalation to the Tester. DEV's own unit tests are allowed but never count as AC evidence
- [ ] **DEV-05**: Traceability links requirement → AC → test case → code changes

### Tester Workflow

- [ ] **TST-01**: Test Design Workflow produces a Test Spec from a Contract Version after Handoff, in parallel with DEV, without reading the implementation
- [ ] **TST-02**: Each test case has a stable ID, linked AC(s), type (happy path / boundary / error), preconditions, steps, expected result and provenance; the Test Spec is versioned to a Contract Version
- [ ] **TST-03**: Test Spec readiness: every AC has at least one case and every case references an existing AC; a Contract Change flags affected cases for review
- [ ] **TST-04**: Automatable cases are written as runnable, deterministic tests (no model-judged assertions) in the repo's existing framework (Playwright Test if none) under a Continuum-owned directory; the Tester may exercise the running app black-box but never reads source, and a missing locator or accessible name becomes an Escalation to DEV
- [ ] **TST-05**: Verify Workflow runs automated and manual cases and records results in the repo
- [ ] **TST-06**: Each failed case becomes a Defect linked to its AC and classified as code fault (→ DEV), requirement gap (→ BA, via Clarification/Change) or wrong test (→ Tester)

### Extensibility

- [ ] **EXT-01**: Every Step with a method to choose is a Slot (inputs, required output, closing Gate) with a Continuum Base Skill — V1: BA Elicit, Decompose, Resolve Review; DEV Plan, Implement phase; Tester Test Design, Automate. A non-replaceable Workflow Skill per Role drives Steps, Gates and Escalations; Gate reviewer and Defect triage prompts belong to it. Base Skills are distilled into self-contained `SKILL.md` files credited in `NOTICE` (ADR-0004), are written in the phase that builds their Role's Workflow, and each ships with an eval on real BA material
- [ ] **EXT-02**: Team skills in `.continuum/skills/` are installed into every supported Host Agent; personal skills live in the person's host and the Step falls back to the Base Skill after a Host Switch. Team bindings are declared in `.continuum/config`, personal bindings in a git-ignored local file; a bound skill fills exactly one Slot, receives a Slot Brief, and its output is schema-checked by the CLI — anything the Workflow Skill reformats is marked AI-inferred
- [ ] **EXT-03**: Organisations can add Steps/Gates or tighten existing Gates, but cannot remove or loosen Continuum's; a human Plan-approval Gate ships as an optional Gate, off by default

### Host Adapters

- [ ] **HOST-01**: Tier 1 Adapter (skills, AGENTS.md wiring, CLI, repo state) for Claude Code, Kiro, Codex and Antigravity
- [ ] **HOST-02**: Tier 2 Adapter (blocking `PreToolUse` hooks, fresh-context reviewer subagent) for Claude Code, Kiro and Codex
- [ ] **HOST-03**: Host Switch: an in-progress Workflow resumes on a different Host Agent with no loss of state
- [ ] **HOST-04**: Kiro Adapter generates Kiro specs (`.kiro/specs/`) from the Contract as derived files
- [ ] **HOST-05**: Each Adapter installs with one command per host

## v2 Requirements

- **V2-01**: Tier 2 Adapter for Antigravity (pending hooks behaviour in auto-approve mode)
- **V2-02**: Unattended DEV Workflow runs triggered on Handoff (CI / headless host, org API key)
- **V2-03**: MCP server as a thin wrapper over the CLI
- **V2-04**: Features spanning multiple repos (product repo holding Contracts)
- **V2-05**: Product acceptance (UAT) reusing Contract ACs and the Test Spec
- **V2-06**: Test-management tool integration (Xray, Zephyr)
- **V2-07**: Additional Review Surfaces (SharePoint / Word online)
- **V2-08**: PM View
- **V2-09**: Adapter for non-technical BAs who don't use an agent

## Out of Scope

| Feature | Reason |
|---------|--------|
| Own desktop/web app | Continuum runs inside Host Agents (ADR-0001) |
| Continuum-operated servers, hosted sync, dashboards | V1 is workflows + Adapters + CLI only |
| Two-way content sync with Confluence/Jira | Review Surface and notification only (ADR-0002) |
| User-defined Workflows / general workflow engine | Protocol is fixed; only add/tighten (ADR-0003) |
| General-purpose project management (Gantt, sprints) | Jira owns this; Continuum only mirrors status into it |
| Wiki/knowledge base | Confluence owns this |
| Code generation as a Continuum feature | Host Agents do this; Continuum provides structure and checks |
| Performance and security testing | Narrow Tester scope for V1 |
| Chat/messaging between Roles | Escalations go through repo + Jira mirror |
| Real-time multi-user editing | Single editor of Contract content (BA's agent) |
| SSO/SAML, self-hosted, free tier | Post-validation |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| CTRT-01 … CTRT-11 | 1 | Pending |
| CLI-01 | 1 | Pending |
| BA-01 … BA-04 | 2 | Pending |
| EXT-01 | 2 | Pending |
| HOST-03, HOST-04 | 3 | Pending |
| REV-01 … REV-07 | 4 | Pending |
| CLI-03 | 4 | Pending |
| HND-01, HND-02 | 4 | Pending |
| DEV-01 … DEV-05 | 5 | Pending |
| CLI-02 | 5 | Pending |
| EXT-03 | 5 | Pending |
| TST-01 … TST-06 | 6 | Pending |
| HOST-01, HOST-02, HOST-05 | 7 | Pending |
| EXT-02 | 7 | Pending |

**Coverage:**
- v1 requirements: 46 total
- Mapped to phases: 46
- Unmapped: 0

---
*Requirements defined: 2026-05-29*
*Last updated: 2026-11-25 — rewritten after host-agnostic pivot; Slots and Base Skills settled (ADR-0004)*
