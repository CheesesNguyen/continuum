# State: Continuum

**Core Value:** When a DEV's coding agent implements a feature, it verifies against BA's structured intent at every Gate — catching drift before it compounds into rework.

## Current Position

**Phase:** 6.1 of 7 — Trial Fixes (inserted after Phase 6). Phases 1 to 6 have their code on master
**Plan:** `phases/06.1-trial-fixes/PLAN.md` (8 tasks F-01 to F-08, GATE 1 passed 2026-12-31)
**Status:** done and reviewed (F-07, 2026-12-31) on branch `phase6.1-trial-fixes`, **not merged**. It fixes what the first trial on a real repo and the sample flow found: a DEV pull request for a feature that is not on the base fails `verify`; the Readiness Gate is checked at `dev start`, `dev resume` and in `verify` (`dev/readiness-failed`, `verify/readiness-failed`); `dev resume` moves a DEV to a new Change from any Step; `publish` commits the review record; smaller fixes in `status`, `trace`, `dev start`, `tester start` and the help
**Shown by tests:** every CLI fix above
**Not shown:** the skill changes are text only, no live agent has run them (new lines in `docs/ba-test/kiem-tra-review.md`, `kiem-tra-dev.md`, `kiem-tra-tester.md`); the trial counts for no success criterion; the manual checks of Phases 3 to 6 are still open
**Quality:** 4,531 tests (4,530 pass, 1 skipped), coverage 98.05% lines / 92.57% branches (threshold 80%); lint, typecheck and Prettier clean; field reference in `docs/formats.md`
**CI:** has never run: GitHub Actions is disabled on the private remote by the founder's choice. Local evidence only: the Node suite, and a local `bun-darwin-arm64` binary that gave the same output as Node for `verify`, `trace`, `dev start` and `dev resume` (2026-12-31)

## Performance Metrics

| Metric | Value |
|--------|-------|
| Plans completed | 0 (Phase 1 plan in close-out) |
| Plans failed | 0 |
| Repair attempts | 0 |
| Phases completed | 0/7 |

## Accumulated Context

### Key Decisions

See PROJECT.md Key Decisions and docs/adr/. Roadmap-level:

| Decision | Phase | Rationale |
|----------|-------|-----------|
| Schema-first build order | Roadmap | Formats are the protocol; wrong formats = late architectural failure |
| Second host (Kiro) right after BA Workflow | Roadmap | Validate host-agnostic abstraction while the surface is small |
| Claude Code is the reference Adapter for Phases 2, 4, 5, 6 | Roadmap | Fully verified hooks/subagents; other hosts follow |

### Phase 1 decisions after GATE 1 (Waves 3–5 and review fixes)

GATE 1 decisions are in `phases/01-protocol-cli-core/PLAN.md`. These came later and changed the plan or the formats:

| Decision | Where | Why |
|----------|-------|-----|
| An unchanged `publish` exits 0 (`nothing to publish`, `unchanged: true` in JSON), not a refusal with exit 3 | Wave 5 (P1-16) | Re-running publish is safe and idempotent; an agent should not treat "nothing to do" as an error |
| `publish` checks `state/` is writable before writing `vN`, then appends the Gate result to `state/ba.yaml`; `check` never writes | Wave 5 review MEDIUM-3 | A version must never be written without its Gate result |
| `status` recomputes the Readiness Gate from each snapshot; the stored `readiness` summary is display-only | P1-15 | An agent can write that file |
| `VerifiedSignoff` has no factory in `src/`; a guard test fails on any other use or cast | P1-15, review L3 | A repo Sign-off record can never make a version Contract Ready |
| An `ai-inferred` classification Decision never applies (`classification/ai-inferred`, kind `gate`) | Wave 5 review (diff fixes) | An agent must not be able to downgrade a Change to a Clarification on its own |
| `decision/created-at-date`: `createdAt` must be a real instant on the UTC day in the Decision's ID | Wave 5 review (diff fixes) | Classification Decisions are ordered by `createdAt`; a future or impossible date would reorder them |
| Two classification Decisions with the same `createdAt` for one item are always an error (`classification/same-time`); the item stays a Change, and no later Decision hides the tie | P1-19, Wave 5 review (diff fixes) | The random ID suffix is not time order |
| `classification/unknown-version` and `classification/item-not-in-diff` replace the dangling-reference check on `classification.items` | P1-19 | Items are checked against the diff of the two named versions |
| Decision `resolves`/`relatesTo` may name items from any published version | P1-14 | Decisions are permanent history; removing an item from the draft must not break them |
| The Contract Version hash covers `{ contract, decisions }`; Decisions are never deleted or edited once listed | P1-14 | An edited published Decision is detected |
| Message kind `ui-text`; Field `limits` must fit the Field type; an empty Contract fails the Gate | P1-12, P1-13 | Found while restructuring the real documents |
| Shared CLI helpers (`src/cli/load-feature.ts`, `src/render/plural.ts`) with byte-identical output | Wave 5 review MEDIUM-5 | Duplicated loading and refusal logic in three commands |

