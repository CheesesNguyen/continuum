# Roadmap: Continuum

**Created:** 2026-05-29
**Rewritten:** 2026-11-25 after host-agnostic pivot (previous 5-phase Electron roadmap in git history)
**Granularity:** standard
**Mode:** mvp
**Phases:** 7
**Coverage:** 46/46 v1 requirements mapped

## Phases

- [ ] **Phase 1: Protocol & CLI Core** - Contract, Test Spec, Decision and Workflow-state formats plus a deterministic `continuum` CLI, validated against a real BA document — *close-out: SC1–SC5 done, SC6 partial*
- [ ] **Phase 2: BA Workflow on Claude Code** - BA produces a Contract inside Claude Code (reference Adapter) without touching git
- [ ] **Phase 3: Kiro Adapter & Host Switch** - Second host proves the shared core is host-agnostic before more is built on it
- [ ] **Phase 4: Review, Sign-off & Handoff** - Confluence review loop, verified Sign-off, Contract Ready and Handoff with Jira mirror
- [ ] **Phase 5: DEV Workflow & Gates** - Autonomous DEV Workflow with Gates, Escalations and the CI backstop — *code complete; SC5–SC7 shown by tests, live SC1–SC4 waiting on the manual check*
- [ ] **Phase 6: Tester Workflows** - Independent Test Design and Verify with Defect routing — *code complete and merged to master; SC3 and the routing part of SC4 shown by tests, live SC1, SC2, SC4 waiting on the manual check; SC5 eval clause not attempted*
- [x] **Phase 6.1: Trial Fixes** (inserted) - Fix what the first trial on a real repo and the sample flow found — *done on branch `phase6.1-trial-fixes`, not merged; CLI fixes shown by tests, skill changes not shown with a live agent*
- [ ] **Phase 7: Codex, Antigravity & End-to-End** - Remaining Adapters and the V1 end-to-end scenario across host combinations

## Phase Details

### Phase 1: Protocol & CLI Core
**Goal:** The shared language between Roles exists as validated formats, and a CLI performs every state transition and Gate check without an LLM
**Mode:** mvp
**Depends on:** Nothing (first phase)
**Requirements:** CTRT-01, CTRT-02, CTRT-03, CTRT-04, CTRT-05, CTRT-06, CTRT-07, CTRT-08, CTRT-09, CTRT-10, CTRT-11, CLI-01
**Success Criteria** (what must be TRUE):
1. A real BA document from the founder's organisation (the `directory-search` source, anonymised), restructured end-to-end by hand into the Contract format, can be meaningfully verified against by a coding agent (design-doc assignment #4) — **Done** (P1-21 manual check passed 2026-11-30: three isolated fresh sessions, 8/8 seeded drifts found by exact ID in every run, no invented IDs, 5/5 questions correct; see `docs/validation/criterion-1.md`)
2. `continuum` validates a sample Contract and rejects one that fails the Readiness Gate with a clear reason per failing item — **Done** (P1-12, P1-13, P1-21 automated part)
3. Publishing creates an immutable Contract Version; editing content afterwards produces a new not-Ready version — **Done** (P1-14, P1-15)
4. Workflow state round-trips through repo files only — deleting all host-side session data loses nothing — **Done** (P1-16)
5. All formats export as JSON Schema consumable by an external validator — **Done** (P1-17)
6. Two consecutive Contract Versions built from a real document pair (the `room-booking-series` source, two consecutive revisions, series rules slice) are classified Change vs Clarification by the CLI matching the BA-confirmed answer — **Partial** (P1-18..P1-20: matches the draft oracle; waiting on BA confirmation)

