# Domain Pitfalls

**Domain:** Host-agnostic workflow protocol for BA, DEV and Tester
**Researched:** 2026-05-29
**Revised:** 2026-11-25 after host-agnostic pivot. Electron-specific pitfalls (memory bloat, auto-update/code signing, single-window) and platform token-cost pitfalls were removed; previous version in git history.
**Overall confidence:** MEDIUM-HIGH

Phase numbers refer to the 7-phase [ROADMAP](../ROADMAP.md).

## Critical Pitfalls

### Pitfall 1: Gate Reviewer Cost Burns Users' Host Quota

**What goes wrong:** Every DEV Gate runs a fresh-context reviewer on the user's own host plan. On Claude/Antigravity/Codex 5-hour and weekly limits, a feature with many phases exhausts quota early. Users disable Gates to save quota — or blame Continuum for "running out of tokens", the exact pain that motivated Host Switch.

**Prevention:**
- Keep reviewer context narrow: the phase diff + the relevant ACs and Decisions, not the whole Contract or repo
- Do every mechanical check in the CLI first; call the reviewer only on what code cannot judge
- Measure tokens per Gate during Phase 5 and publish a per-feature estimate
- Let Host Switch be the escape hatch, not the norm

**Phase:** 5 (reviewer design). Formats in Phase 1 should make "relevant ACs for this phase" cheap to select.

---

### Pitfall 2: Contract Format Too Rigid — or Too Loose

**What goes wrong:** Too rigid: BAs draft elsewhere and transcribe, or fight the Readiness Gate. Too loose: DEV Gates and Tester design have nothing precise to check against.

**Prevention:**
- Progressive structuring in the BA Workflow: narrative first, AI extracts structure, Readiness Gate only at Publish
- Validate the format with a real BA document before any Workflow code (Phase 1 success criterion 1)
- EARS-style ACs give precision without forcing a heavy template

**Phase:** 1 (critical window), 2.

---

### Pitfall 3: AI-Inferred Requirements Pass as BA Intent

**What goes wrong:** The BA's agent fills gaps with plausible ACs or constraints the BA never stated. After Handoff, DEV Gates and Tester treat them as ground truth.

**Prevention:**
- Provenance on every Contract item (BA stated / AI inferred / BA confirmed); Readiness Gate fails on unconfirmed inferences
- Show provenance in the Confluence page so reviewers see what the AI added
- DEV Gate reviewer cites provenance when flagging drift

**Phase:** 1 (format), 2 (BA Workflow UX), 4 (review page).

---

### Pitfall 4: Gates Become Bureaucracy — or Rubber Stamps

**What goes wrong:** With autonomy after Contract Ready, the risk flips: noisy Escalations interrupt BAs and DEVs for trivia (they start ignoring them), or the reviewer passes everything (Gates catch nothing; the product has no value).

**Warning signs:** Escalation rate high with most answered "as already specified"; Gate pass rate ~100% with Defects later found by Tester.

**Prevention:**
- Escalate only on serious drift or questions the Contract truly cannot answer; log minor findings without stopping
- Track "Defects that a Gate should have caught" as the core quality metric (design-doc Compass: measure what Gates catch)
- Seed known drifts in tests (Phase 5 success criterion 2)

**Phase:** 5, 6.

---

### Pitfall 5: Forgeable Approvals and Sign-offs

**What goes wrong:** An agent writes "signed off" into a repo file, edits a Tester test, or creates its own approval marker via shell. The protocol looks satisfied while nobody approved anything.

**Prevention:**
- Sign-off counts only when confirmed on Confluence from the reviewer's own account for that exact Contract Version
- Tester-owned test paths protected by hooks *and* by `verify` in CI (blame/author check, CODEOWNERS)
- No approval may be represented solely by a file an agent can write

**Phase:** 4 (Sign-off), 5 (`verify`).

---

### Pitfall 6: Host Switch Corrupts or Forks State

**What goes wrong:** Two hosts (or a host and a teammate) write the same state file; a half-finished Step is resumed twice; merge conflicts in `.continuum/` that a BA cannot resolve.

**Prevention:**
- State split per Workflow / per feature; append-only logs where possible
- CLI owns all writes to state files (skills never hand-edit them) with explicit Step transitions
- Conflicts in Contract content explained to the BA in business terms, never as raw diffs
- Host Switch is an explicit success criterion from Phase 3 onward

**Phase:** 1 (state format), 3.

## Moderate Pitfalls

### Pitfall 7: Adapter Drift Across Four Hosts

**What goes wrong:** Each host has its own paths, hook formats and quirks (Kiro exit-code inconsistency, Codex hooks failing open, Kiro IDE unable to block at Stop, Antigravity hooks in Turbo unknown). Logic leaks into Adapters; four implementations diverge; hosts ship breaking changes.