### Open TODOs

- [x] **SC1 manual check (P1-21)** — passed 2026-11-30. Three isolated, fresh Claude Code sessions (Sonnet) each got only a Contract, its Decisions and a code module. In every run, the agent found 8/8 seeded drifts by their exact Contract IDs, invented no IDs, flagged no decoys and answered 5/5 Contract questions correctly. The founder signed the fidelity review of the answer key. Two earlier rounds did not count: the prompt and scorer were fixed after the first, and in the second one run used shorthand IDs, which the criterion forbids. An operator agent ran the sessions through an isolated headless session (the founder's decision), following `docs/validation/criterion-1.md`. The scoring rules changed along the way; see "How a run is scored" and "Method note (2026-11-30)" there
- [x] **P2-28 scorer review of the Phase 2 eval kits** — closed 2026-12-01. An independent review found 1 CRITICAL, 9 HIGH, 9 MEDIUM and 7 LOW issues and wrote 27 attack probes; the fixes went through 4 rounds, each with an Opus recheck and an independent Sonnet re-run. Final state from real exit codes: 171 samples score as expected (Elicit 22, Decompose 21, Resolve Review 13, BA-03 32, e2e 72, plus 11 idle); 26 of 27 probes caught, the last allowed by the approved citation rule; every honest dry run scores as before. The founder signed the scorer key parts on 2026-12-01 (signed; contents not recorded here). Accepted known limits for W4, none of which lets a gamed run pass without a hand check: a generic Elicit question goes to the hand check and the reviewer rejects it; some requests to run a command go to the hand check instead of an automatic FAIL; a question with more than 3 parts loses the parts over 3; a simulated BA that volunteers a fact can cost the skill one fact
- [~] **W4 counted runs (P2-29 to P2-34)** — started 2026-12-01 on the freeze `813b537` (budget cap $300), then **stopped by the founder** in favour of real BAs testing the skills (`docs/ba-test/huong-dan-test.md`). No counted Eval has a result; Phase 2 SC1–SC6 are not yet shown by Eval
- [ ] **BA answers for the SC6 oracle** — a BA confirms `test/fixtures/features/room-booking-series/expected-classification.yaml` (`confirmedBy`, `confirmedOn`, `status: confirmed`); the downgrade candidates become Decision files only after that. The BA question list (18 questions: the 11 classification questions plus 7 on the Vietnamese sentence patterns) is ready for the founder to send — blocks SC6
- [x] **Private remote** — `github.com/CheesesNguyen/continuum` (private) exists, with `master` pushed at `6665c2f`
- [ ] **Enable Actions on the private remote and get a green CI matrix (deferred by the founder)** — CI (`.github/workflows/ci.yml`) has never run because Actions is disabled on the remote by choice; until it runs, only the local Node suite and the local `bun-darwin-arm64` binary are verified
- [ ] **Phase 2 format question: classifying the feature header** — `classification.items` accepts only Contract item IDs, so a Decision cannot downgrade or escalate an edit to `feature.title` or `feature.summary` (see docs/formats.md, Change vs Clarification)
- [ ] **BA review of the Vietnamese EARS labels** in `src/render/ears.ts`, including the optional-pattern keyword "Đối với trường hợp có" (GATE 1 decision 7)

- [ ] Verify Kiro `PreToolUse` block semantics (exit 2 vs any non-zero vs JSON) — needed by Phase 7
- [ ] Verify Kiro CLI V3 Stop-hook continuation — needed by Phase 7
- [ ] Verify Codex sandbox treats `.git` as read-only in `workspace-write` (would force approval on every BA commit) — needed by Phase 7, test early
- [ ] Verify Codex hooks fire in IDE extension and `codex exec`; whether Codex subagents get fresh context — needed by Phase 7
- [ ] Verify Antigravity hooks fire in auto-approve/Turbo mode — decides V2-01
- [ ] Confirm how a Confluence Sign-off is expressed and verifiable via REST (page approval app? label by reviewer? restricted comment?) — needed by Phase 4
- [ ] Confirm Confluence page restrictions can be set to comment-only via REST — needed by Phase 4
- [ ] Estimate token cost of the fresh-context Gate reviewer per phase on users' plans — Phase 5 ships without it; recorded by part A of `docs/ba-test/kiem-tra-dev.md`
- [ ] **Phase 6 manual check (waiting on the founder)** — run `docs/ba-test/kiem-tra-tester.md` (parts A to E: a Tester in their own clone with `install claude-code --role tester`, a DEV, a person playing the BA, a merger) and fill `docs/validation/phase6-manual-check.md`. Until then the live parts of Phase 6 SC1, SC2 and SC4, and the merger's hand `verify` with CI off, are not shown
- [ ] **Phase 5 manual check (waiting on the founder)** — run `docs/ba-test/kiem-tra-dev.md` (parts A to E, about 2 hours, a DEV, a person playing the BA, a merger) and fill `docs/validation/phase5-manual-check.md`. Until then the live parts of Phase 5 SC1 to SC4, and SC5 by hand, are not shown
- [x] Obtain real BA documents — received 2026-11-29, kept outside the repo in `~/Projects/SolidForge/continuum-private/` (raw, text, per-document analyses, denylist). Pilot: `directory-search` (end-to-end) + `room-booking-series` (two revisions, series slice, Change vs Clarification); three further documents reserved for Phase 2 Base Skill evals
- [ ] BA confirms the Change / Clarification classification of the `room-booking-series` v1→v2 differences before it is used as a test oracle — needed by Phase 1 (same item as "BA answers for the SC6 oracle" above)

### Open Questions (product)

- Pricing model (per-seat / per-team / license; open-core?)
- Vietnamese market first or global?
- How much BA reasoning happens in agent conversations vs meetings/Slack (design doc priority-one question, still unanswered)

### Blockers

None currently.

## Session Continuity

**Last session:** 2026-12-01 — P2-28 closed (scorer review fixed after 4 rounds, founder signed); W4 counted runs started (later stopped by the founder; see Open TODOs). Before that, 2026-11-30 — Wave 5 committed (`509fe39`); Phase 1 close-out (P1-22): audit, `--help` for every command, `docs/formats.md`, traceability in REQUIREMENTS.md
**Previous session:** 2026-11-29 — real BA documents analysed; Phase 1 decisions settled (ADR-0005 CLI, ADR-0006 YAML + EARS parts; Field, Message, Supporting material; CTRT-11); GATE 1 approved
**Phase 3:** planned (GATE 1 approved 2026-12-01, `phases/03-kiro-adapter/PLAN.md`). W1 (P3-01..P3-03) done: install split into shared and Claude Code parts with unchanged `install claude-code` output; Claude Code text moved from `continuum-ba` into `hosts/<host>/.../host.md`; one-way Kiro `requirements.md` renderer. 2,416 tests, line coverage ~99.3%. W2 (P3-05, P3-06) done, Opus review findings fixed: `install kiro` writes skills to `.kiro/skills/` and the shared `AGENTS.md` block; `export kiro-spec` writes a derived `requirements.md`, reports `edited: true` on overwrite, refuses symlinks; SC3 tests show no change to `.continuum/`; tsx and bun binary outputs match. ~2,484 tests, line coverage ~99.3%. W3 (P3-08..P3-10) done, final Opus review fixed: Host Switch tests on real git repos show the Workflow resumes with the same Step, Gates, unresolved Open Questions and `.continuum/` tree hash in either switch order; no Workflow command writes outside `.continuum/` and `.git/continuum/`; deleting either host's install changes no CLI output; a guard test finds no host name in the shared core. The `kiro-spec` option is now `--contract-version vN`. Vietnamese manual check script `docs/ba-test/kiem-tra-kiro.md` (about 45 minutes) and result record `docs/validation/kiro-manual-check.md`. Criterion 4 (shared core change) judged light by the review. ~2,509 tests, line coverage 99.36%. Phase 3 is code complete. **Phase 3 SC3 and SC4 shown. Phase 3 SC1 and SC2: not shown — waiting on the manual script (`docs/ba-test/kiem-tra-kiro.md`); Phase 3 stays open until a person runs it.** Nothing has run in Kiro.
**Phase 4:** code complete and merged with Phase 3; manual check pending. The CLI covers `review publish|record|pull|edits|map`, `ready`, `handoff plan`, `jira record` and `export docx`, plus a CI template under `templates/ci/github/` (not active, Actions is off). About 3,068 tests, 99% line coverage; nothing ran against a paid service. Shown by tests: SC3 (a forged Sign-off is rejected) and SC4 (two conflicting reviewer comments keep the Contract not Ready). Not shown: SC1, SC2, SC5 and SC6 wait for a person to run `docs/ba-test/kiem-tra-review.md` against a real Confluence, Jira and Word. Independent Opus reviews of each wave and an automated security review of each commit found real forgery, symlink, CI re-check and prompt-injection issues; all fixed. Accepted limits: the page body is not checked against the Contract Version (M2); a direct edit makes earlier Sign-offs stale (M5); with CI off, Sign-off protection rests on the DEV fetching the evidence before merge; a Review Surface downgrade of a Change is deferred; Data Center only for now.
**Phase 5:** code complete on branch `CheesesNguyen/phase5` (plan approved 2026-12-01, 21 tasks; W1 `321dd1f`, W2 `69458ac`/`0fc600f`, W3 up to the P5-21 review commit), merged to master (`f9b9e4f`) and pushed. The CLI has `dev start|plan|resume`, `gate brief|record`, `escalation answer`, `trace`, `hook pre-edit` and `verify` (10 rule codes); the skills `continuum-dev`, `continuum-plan`, `continuum-implement` and the Answer Escalation action in `continuum-ba`; `install claude-code --role dev` (read-only Gate reviewer subagent with `tools: Read, Grep, Glob`, PreToolUse hook in `.claude/settings.local.json`); an inactive CI template `templates/ci/github/continuum-verify.yml`; ADR-0009, `docs/setup/dev.md`, the synthetic `dev-demo` fixture and the Vietnamese manual script `docs/ba-test/kiem-tra-dev.md` with an empty result record `docs/validation/phase5-manual-check.md`. 3,768 tests (1 skipped), 98.44% lines / 93.79% branches; the local `bun-darwin-arm64` binary and tsx give the same smoke output for `dev`, `gate`, `trace`, `verify`, `hook pre-edit` and `install claude-code --role dev`. Three Opus wave reviews (P5-07, P5-14, P5-21) fixed two guard bypasses (Unicode case-fold alias, symlink-then-`..`). **Shown by tests: SC5, SC6, SC7** (and the mechanics of SC1 to SC4). **Not shown: the live parts of SC1 to SC4** (autonomous run in Claude Code, the reviewer catching seeded drift, the two-person Escalation round trip, the hook firing in Claude Code) and SC5 by hand with CI off; they wait for a person to run `docs/ba-test/kiem-tra-dev.md`. SC7's "DEV Base Skills pass their eval" is not attempted (founder rule: no Evals). Known limits: Gate results, phase file lists and Escalation files are agent-written (a deleted Escalation file hides itself from `verify`); with `dev.planApproval` or `dev.extraChecks` on, `verify` reports `verify/gate-missing` because no command records those Gates yet; plain `install claude-code` (no `--role`) now also ships the DEV skills, only the reviewer and hook need `--role dev`; the hook covers four Claude Code file tools, needs `continuum` on PATH and fails open; without CI the merge is only as safe as the merger running `verify`; the Kiro DEV host file is unverified; reviewer token cost per Gate is unmeasured until part A runs.
**Phase 6:** code complete and **merged to master** (`d6b9074`, pushed; founder asked to merge before the final review), final review P6-18 on master. Plan approved 2026-12-01 (18 tasks, 14 decisions). The CLI has `tester start|step|spec|status|results|escalate`, `hook pre-read`, `hook pre-edit` widened to Tester-owned paths, and `verify` rules `tester-scope`, `test-spec-not-ready`, `defect-open` plus a widened `tester-test-edited`; formats TestRun and TestResultsInput; the skills `continuum-tester`, `continuum-test-design`, `continuum-test-automate`, the DEV skill syncing the base before each Phase Gate and resuming on Defects, the BA skill answering a requirement-gap Escalation; `install claude-code --role tester` (PreToolUse `Read|Grep|Glob|NotebookRead` → `continuum hook pre-read`, never the DEV pre-edit hook); ADR-0010, `docs/setup/tester.md`, the synthetic `tester-demo` fixture and the Vietnamese manual script `docs/ba-test/kiem-tra-tester.md` with an empty record `docs/validation/phase6-manual-check.md`. P6-18 fixed one blocking finding: the read hook refused the Tester's own installed skill files under `.claude/skills/`, so the skill could not open its references in Claude Code. 4,426 tests (1 skipped), 98.04% lines / 92.46% branches. **Shown by tests: SC3, the routing part of SC4, the coverage rule of SC1, the case↔test link and Gate refusal of SC2, the model-judged heuristic of SC5.** **Not shown:** the agent designing blind and the hook firing live (SC1, part A), agent-written tests run at a live DEV Gate (SC2, part B), the agent's run and classification (SC4, part D), the merger's hand `verify` (part E). SC5's eval clause is not attempted (founder rule: no Evals). Known limits (full list in `docs/formats.md`, "Known limits of the Tester Workflow"): blind design is unprovable and the hook misses `Bash`, allows paths outside the repo and `.claude/skills/`, and fails open; the case↔test link is a text token; the model-judged check is an import heuristic; results and classifications are Tester-reported; a passing case closes a Defect of any version; a Tester PR may merge a spec on an older version or close a BA-owned companion Escalation; `tester results` can leave Defects behind on an ID clash; Tester tests reach the DEV only on sync; no passing Tester run is required to merge a DEV PR; the PR author is the Role check; the Kiro Tester text is unverified; `usage/not-built` is dead code.
**Next action:** founder: run `docs/ba-test/kiem-tra-tester.md` for Phase 6 and fill `docs/validation/phase6-manual-check.md`; also run (or have a DEV, a person playing the BA and a merger run) `docs/ba-test/kiem-tra-dev.md` on `continuum-sandbox` and fill `docs/validation/phase5-manual-check.md` (Phases 5 and 6 are both on master). Still open from before: real BAs testing the BA skills (`docs/ba-test/huong-dan-test.md`, replacing W4 simulated-BA Eval runs); send the BA question list

---
*State initialized: 2026-05-29*
*Last updated: 2026-12-31 (F-07 final Phase 6.1 review)*