### Phase 2: BA Workflow on Claude Code
**Goal:** A BA working in Claude Code goes from a vague request to a Contract that passes the Readiness Gate, never running git
**Mode:** mvp
**Depends on:** Phase 1
**Requirements:** BA-01, BA-02, BA-03, BA-04, EXT-01
**Success Criteria** (what must be TRUE):
1. BA starts the Workflow and the agent asks methodology-aware questions instead of waiting for a blank prompt
2. BA decomposes an epic into requirements and EARS-style ACs, and the result passes the Readiness Gate
3. BA asks "how does the system handle X today?" and gets an answer grounded in the codebase
4. Start / Publish / Update work end-to-end on a real remote with zero git commands typed by the BA
5. Replacing the Base Skill of one Slot with a custom skill (e.g. `/speckit.clarify` for Elicit) still produces a Contract that passes the same Gate
6. Each BA Base Skill passes its eval on the real BA document

### Phase 3: Kiro Adapter & Host Switch
**Goal:** The shared core runs unchanged on a second host, and a Workflow started on one host finishes on the other
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** HOST-03, HOST-04
**Success Criteria** (what must be TRUE):
1. The BA Workflow runs in Kiro using the same skills, CLI and state files as in Claude Code
2. A BA starts a Contract in Kiro, switches to Claude Code mid-Workflow, and continues from the same Step with no re-explanation
3. Kiro specs are generated from the Contract and stay derived (editing them never changes the Contract)
4. Any change the shared core needed for Kiro is reviewed; if changes were heavy, the abstraction is fixed before Phase 4 starts

### Phase 4: Review, Sign-off & Handoff
**Goal:** Required Reviewers review and sign off on Confluence without git, and a Contract Ready version hands off to DEV and Tester automatically
**Mode:** mvp
**Depends on:** Phase 2
**Requirements:** REV-01, REV-02, REV-03, REV-04, REV-05, REV-06, REV-07, CLI-03, HND-01, HND-02
**Success Criteria** (what must be TRUE):
1. Publishing a Contract Version produces a comment-only Confluence page; reviewer comments come back to the BA's agent and each resolution becomes a Decision
2. A direct edit on the page is turned into a suggestion and overwritten by repo content; nothing is lost
3. A Sign-off written into the repo by an agent without a matching Confluence approval is rejected by the CLI
4. Two conflicting reviewer comments keep the Contract not-Ready until a Decision names the decider
5. When the last Required Reviewer signs off, the `.continuum/` PR auto-merges and the Jira story moves to Ready for Dev
6. A Contract Version exports to a professional docx

### Phase 5: DEV Workflow & Gates
**Goal:** After Handoff, a DEV's agent implements the feature autonomously, stopping only on Escalation, and CI enforces the protocol whatever host was used
**Mode:** mvp
**Depends on:** Phase 4
**Requirements:** DEV-01, DEV-02, DEV-03, DEV-04, DEV-05, CLI-02, EXT-03
**Success Criteria** (what must be TRUE):
1. DEV starts the Workflow in Claude Code with one command; phases with no drift pass their Gates without a human
2. A seeded drift (implementation contradicting an AC or a Decision) is caught at the Gate and raises an Escalation routed to the BA
3. The BA answers the Escalation in their own host; the answer becomes a Decision and the DEV Workflow resumes
4. An attempt by the DEV agent to edit a Tester test is blocked by the hook, and by `continuum verify` in CI when hooks are bypassed
5. `continuum verify` fails a PR that skips Contract Ready, leaves an Escalation open, or removes a Continuum Gate
6. Any requirement can be traced to its ACs, test cases and code changes
7. A plan whose phases leave an AC uncovered is rejected by the CLI; DEV Base Skills pass their eval

### Phase 6: Tester Workflows
**Goal:** The Tester designs tests from the Contract without seeing the code, and verification failures route to the right Role
**Mode:** mvp
**Depends on:** Phase 4, Phase 5
**Requirements:** TST-01, TST-02, TST-03, TST-04, TST-05, TST-06
**Success Criteria** (what must be TRUE):
1. After Handoff, the Tester produces a Test Spec that covers every AC, while DEV works in parallel
2. Automatable cases become runnable tests that DEV Gates execute
3. A Contract Change flags exactly the test cases linked to changed ACs
4. Verify records results; a failed case becomes a Defect linked to its AC and lands with DEV, BA or Tester according to its classification
5. Tester Base Skills pass their eval; no gating test contains a model-judged assertion