**Prevention:**
- Adapters are wiring only; all logic in the CLI
- Nothing required for correctness may depend on hooks — CI repeats every rule
- Adapter test suite per host, re-run on host releases; record tested host versions
- If the shared core needs heavy changes for host #2 (Kiro), stop and fix the abstraction (Phase 3 criterion 4)
- Resist measuring progress by host count (design-doc Compass)

**Phase:** 3, 7.

---

### Pitfall 8: Confluence/Jira Cloud vs Data Center

**What goes wrong:** Built against Cloud REST APIs; the first bank customer runs Confluence/Jira Data Center on-prem with different endpoints, auth and permission models. Sign-off verification and page restrictions don't work.

**Prevention:**
- Decide supported editions before Phase 4; abstract the REST client behind a small interface if both are needed
- Validate with a target customer's actual instance early

**Phase:** 4.

---

### Pitfall 9: BAs Blocked by Git Permissions or Sandboxes

**What goes wrong:** Organisation forbids BA write access to the code repo; Codex's sandbox treats `.git` as read-only so every commit needs approval; corporate proxies break push. The "BA never touches git" promise fails at install.

**Prevention:**
- Default: BA can only open PRs; `.continuum/`-only PRs auto-merge when Contract Ready
- Read-only fallback where a DEV/Techlead merges
- Test the Codex sandbox behaviour early; Adapter configures rules for Continuum's git commands

**Phase:** 2, 7.

---

### Pitfall 10: Language Mixing in the Contract

**What goes wrong:** BA writes in Vietnamese, DEV/Tester agents and reviewers work in English, field names are English; translations introduce ambiguity in ACs.

**Prevention:**
- Schema keys always English; content in the BA's language
- Never auto-translate the authoritative Contract; translations, if any, are derived views
- Test Base Skills with real Vietnamese requirements

**Phase:** 1, 2.

---

### Pitfall 11: Format Versioning Breaks the Protocol

**What goes wrong:** A schema change makes old Contracts unreadable by newer CLIs (or vice versa), or a Gate silently passes because a field moved.

**Prevention:** Schema version in every file; additive-only within a major; `verify` refuses unknown major versions; compatibility tests across versions.

**Phase:** 1, ongoing.

## Minor Pitfalls

### Pitfall 12: Docx Export as Afterthought

Organisations that need paper Sign-off judge Continuum by the export. Design the template early and test it with real stakeholders (Phase 4).

### Pitfall 13: Overscoping the Gate Reviewer

Asking the reviewer to judge business correctness adds false positives and cost. Scope it to contradictions with ACs, Decisions and constraints; business correctness belongs to BA and Required Reviewers (Phase 5).

### Pitfall 14: Base Skills Weaker Than Users' Own Prompting

ADR-0003 lets people bring their own skills, but new teams judge Continuum by its Base Skills. If they are mediocre, the first impression is "worse than what I had" (Phases 2, 5, 6).

## Phase-Specific Warnings

| Phase | Likely Pitfall | Mitigation | Severity |
|-------|---------------|------------|----------|
| 1: Protocol & CLI | Format too rigid/loose (P2), no provenance (P3), state conflicts (P6), versioning (P11) | Validate with real BA doc; provenance + version fields; CLI-owned state | CRITICAL |
| 2: BA Workflow | Git friction (P9), weak Base Skills (P14), language (P10) | Hide git; dogfood with real BAs | HIGH |
| 3: Kiro + Host Switch | Adapter drift (P7), state forks (P6) | Wiring-only Adapters; Host Switch test | HIGH |
| 4: Review & Handoff | Forgeable Sign-off (P5), Cloud vs DC (P8), docx quality (P12) | Verify on Confluence; decide editions | CRITICAL |
| 5: DEV & Gates | Reviewer cost (P1), noise/rubber stamp (P4), test tampering (P5), overscoped reviewer (P13) | Narrow reviewer; seeded drift; CI checks | CRITICAL |
| 6: Tester | Gates missing what Tester finds (P4) | Track Gate-escaped Defects | HIGH |
| 7: Codex/Antigravity/E2E | Adapter drift (P7), Codex sandbox git (P9) | Per-host test suite; early sandbox test | HIGH |

## Sources

- Host behaviour: see [STACK.md](STACK.md) sources (official docs for Claude Code, Kiro, Codex, Antigravity)
- [Codex hooks — "useful guardrail, not a complete enforcement boundary"](https://learn.chatgpt.com/docs/hooks)
- [Kiro hook types (IDE Stop cannot block)](https://kiro.dev/docs/hooks/types/)
- [AI hallucination in structured outputs (arXiv)](https://arxiv.org/abs/2404.08189)
- [Preventing AI hallucinations in production](https://www.stack-ai.com/insights/prevent-ai-agent-hallucinations-in-production-environments)