### Phase 6.1: Trial Fixes (inserted)
**Goal:** Fix what the first trial on a real repo and the sample flow found, and nothing else
**Mode:** mvp
**Depends on:** Phase 6
**Plan:** `phases/06.1-trial-fixes/PLAN.md` (verdict table, founder decisions, known limits)
**Shown by tests:** the CLI fixes (B1, B6a, B7, N1, S1 to S6)
**Not shown:** the skill changes (B2, B5, and the skill parts of S1, S4 and N1) with a live agent; CI has never run
**Accepted limits:** GitHub only (B3); no .NET test project (B4)

### Phase 7: Codex, Antigravity & End-to-End
**Goal:** All four hosts are supported, and the V1 end-to-end scenario passes across host combinations
**Mode:** mvp
**Depends on:** Phase 3, Phase 6
**Requirements:** HOST-01, HOST-02, HOST-05, EXT-02
**Success Criteria** (what must be TRUE):
1. Each of the four hosts installs Continuum with one command
2. Claude Code, Kiro and Codex block DEV edits to Tester tests in-host; Antigravity relies on CI for the same rule
3. A team skill in `.continuum/skills/` is available on all four hosts; a personal skill missing on the new host falls back to the Base Skill
4. **V1 done:** BA writes a Contract on host A → Sign-off on Confluence → Handoff → DEV on host B hits an Escalation → BA answers → DEV switches to host C and finishes → CI green; passes for host combinations across all four (Tester on any one host)

## Progress

| Phase | Plans Complete | Status | Completed |
|-------|---------------|--------|-----------|
| 1. Protocol & CLI Core | P1-01..P1-21 done; P1-22 in review | Close-out (SC1–SC5 done, SC6 partial, CI not yet run) | - |
| 2. BA Workflow on Claude Code | 0/? | Not started | - |
| 3. Kiro Adapter & Host Switch | 0/? | Code complete; SC1 and SC2 not shown, waiting on the manual Kiro check | - |
| 4. Review, Sign-off & Handoff | 0/? | Code complete and merged (about 3,068 tests, 99% line coverage); SC3 and SC4 shown by tests; SC1, SC2, SC5 and SC6 not shown, waiting on the manual check against a real Confluence, Jira and Word (`docs/ba-test/kiem-tra-review.md`) | - |
| 5. DEV Workflow & Gates | 21/21 tasks (on branch, not merged) | Code complete (3,768 tests, 98.44% line coverage); SC5, SC6 and SC7 shown by tests (SC7's eval clause not attempted, no Evals); live parts of SC1 to SC4 and SC5 by hand not shown, waiting on `docs/ba-test/kiem-tra-dev.md`; CI template inactive (Actions off) | - |
| 6. Tester Workflows | 0/? | Not started | - |
| 6.1. Trial Fixes | 8/8 tasks (on branch, not merged) | Done and reviewed (4,530 tests pass, 98.05% line coverage); skill changes not shown with a live agent; CI never run | 2026-12-31 |
| 7. Codex, Antigravity & End-to-End | 0/? | Not started | - |

## Coverage

| Category | Requirements | Phase |
|----------|-------------|-------|
| Contract & Protocol | CTRT-01 … CTRT-11 | 1 |
| CLI | CLI-01 / CLI-03 / CLI-02 | 1 / 4 / 5 |
| BA Workflow | BA-01 … BA-04 | 2 |
| Review & Sign-off | REV-01 … REV-07 | 4 |
| Handoff | HND-01, HND-02 | 4 |
| DEV Workflow | DEV-01 … DEV-05 | 5 |
| Tester Workflow | TST-01 … TST-06 | 6 |
| Extensibility | EXT-01 / EXT-03 / EXT-02 | 2 / 5 / 7 |
| Host Adapters | HOST-03, HOST-04 / HOST-01, HOST-02, HOST-05 | 3 / 7 |

**Mapped:** 46/46
**Orphaned:** 0

---
*Roadmap created: 2026-05-29*
*Last updated: 2026-12-31 — Phase 6.1 done on its branch, not merged (F-07)*
