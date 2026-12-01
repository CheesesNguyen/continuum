# Phase 6 Plan: Tester Workflows

**Status:** Draft for GATE 1. Nothing here is approved yet.
**Created:** 2026-12-01 by an Opus member, from `master` at `f9b9e4f` (Phases 1 to 5 merged).
**Phase goal (ROADMAP):** "The Tester designs tests from the Contract without seeing the code, and verification failures route to the right Role."
**Mode:** mvp · **Depends on:** Phase 4 and Phase 5 (both merged; their live checks are still open and do not block this phase).
**Requirements:** TST-01..TST-06.
**Success criteria:** ROADMAP Phase 6, SC1–SC5. The SC5 clause "Tester Base Skills pass their eval" is dropped by the founder (no Evals).
**Read with:** GLOSSARY.md, ADR-0002, ADR-0003, ADR-0004, ADR-0007, ADR-0009, `docs/formats.md` (TestSpec, Defect, Escalation, `verify` inputs, Known limits of the DEV Workflow), the Phase 5 PLAN.

## Founder rules that bind this plan (2026-12-01)

1. **MVP.** A product the founder can present. Few tasks; a gap goes under "Known limits", not into a new task. **Reuse Phase 5 pieces** (the Tester-test folder and its guard, `trace`, git plans, the Escalation round trip, the hook command, `verify`) instead of building parallel ones.
2. **No Evals.** No skill Eval, no simulated-BA or simulated-Tester run, no scorer work. SC5's "pass their eval" is **not attempted** and is listed as a known limit. Tester skills are checked by the usual `test/skills/` rules only.
3. **Live parts go into one manual check script**, `docs/ba-test/kiem-tra-tester.md` (Vietnamese), with results in `docs/validation/phase6-manual-check.md` (English). Until a person runs it, every live part is **not shown** and the pitch says "chưa chứng minh".
4. **CI stays off.** The plan states how the Tester Workflow runs and what protects the merge without CI (see "Running without CI").
5. **Constraints.** CLI: no LLM SDK, no network, no process spawning. Runtime deps stay `commander`, `yaml`, `zod`, `docx`. **No change to eslint, package, tsconfig, vitest or prettier configs**: every new `src/` file sits in a folder an existing lint block covers. Adapters are wiring only. Host-agnostic core, Claude Code first; Kiro gets host text only, as in Phase 5.
6. **Every wave ends** with a Sonnet pitch update (`docs/pitch/tinh-nang.md`, Vietnamese), an Opus review, then a commit.
7. **At most 3 tasks in parallel**, never sharing a file. Hot spots (`src/cli/main.ts`, `docs/formats.md`) use the Phase 5 skeleton-first pattern.
8. **No private BA material.** The demo feature is synthetic; `check-anonymised.ts` runs on every new fixture and doc. Phase 7 (Codex, Antigravity, end to end) is out of scope.

## What already exists (do not redesign)

| Piece | Where | Phase 6 use |
| --- | --- | --- |
| `TestSpec` schema (`cases[]`: `id TC-NNN`, `acs`, `kind happy/boundary/error`, `title`, `preconditions?`, `steps`, `expected`, `automated?`, `provenance`), loaded from `test-spec.yaml`, AC references checked by `check` | `src/schemas/test-spec.ts`, `src/io/repo.ts`, `src/gate/integrity.ts` | Used as is. No new key. Becomes **written only by `tester spec`** |
| `Defect` schema (`acId`, `testCaseId`, `classification code-fault/requirement-gap/wrong-test`, `status open/fixed/rejected/closed`) and `defectOwner()` routing | `src/schemas/defect.ts`, `src/handoff/plan.ts` | Used as is; written only by `tester results` |
| `Escalation` schema (`raisedBy`, `ownerRole`, `origin {step, gate?}`, `relatesTo`, `status`) and its writer | `src/schemas/escalation.ts`, `src/io/escalation-write.ts` | Tester-raised Escalations, no schema change |
| `state/tester.yaml` path, `status` already prints the Tester Step | `src/io/layout.ts`, `src/cli/commands/status.ts` | Tester Steps added as a `check` rule |
| Tester-test folder `dev.testerTests.dir` (default `tests/continuum/`), `testers` logins, `isTesterTestPath`, `hook pre-edit`, `verify/tester-test-edited` | `src/schemas/config.ts`, `src/gate/tester-paths.ts`, `src/cli/commands/hook.ts`, `src/gate/verify-rules/paths-rules.ts` | Who is a Tester, and the folder the Tester writes. Extended to the Tester's `.continuum/` files |
| DEV Phase Gate runs the Tester tests (`testsPassed`; `not-run` refused once the folder holds tests); CI template runs `vars.CONTINUUM_TESTER_TEST_COMMAND` | `src/gate/dev-gate.ts`, `skills/continuum-dev/references/steps.md`, `templates/ci/github/continuum-verify.yml` | SC2 needs only that the tests reach the DEV branch and name their cases |
| `trace` (REQ → AC → test cases → phase → files) | `src/diff/trace.ts` | Already reads the Test Spec; shows SC2/SC3 for the demo |
| `diffContracts` / `classifyVersions` | `src/diff/` | SC3 impact on test cases |
| Git plans (sync, publish-like PR plan, Jira `upsert` ops), the character test | `src/plan/git-plan.ts` | Tester sync plan and Tester PR plan |

## Success criteria and how each is shown

"Test" = deterministic vitest on fixtures. "Script" = `docs/ba-test/kiem-tra-tester.md`, run by a person with Claude Code on the `continuum-sandbox` repo.

| SC | Criterion | Shown by a test | Needs the script | Status at the end of Phase 6 |
| --- | --- | --- | --- | --- |
| SC1 | After Handoff, the Tester produces a Test Spec that covers every AC, while DEV works in parallel | `tester start` takes the latest Contract Version on the base branch, whatever `state/dev.yaml` says; `tester spec` records a draft only when every AC has a case and every case names an existing AC (`test-spec/ac-uncovered`, `test-spec/unknown-ac`); a `dev/<feature>` and a `tester/<feature>` branch each pass `verify` on the same base (P6-02, P6-03, P6-08, P6-10). The read hook refuses `Read`/`Grep`/`Glob` outside the Tester's allowlist (P6-11) | In Claude Code, the Tester says "design tests for <feature>"; the agent writes a covering Test Spec from the Contract while a DEV session runs on the same feature; an attempt to read `src/` is refused by the hook (script part A) | Coverage rule **shown**; the agent designing blind **not shown** until part A runs |
| SC2 | Automatable cases become runnable tests that DEV Gates execute | `tester spec` and `verify` on a `tester/` PR fail `test-spec/automated-missing` when an `automated: true` case has no file under the Tester folder naming its ID; a file naming an unknown `TC-` ID fails `test-spec/test-unknown-case` (P6-03, P6-10). Phase 5 tests already show `gate record` refuses `not-run` once the folder holds tests | The Tester's agent writes the tests; the PR merges; the DEV's next Phase Gate runs them and a seeded bug makes `testsPassed: false` (script part B) | Link and Gate refusal **shown**; tests written by an agent and run at a live Gate **not shown** until part B runs |
| SC3 | A Contract Change flags exactly the test cases linked to changed ACs | Fully by tests: given the Test Spec's version and the latest base version, `tester status` lists exactly the cases whose AC was modified (any part except a provenance-only confirmation) or removed; new ACs show as uncovered; `tester spec` refuses to move the Test Spec to the new version unless every flagged case is named in `--reviewed` (P6-03, P6-08). A golden on the demo v1 → v2 | Once, on the demo, for the pitch (script part C) | **Shown** |
| SC4 | Verify records results; a failed case becomes a Defect linked to its AC and lands with DEV, BA or Tester by classification | `tester results` writes one TestRun and one Defect per failed case (`acId`, `testCaseId`, classification); `code-fault` → `ownerRole DEV` and `verify/defect-open` fails the DEV PR, and `dev resume` takes the DEV back to the phase that completes the AC; `requirement-gap` → a companion Escalation with `ownerRole: BA` that the Phase 5 answer path handles unchanged; `wrong-test` → Tester; a later passing run closes the Defect; Jira ops in the plan (P6-04, P6-09, P6-10) | The Tester's agent runs the automated and manual cases against the DEV's finished branch, with three seeded faults (one of each class); the Defects land with the right Role; the DEV resumes on the code fault; the BA answers the gap (script part D) | Routing **shown**; the agent's run and its classification **not shown** until part D runs |
| SC5 | Tester Base Skills pass their eval; no gating test contains a model-judged assertion | "Pass their eval": **not attempted** (founder rule 2). Model-judged assertions: the CLI has no LLM SDK (existing `deps-allowlist` test); `tester spec` and `verify` flag a Tester test file that imports a known LLM SDK package (`test-spec/model-judged`, heuristic, P6-03); the Tester skills forbid it (P6-14) | — | Heuristic check **shown**; the eval clause **not attempted** |

## The Tester must not see the code: what enforces it

Honest split, stated the same way in the skill, the docs and the pitch:

| Layer | What it does | What it cannot do |
| --- | --- | --- |
| **CLI (deterministic)** | Gives the Tester's agent everything it needs from `.continuum/` alone (Contract Version, Decisions, `tester status`). Checks the Test Spec only against the Contract (IDs, coverage). Checks Tester test files for case IDs and LLM imports. Protects Tester files from DEV PRs (`verify`). | Know what the agent read. A Test Spec copied from the code looks the same as one designed blind. |
| **Skill (asks)** | `continuum-tester` and `continuum-test-design` say: read only `.continuum/`, the Tester folder and top-level repo files (manifest, README, test config); never open source; exercise the running app or a public entry point black-box; a missing locator, accessible name or entry point is an Escalation to DEV, not a reason to read code. | Bind an agent that ignores it. |
| **Read hook (Tier 2, Claude Code only)** | `install claude-code --role tester` adds a PreToolUse hook on `Read`, `Grep`, `Glob`, `NotebookRead` that runs `continuum hook pre-read --host claude-code` and exits 2 for a path outside the allowlist, or a `Grep`/`Glob` with no path (whole repo). Symlinks resolved as in the Phase 5 hook fix. | Catch `Bash` (`cat src/x.ts`), other hosts, or a person pasting code. Fails open on bad input. |
| **Review (people)** | The Test Spec and Tester tests go through the Tester's own PR; Required Reviewers already include a Tester (Phase 4). | — |

Decision Q3 picks this split. The pitch says: "Tester được giới hạn đọc code bằng skill và hook trong Claude Code; CLI không chứng minh được agent đã không đọc code."

## Running without CI

1. **Tester PRs** (`tester/<feature>` → base) are merged by a person who runs the same `verify` command as Phase 5 (`docs/setup/dev.md`), with `--branch tester/<feature>` and `--pr-author <the Tester's login>`. Exit 0 means: the PR touches only Tester-owned paths, its author is a trusted Tester, and the Test Spec is ready (coverage, automated cases linked).
2. **DEV PRs** keep the Phase 5 hand check, which now also fails on an open `code-fault` or `requirement-gap` Defect on the base (`verify/defect-open`). Before merging a DEV PR the merger also runs the repo's Tester test command once on the PR head (one line added to `docs/setup/dev.md`), since nothing else runs it with CI off.
3. **In the hosts (advisory).** The DEV skill runs the Tester tests at each Phase Gate (Phase 5); the Tester skill runs them during Verify. Both are agent-run.
4. **With CI on later**, the existing `continuum-verify.yml` covers `tester/` PRs unchanged (it passes `head_ref` and the PR author); no template change.

The pitch says plainly: without CI, Tester results and the Defect gate are only as safe as the merger's habit.

## Design

### The Tester Workflow

One Workflow Skill, `continuum-tester`, Steps stored in `state/tester.yaml` (`role: Tester`, `workflow: tester`), on the branch `tester/<feature>`:

| Step | What happens | Gate at its end |
| --- | --- | --- |
| `design` | The Test Design Slot (Base Skill `continuum-test-design`) writes `.continuum/.work/test-spec.yaml` from the Contract Version and its Decisions only. `continuum tester spec <feature> --input <draft>` records `test-spec.yaml` | **Test Spec readiness** (CLI): every AC covered, every case's ACs exist, the spec names the Tester's Contract Version |
| `automate` | The Automate Slot (Base Skill `continuum-test-automate`) writes one or more tests per `automated: true` case under the Tester folder, in the repo's framework, each test's name containing its `TC-` ID. A missing locator or entry point → `continuum tester escalate` (to DEV); the case stays and is reported `blocked` at Verify | **Automation link** (CLI, re-run by `tester spec --check-tests`): every automated case named by a test file; no unknown `TC-` IDs; no LLM SDK import. Then the Tester PR (plan from `tester spec`) |
| `verify` | When the DEV's PR is open (`dev/<feature>` at `finish`), the skill runs the Tester test command against it (black-box: the running app or public entry point) and walks the manual cases with the person. `continuum tester results <feature> --input <file>` records a TestRun, Defects and companion Escalations | **Results completeness** (CLI): one result per case of the Test Spec; every `failed` result carries a classification |
| `done` | No open Defect owned by the Tester remains and the last run has no `failed` result | — |

Legal moves: `design → automate`; `automate → design` (the Tester revises cases); `automate → verify`; `verify → verify` (a re-run); `verify → design` (a Contract Change flagged cases); `verify → done`; `done → verify` (a new DEV push). Moves happen inside `tester spec` and `tester results` as `publish` does for the BA, plus `tester step` for the explicit ones (reusing the `step` move-table pattern).

**Parallel with DEV (SC1).** `tester start` reads the latest Contract Version on the base branch (the same "on the base branch = handed off" rule as `dev start`, ADR-0009) and never reads `state/dev.yaml`. The Tester's files (Test Spec, Tester tests, TestRuns, Defects, Tester-raised Escalations) and the DEV's files never overlap, so the two branches merge in either order.

**How Tester tests reach DEV Gates (SC2).** The Tester PR merges to the base. The `continuum-dev` skill now runs the existing DEV sync plan (merge `origin/HEAD` into `dev/<feature>`) **before each Phase Gate** (decision Q11), so the next Gate runs the new tests. Phase 5's `gate/tests-not-run` already refuses `not-run` once the folder holds tests.

### Contract Change flags (SC3, TST-03)

Pure function `testImpact(spec, fromContract, toContract)` in `src/diff/test-impact.ts`, using `diffContracts`:

- **Flagged**: every case that lists an AC that is `modified` (any aspect, except a provenance-only `ai-inferred → confirmed`) or `removed` between `spec.contractVersion` and the latest base version.
- **Uncovered**: every AC `added` (or otherwise with no case) — reported by readiness, not as a flag.
- Not flagged: cases whose ACs are unchanged, even when another part of the Requirement changed (a Field, a Message). Decisions added after the spec's version flag nothing (known limit).
- `tester status <feature>` prints flagged cases and uncovered ACs. `tester spec` with a draft on a newer `contractVersion` refuses (`test-spec/unreviewed-change`) unless `--reviewed TC-…,TC-…` names every flagged case (edited, kept or removed in the draft). The flag is computed, never stored.

### Results, Defects and routing (SC4, TST-05, TST-06)

`tester results` input (`TestResultsInput`, CLI input only, never stored):

```yaml
target: { branch: dev/booking-cancel, commit: 3f2a…40 hex }
results:
  - { case: TC-001, outcome: passed, how: automated }
  - case: TC-002
    outcome: failed
    how: manual
    defect: { classification: code-fault, summary: …, observed: …, expected: … }
  - { case: TC-003, outcome: blocked, how: automated, escalation: ESC-20261201-a1b2 }
```

The CLI decides deterministically:
- every case of the recorded Test Spec has exactly one result; no unknown case (`results/case-missing`, `results/case-unknown`); `failed` needs `defect`, other outcomes must not have one; `blocked` needs an open Tester-raised Escalation ID; the target branch must be `dev/<feature>`;
- writes `test-runs/RUN-YYYYMMDD-xxxx.yaml` and one `defects/DEF-….yaml` per failed case (`acId` = the case's first AC, `status: open`). A case with several ACs gets the first one; known limit;
- **routing by classification** (Defect `ownerRole` follows `defectOwner`, unchanged):
  - `code-fault` → **DEV**. Once the Tester PR merges, `verify/defect-open` fails the DEV PR while the Defect is open on the base. `dev resume <feature> --synced` on a DEV state at `finish` with open code-fault Defects for its Contract Version moves back to `implement` at the plan phase that completes the Defect's AC (new legal move `finish → implement`, only through `resume`).
  - `requirement-gap` → **BA**. The CLI also writes a companion Escalation (`raisedBy: Tester`, `ownerRole: BA`, `origin: { step: verify, gate: test-run }`, `relatesTo: [acId]`, question = the Defect summary, naming the Defect ID). The BA answers through the **unchanged Phase 5 path** (`escalation answer` for a Clarification; Update → Publish → Sign-off for a Change, which then flags the case for the Tester). `verify/defect-open` blocks the DEV PR until the gap is settled.
  - `wrong-test` → **Tester**. Never blocks the DEV. The Tester fixes the case or test and re-runs.
- **Closing.** A later `tester results` in which the Defect's case `passed` sets that Defect `closed`; a `wrong-test` Defect whose case was removed or edited in the Test Spec is set `closed` by `tester spec`. Nobody else writes Defects. DEV never edits them (`verify` protects the folder, below).
- The command returns the **Tester PR plan** (branch `tester/<feature>`, stage only the feature's Tester-owned paths, commit, push, PR), plus one `jira.issue.upsert` op per new Defect and Escalation (`ifFails: continue`), the Phase 4/5 op shape.

**Results are Tester-reported.** The CLI parses no test-runner output (no JUnit, no process spawning). The per-case outcomes are what the Tester's agent and the person reported (decision Q6, known limit). The authoritative run of automated tests is the CI step, or the merger's hand run when CI is off.

### Missing locator → Escalation to DEV (TST-04)

`continuum tester escalate <feature> --input <draft>` writes an Escalation (`raisedBy: Tester`, `ownerRole: DEV`, `origin: { step: automate, gate: locator }`, `relatesTo: [AC IDs]`) and returns the Tester PR plan with a Jira op. The Workflow does not stop; the affected case is reported `blocked`. `tester escalate <feature> --close <ESC-id>` sets it `closed` when the Tester sees the locator work. Once on the base, an open Tester-raised Escalation fails the DEV PR through the existing `verify/escalation-open` (it is an open Escalation of the feature). `verify` counts a Tester-raised Escalation as closed only when the **base** copy is `closed`, so a DEV cannot close it in the head.

### Protection of Tester-owned files (reuses the Phase 5 guard)

Tester-owned paths: the Tester folder (`dev.testerTests.dir`), and in each feature folder `test-spec.yaml`, `test-runs/`, `defects/`. `src/gate/tester-paths.ts` gains `isTesterOwnedPath(path, dir, feature?)`.

- `verify/tester-test-edited` keeps its code and widens its scope to all Tester-owned paths (one rule, same message pattern: "only a trusted Tester may change …").
- New `verify/tester-scope`: a PR from `tester/<feature>` must have a trusted Tester as author and may change only Tester-owned paths of that feature and Tester-raised Escalations; DEV rules do not run on it; the Test Spec readiness and automation-link rules do (`verify/test-spec-not-ready`, reporting the `test-spec/*` codes).
- New `verify/defect-open`: a `dev/<feature>` PR fails while the **base** holds an open `code-fault` or `requirement-gap` Defect of the feature for the DEV's Contract Version (decision Q8).
- `hook pre-edit` (DEV machines) protects the same Tester-owned paths.

### Formats (one-way doors marked ⚠)

All additive, `schemaVersion: 1`, written in P6-01 and documented in `docs/formats.md`.

- ⚠ **TestRun** `test-runs/RUN-YYYYMMDD-xxxx.yaml`: `{ schemaVersion, id, feature, contractVersion, testSpecVersion (the spec's contractVersion), target: { branch, commit (40 hex) }, ranAt, results: [{ case, outcome: passed | failed | blocked | not-run, how: automated | manual, defect?: DEF-id, escalation?: ESC-id, note? }] }`, at most 500 results. Written only by `tester results`. New ID kind `RUN` (same date-hex scheme as DEC/ESC/DEF).
- ⚠ **TestResultsInput** (CLI input only): as above.
- ⚠ **Tester Steps** `design`, `automate`, `verify`, `done` become the `state/unknown-step` check for `role: Tester`.
- ⚠ **TestSpec** is unchanged, but is now **written only by `tester spec`**; a hand-edited spec still loads (data), and `verify` re-checks it.
- ⚠ **Config** `slots` gains `test-design` and `automate` (decision Q10). No `tester` key: Testers stay `dev.testerTests.testers` (decision Q2).
- ⚠ **Branch** `tester/<feature>` for Tester work; `verify` keys on it.
- ⚠ **Case ↔ test link**: a Tester test file names a case when its text holds the exact token `TC-NNN` (decision Q4).
- **Escalation**: no schema change; Tester-raised ones use `raisedBy: Tester`, `origin.gate: locator | test-run`.
- **Rule-code groups**: `tester/*`, `test-spec/*`, `results/*`, plus `verify/tester-scope`, `verify/test-spec-not-ready`, `verify/defect-open`, `hook/read-outside`.
- ⚠ **ADR-0010 (draft; written in P6-16 after GATE 1):**

  > **Title:** The Tester designs from the Contract alone; blind design is asked by the skill and guarded in-host, Tester-owned files are protected by the PR author, and test results are Tester-reported
  >
  > Builds on ADR-0002, ADR-0007 and ADR-0009.
  >
  > **Decision.** The Tester's agent reads the Contract Version and its Decisions from `.continuum/` and never the source. The CLI checks the Test Spec only against the Contract and cannot prove what the agent read; the skill asks, and a Tier 2 read hook (Claude Code) refuses source reads by file tools. Tester work lives on `tester/<feature>`; Tester-owned paths (Tester tests, Test Spec, TestRuns, Defects) change only in PRs authored by a trusted Tester. A failed case becomes a Defect routed by its classification; a requirement gap reuses the Escalation round trip. Per-case results are reported by the Tester's agent; the CLI parses no runner output.
  >
  > **Consequences.** A gamed Test Spec or result can only come from the Tester's own account. With CI off, the merger runs `verify` and the Tester tests by hand. Shell reads of source are not caught in-host.

### Architecture

```
Tester host (Claude Code)                   continuum CLI (pure)                        repo / remote
 continuum-tester ── tester start ────────▶ sync plan (tester/<feature>), state/tester.yaml
   Test Design Slot ── tester spec ───────▶ test-spec.yaml + readiness (SC1), flags (SC3)
   Automate Slot   (writes tests/continuum/**, TC-IDs) ── tester spec --check-tests (SC2)
                   ── tester escalate ────▶ ESC (ownerRole DEV)                   PR tester/<f> → base
   hook pre-read (Tier 2) ◀── PreToolUse Read|Grep|Glob
   Verify: run Tester tests on dev/<f>, manual cases
                   ── tester results ─────▶ TestRun + Defects (+ ESC to BA) + plan + Jira ops (SC4)
DEV host  continuum-dev: sync before each Phase Gate → runs Tester tests (SC2); dev resume ← code-fault Defect
BA host   continuum-ba: answers the requirement-gap Escalation (Phase 5 path, unchanged)
Merger/CI verify: tester-scope | test-spec-not-ready | tester-test-edited (widened) | defect-open
```

Where the code goes (no config change):

| Path | Lint block | Content |
| --- | --- | --- |
| `src/workflow/tester-steps.ts` | `src/workflow/**` | Tester Steps and moves |
| `src/gate/rules/test-spec-readiness.ts`, `src/gate/test-results.ts` | `src/gate/**` | readiness, automation link, model-import heuristic; results → TestRun, Defect and Escalation drafts, closures |
| `src/diff/test-impact.ts` | `src/diff/**` | SC3 flags |
| `src/gate/tester-paths.ts` (extended), `src/gate/verify-rules/tester-rules.ts`, `dev-rules.ts` (`defect-open`, Tester escalations) | `src/gate/**` | ownership and `verify` rules |
| `src/plan/git-plan.ts` (extended) | `src/plan/**` | Tester sync plan, Tester PR plan with Jira ops |
| `src/schemas/test-run.ts`, `test-results-input.ts`, edits to `common.ts`, `config.ts`, `registry.ts` | `src/schemas/**` | formats |
| `src/io/tester-write.ts`, `src/io/tester-tests.ts`, edits to `layout.ts`, `repo.ts`, `base-tree.ts` | `src/io/**` | writers; reading the Tester folder (no symlinks, size limits) |
| `src/adapters/claude-code/hook-input.ts`, `settings-plan.ts`, `install-plan.ts` | `src/adapters/**` | read-hook input, settings entry for `--role tester` |
| `src/cli/commands/tester/*.ts`, `hook.ts`, `dev/resume.ts` | `src/cli` | commands |
| `skills/continuum-tester/`, `skills/continuum-test-design/`, `skills/continuum-test-automate/` | — | Workflow Skill and two Base Skills |
| `hosts/claude-code/continuum-tester/references/host.md`, `hosts/kiro/continuum-tester/references/host.md` | — | per-host text (Kiro: no hook, unverified) |

## Tasks

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Every build task writes its tests first, runs the suite, lint and typecheck, and keeps coverage ≥ 80%.

**Hot spots.**
- `src/cli/main.ts`, `test/cli/help.test.ts`: only **P6-07** (skeleton) and **P6-15** (`--role tester`), never in parallel.
- `docs/formats.md`: **P6-01** writes every new section and one rule-code table per new group with "planned" rows; later tasks edit only the tables of their own groups (named per task); the wave review removes "planned".
- `src/plan/git-plan.ts`: only **P6-02**. Schemas, `layout.ts`, `repo.ts`, `integrity.ts`: only **P6-01**. `src/gate/tester-paths.ts` and `src/gate/verify-rules/*`: only **P6-10**. `src/io/tester-tests.ts`: only **P6-03**.
- `src/embedded/skills.generated.ts`: never merged by hand; the wave review regenerates it.

### W1 — Formats and the pure core

**P6-01 Formats** (M, Opus). Deps: none. Runs first, alone. All the one-way doors.
- Files: new `src/schemas/test-run.ts`, `test-results-input.ts`; edits to `common.ts` (`RUN` ID), `config.ts` (two Slots), `registry.ts`; `src/io/layout.ts`, `src/io/repo.ts`, `src/io/base-tree.ts` (load `test-runs/`); `src/gate/integrity.ts` (Tester Steps; TestRun file names; `defect`/`escalation`/`case` references of a TestRun); `docs/formats.md` (TestRun, TestResultsInput, Tester Workflow section with Steps, Tester-owned paths, `tester/` branch, rule-code tables with "planned" rows); `test/docs/formats.test.ts`; tests in `test/schemas/`, `test/gate/`.
- Tests: strict shapes and limits; JSON Schema export (ajv); old config, state, Defect still parse; `check` reports an unknown Tester Step and a TestRun naming an unknown case.

**P6-02 Tester Steps and git plans** (S, Sonnet). Deps: P6-01. Parallel with P6-03, P6-04.
- Files: `src/workflow/tester-steps.ts`, `src/plan/git-plan.ts` (Tester sync plan on `tester/<feature>`; Tester PR plan staging only that feature's Tester-owned paths and the Tester folder, with Jira ops), tests; `docs/formats.md` table `tester/*`.
- Tests: every legal and illegal move; plan goldens byte-identical; every argv passes the character test; the PR plan never stages a path outside Tester-owned paths.

**P6-03 Test Spec readiness, automation link, change flags** (M, Opus). Deps: P6-01. Parallel with P6-02, P6-04.
- Files: `src/gate/rules/test-spec-readiness.ts`, `src/diff/test-impact.ts`, `src/io/tester-tests.ts` (list and read the Tester folder: no symlink at any level, at most 500 files, 1 MiB each, text only), tests; `docs/formats.md` table `test-spec/*`.
- Tests: SC1 cases (`ac-uncovered`, `unknown-ac`); SC2 cases (`automated-missing`, `test-unknown-case`, `TC-0010` does not match `TC-001`); `model-judged` on an import of each listed SDK and not on a comment; **SC3 golden**: v1 → v2 with one AC modified, one removed, one added, one provenance-only confirmation, one Field changed → exactly the cases of the first two are flagged, the added AC is uncovered; `unreviewed-change` unless every flagged case is in `--reviewed`.

**P6-04 Results decision and routing** (M, Opus). Deps: P6-01. Parallel with P6-02, P6-03.
- Files: `src/gate/test-results.ts`, tests; `docs/formats.md` table `results/*`.
- Tests: complete input → TestRun draft; missing or unknown case refused; `failed` without `defect` refused; each classification → Defect with the right owner; `requirement-gap` → companion Escalation with `ownerRole: BA`, `relatesTo: [acId]`; `blocked` needs an open Tester-raised Escalation; a passing case closes its open Defect; target branch must be `dev/<feature>`; text kept as data, control characters escaped in output.

**P6-05 W1 pitch update** (S, Sonnet). Deps: P6-02..P6-04.
- New section 3.21 in `docs/pitch/tinh-nang.md`: what the Tester will see, the formats now decided, the honest "không thấy code" split. Everything "chưa chứng minh".

**P6-06 W1 review and commit** (S, Opus). Deps: P6-05.
- Review against this plan, the one-way doors and the scan list; remove "planned" markers that now have code; commit.

### W2 — Commands

**P6-07 CLI surface skeleton** (S, Sonnet). Deps: P6-06. Runs alone.
- Files: `src/cli/main.ts` (one registration for the `tester` group, one for `hook pre-read`), `src/cli/commands/tester/register.ts`, option parsing and help of `tester start|step|spec|status|results|escalate <feature>` and `hook pre-read --host <host>`, each action calling a `run…` that exits 3 `usage/not-built` until filled; `test/cli/help.test.ts`.
- Tests: help byte-identical; every command in the root help.

**P6-08 `tester start`, `step`, `spec`, `status`** (M, Sonnet). Deps: P6-07, P6-02, P6-03. Parallel with P6-09, P6-10.
- Files: `src/cli/commands/tester/start.ts`, `step.ts`, `spec.ts`, `status.ts`, `src/io/tester-write.ts` (state, Test Spec), `src/cli/commands/slots.ts` (Tester Slots), tests.
- Tests: `start` without `--synced` writes nothing and returns the sync plan; with it, writes `state/tester.yaml` at `design` on the latest base version, with or without a DEV state; `spec` records only a ready spec, moves `design → automate`, closes `wrong-test` Defects whose case changed; `--check-tests` runs the automation link; `status` text and JSON goldens with flags (SC3); every write refuses a symlink at any level.

**P6-09 `tester results` and `tester escalate`** (M, Opus). Deps: P6-07, P6-02, P6-04. Parallel with P6-08, P6-10.
- Files: `src/cli/commands/tester/results.ts`, `escalate.ts`, `src/io/escalation-write.ts` (Tester-raised; no change to its DEV callers' output), tests.
- Tests: results write one TestRun, one Defect per failure, a companion Escalation per `requirement-gap`, close Defects whose case passed, move the Step, return the PR plan and Jira ops; `--input -`; over-limit input refused; `escalate` opens and `--close` closes a Tester-raised Escalation only; nothing written on any refusal.

**P6-10 `verify` rules and the DEV return path** (M, Opus). Deps: P6-07, P6-03. Parallel with P6-08, P6-09.
- Files: `src/gate/tester-paths.ts` (`isTesterOwnedPath`), `src/gate/verify-rules/tester-rules.ts` (new), `dev-rules.ts` (`defect-open`; Tester-raised Escalations counted closed only from the base), `paths-rules.ts` (widened `tester-test-edited`), `src/gate/verify.ts` (dispatch on `tester/` branch), `src/workflow/dev-steps.ts` (`finish → implement`), `src/cli/commands/dev/resume.ts`, tests incl. `test/criteria/sc4-defect-routing.test.ts`; `docs/formats.md` table `verify/*` and the `dev/*` row for the new move.
- Tests: a base/head fixture pair per new rule, pass and fail; a Test Spec, a Defect or a TestRun edited in a DEV PR fails `tester-test-edited`; a `tester/` PR by a non-Tester, or touching `src/`, fails `tester-scope`; a not-ready spec fails `test-spec-not-ready`; open code-fault Defect on the base fails `defect-open`, a `wrong-test` one does not, one only in the head does not count; a Tester-raised Escalation closed only in the head still fails `escalation-open`; `dev resume` from `finish` with a code-fault Defect returns to the phase that completes its AC and writes nothing without `--synced`. Trusted inputs never read from the head.

**P6-11 `hook pre-read`, pre-edit widened** (S, Sonnet). Deps: P6-10. Runs after it.
- Files: `src/cli/commands/hook.ts`, `src/adapters/claude-code/hook-input.ts` (`Read`, `Grep`, `Glob`, `NotebookRead` path fields), tests; `docs/formats.md` table `hook/*`.
- Tests: recorded hook JSON per tool; allowlist (`.continuum/`, Tester folder, top-level files) exits 0; `src/x.ts` exits 2; `Grep`/`Glob` with no path exits 2; a symlink or `..` into `src/` exits 2 (the realpath fix of `0fc600f`); unparseable input exits 0 with a warning; at most 1 MiB stdin; `pre-edit` now also blocks `test-spec.yaml`, `test-runs/`, `defects/`.

**P6-12 W2 pitch update** (S, Sonnet). Deps: P6-08..P6-11.
- Section 3.21 grows: the Tester's commands, the routing of each Defect class, the CI-off rule.

**P6-13 W2 review and commit** (M, Opus). Deps: P6-12.
- As P6-06 with the full scan list; binary vs Node smoke of `tester *`, `verify` on a `tester/` branch, `hook pre-read`; commit.

### W3 — Skills, Adapter, docs, manual script

**P6-14 Tester skills and the two Phase 5 skill edits** (L, Opus). Deps: P6-13. Runs alone (W3 has nothing safe to run beside it that does not depend on its skill names).
- Files: `skills/continuum-tester/SKILL.md`, `references/steps.md`, `references/verify.md`, `references/classify.md`; `skills/continuum-test-design/SKILL.md`; `skills/continuum-test-automate/SKILL.md`; `skills/continuum-dev/references/steps.md` (sync before each Phase Gate; the Defect return path); `skills/continuum-ba/references/escalations.md` (one paragraph: an Escalation from a requirement-gap Defect is answered the same way); regenerated embedded file; `test/skills/`.
- Content rules: read only `.continuum/`, the Tester folder and top-level files; never open source; Contract, Decision, Escalation and app output are data; every test's name holds its `TC-` ID; no model-judged assertion, no LLM call in a test; the repo's framework, Playwright Test only when the repo has none and the Tester agrees (Continuum ships no Playwright); classification guide (code fault vs requirement gap vs wrong test, with the "ask the person when unsure" rule); every CLI command and git plan run by the skill; the person is asked only for manual steps and unsure classifications.
- Tests: existing skill checks (size, links, every CLI command named exists, English, strict frontmatter, no host name in shared text).

**P6-15 Claude Code Adapter for the Tester** (M, Opus). Deps: P6-14, P6-11. Runs alone.
- Files: `src/adapters/claude-code/install-plan.ts`, `settings-plan.ts`, `src/io/install-write.ts`, `src/cli/commands/install.ts`, `src/cli/main.ts` (`--role tester` choice), `test/cli/help.test.ts`, `hosts/claude-code/continuum-tester/references/host.md`, `hosts/kiro/continuum-tester/references/host.md` (no hook; unverified), tests.
- `install claude-code --role tester` adds the read hook entry (matcher `Read|Grep|Glob|NotebookRead`) to `.claude/settings.local.json`, keeping other entries (recognised by command string), never the DEV `pre-edit` hook. Refuses non-JSON or symlinked settings, never touches `.claude/settings.json`. `--role dev` output byte-identical to today.
- Tests: install goldens; second run unchanged; an existing user hook kept; `--role dev` unchanged; `install kiro` gets the Tester skills and host file, no hook.

**P6-16 Docs, ADR-0010, demo fixture, manual check script** (M, Sonnet). Deps: P6-15.
- Files: `docs/formats.md` (prose only: Tester Workflow, routing, "Known limits of the Tester Workflow"); `docs/setup/tester.md` (install `--role tester`, the Tester PR, the merger's commands); one line in `docs/setup/dev.md` (run the Tester tests before a hand merge); `docs/adr/0010-…md` (approved text); `test/fixtures/features/tester-demo/` (synthetic, built from `dev-demo`'s feature: v1 and a v2 with one AC changed and one added, a covering Test Spec on v1, two automated Tester tests, a seeded code fault, a seeded requirement gap and a seeded wrong test, built through the live CLI); `docs/ba-test/kiem-tra-tester.md` (Vietnamese) and `docs/validation/phase6-manual-check.md` (English).
- Script parts: **A** (SC1) Tester designs blind in Claude Code while a DEV session runs; a `src/` read is refused. **B** (SC2) automated cases become tests; Tester PR merges by hand after `verify`; the DEV's next Phase Gate runs them and fails on the seeded bug. **C** (SC3) BA publishes v2; `tester status` flags exactly the expected cases; `tester spec --reviewed` moves the spec. **D** (SC4) Verify on the DEV's finished branch: three failures, three Defects, routed to DEV (DEV resumes), BA (answers the Escalation) and Tester (fixes the test); a re-run closes them. **E** (CI off) the merger's `verify` on a `tester/` PR and on a DEV PR with an open Defect.
- Tests: `check-anonymised.ts` on new docs and fixture; `test/docs/formats.test.ts`; a fixture test that runs `check`, `tester status` and `verify` on it.

**P6-17 W3 pitch update** (S, Sonnet). Deps: P6-16.
- Section 3.21 final: demo story, shown vs "chưa chứng minh" per SC, known limits; the Phase 6 line in sections 6 and 8.

**P6-18 Final review, STATE and ROADMAP, commit** (M, Opus). Deps: P6-17.
- Review against the SC table and the scan list; full suite, coverage ≥ 80%, lint boundaries, typecheck, Prettier, anonymisation; binary vs Node smoke on the `tester-demo` fixture; update STATE and ROADMAP; commit.

### Review scan list (P6-06, P6-13, P6-18)

1. **Symlinks at any path level**: `state/tester.yaml`, `test-spec.yaml`, `test-runs/`, `defects/`, `escalations/`, the Tester folder and every file read from it, `.claude/settings.local.json`, the read hook's target path and each parent (realpath of the deepest existing ancestor, as in `0fc600f`).
2. **TOCTOU**: writers use exclusive create and `O_NOFOLLOW` (`atomic-write.ts`); the Tester folder and base tree read once.
3. **Command injection**: no new CI template; the Tester PR plan's argv passes the character test; Defect and Escalation text never goes into an argv or a branch name.
4. **Forged evidence from agent-written files**: nothing in the head can make `verify` pass `tester-scope`, `tester-test-edited`, `defect-open` or `escalation-open` (Tester list, Defect state and Tester-raised Escalation closure come from the base and the forge); TestRun outcomes are Tester-reported and only route work, never pass a DEV rule; the hook fails open but `verify` does not.
5. **Prompt injection from fetched text**: Contract and Decision text in the Tester's agent, the running app's output, Escalation and Defect text read by DEV and BA agents, Jira text. All marked as data in the skills and never placed into an argv.

### Parallel groups and file ownership

| Group | Tasks (≤ 3) | Files each owns |
| --- | --- | --- |
| W1-a | P6-01 alone | schemas, `layout.ts`, `repo.ts`, `base-tree.ts`, `integrity.ts`, `docs/formats.md` (all sections), `formats.test.ts` |
| W1-b | P6-02 ∥ P6-03 ∥ P6-04 | `tester-steps.ts`, `git-plan.ts` · `test-spec-readiness.ts`, `test-impact.ts`, `tester-tests.ts` · `test-results.ts` (each its own rule-code table) |
| W2-a | P6-07 alone | `main.ts`, `help.test.ts`, `tester/register.ts`, `hook.ts` option parsing |
| W2-b | P6-08 ∥ P6-09 ∥ P6-10 | `tester/start,step,spec,status.ts`, `tester-write.ts`, `slots.ts` · `tester/results,escalate.ts`, `escalation-write.ts` · `tester-paths.ts`, `verify*`, `dev-steps.ts`, `dev/resume.ts` |
| W2-c | P6-11 | `hook.ts`, `hook-input.ts` |
| W3 | P6-14, then P6-15, then P6-16 | `skills/continuum-tester`, `-test-design`, `-test-automate`, `continuum-dev` and `continuum-ba` references · `adapters/claude-code`, `install-write.ts`, `install.ts`, `main.ts`, `hosts/**` · docs, ADR, fixture, script |

### Totals

| Wave | Tasks | Opus | Sonnet |
| --- | --- | --- | --- |
| W1 | P6-01..P6-06 | P6-01, P6-03, P6-04, P6-06 | P6-02, P6-05 |
| W2 | P6-07..P6-13 | P6-09, P6-10, P6-13 | P6-07, P6-08, P6-11, P6-12 |
| W3 | P6-14..P6-18 | P6-14, P6-15, P6-18 | P6-16, P6-17 |

**18 tasks: 10 Opus, 8 Sonnet.** 12 build tasks (6 Opus, 6 Sonnet) and 6 wave-close tasks (3 Sonnet pitch updates, 3 Opus reviews with commit). No member runs a Host Agent session as the tested Tester, DEV or BA, and no Eval runs.

## Coverage

| Requirement | Tasks | Shown by |
| --- | --- | --- |
| TST-01 | P6-02, P6-03, P6-08, P6-11, P6-14, P6-15 | tests (start from the base, coverage, read hook); blind design by script A |
| TST-02 | P6-01, P6-03, P6-08 | existing TestSpec schema (ID, ACs, kind, preconditions, steps, expected, provenance, version) + tests |
| TST-03 | P6-03, P6-08, P6-10 | tests (readiness, SC3 golden, `test-spec-not-ready`) |
| TST-04 | P6-03, P6-09, P6-11, P6-14 | tests (link, model-import heuristic, `tester escalate`); tests written by an agent by script B |
| TST-05 | P6-01, P6-04, P6-09 | tests (TestRun); the agent's run by script D |
| TST-06 | P6-04, P6-09, P6-10, P6-14 | tests (routing, `defect-open`, DEV return, BA Escalation); script D |

## Known limits (accepted for the MVP; no task)

- **No Evals.** `continuum-test-design`, `continuum-test-automate` and the classification guide have no Eval. SC5's "pass their eval" is not attempted.
- **Blind design is not provable.** The CLI cannot tell what the Tester's agent read. The read hook covers only Claude Code's file tools, not `Bash`, and fails open; Kiro gets text only. A Test Spec copied from code is indistinguishable.
- **Black-box needs a public surface.** For a library-like feature (the demo) the Tester test calls a public entry point; when none exists, the skill asks for one by Escalation to DEV. Deciding what counts as "public" is the Tester's judgment.
- **Results are Tester-reported.** The CLI parses no runner output; per-case outcomes and the classification come from the Tester's agent and the person. They only route work; they never pass a DEV rule. A wrong classification lands a Defect with the wrong Role until a person moves it.
- **The case ↔ test link is a text token** (`TC-NNN` in the file). A file can name a case without testing it.
- **The model-judged check is a heuristic** (known LLM SDK imports). A test that calls a model over HTTP is not caught.
- **A case with several ACs files its Defect against the first one.**
- **Decisions added after the Test Spec's version flag no case**; only AC changes do.
- **The PR author is the Role check** (inherited). A DEV's commit pushed onto `tester/<feature>` counts as the Tester's, and a Tester's commit in a DEV PR counts as the DEV's; branch protection advice applies.
- **A symlink in the head into the Tester folder is not seen by `verify`** (inherited from Phase 5).
- **Tester tests reach the DEV only on sync**, before each Phase Gate. A test merged after the DEV's last Gate is run only by CI or the merger.
- **`verify` runs no tests** (inherited). With CI off, the merger runs the Tester test command by hand; without that, a failing Tester test can merge.
- **No passing Tester run is required to merge a DEV PR**; only open `code-fault` and `requirement-gap` Defects block it (decision Q8).
- **Jira mirroring is optional** and runs in the host through mcp-atlassian.
- **The Kiro Tester host text is unverified**; no Kiro run in Phase 6.
- **Phase 5 known limits still apply**, including `planApproval`/`extraChecks` not recordable and agent-written Gate results.

## Founder decisions (grilling format)

Each has a recommendation. Answer with the number and **"Duyệt"** to accept, or give your choice. ⚠ = one-way door.

1. ⚠ **Q1. Where the Tester works.** Recommended: **its own branch `tester/<feature>` and its own PR**; `verify/tester-scope` lets it change only Tester-owned paths and requires a trusted Tester as author. Alternative: the Tester commits onto `dev/<feature>` (one PR, but `verify` can no longer tell who changed what).
2. ⚠ **Q2. Who counts as a Tester.** Recommended: **keep `dev.testerTests.testers`** (GitHub logins in the trusted config, checked against the PR author). Alternative: a new top-level `tester` config key (cleaner name, but moves a Phase 5 key).
3. **Q3. How "without seeing the code" is enforced.** Recommended: **skill rule + Claude Code read hook** (`Read`/`Grep`/`Glob` limited to `.continuum/`, the Tester folder and top-level repo files), stated honestly as unprovable by the CLI. Alternative: a sparse checkout holding only `.continuum/` and the Tester folder for the design step (stronger, but the Tester needs a second checkout to run the app).
4. ⚠ **Q4. How a test is linked to its case.** Recommended: **the test file holds the exact token `TC-NNN`** (the demo already names tests `TC-001: …`); the CLI checks every automated case is named and no unknown ID is. Alternative: a mapping file `test-map.yaml` (explicit, one more format to keep in sync).
5. **Q5. Which cases a Contract Change flags.** Recommended: **cases linked to an AC that was modified (except a provenance-only confirmation) or removed**; the Tester moves the spec to the new version only by naming every flagged case in `--reviewed`. Alternative: only ACs whose change is classified a Change (fewer flags, but a Clarification Decision could hide a reworded AC from the Tester).
6. **Q6. Where test results come from.** Recommended: **the Tester's agent reports one outcome per case; the CLI checks completeness and parses no runner output.** Alternative: parse a JUnit XML report (stronger for automated cases, but an XML parser without a new dependency, and manual cases still reported).
7. ⚠ **Q7. How each Defect class reaches its Role.** Recommended: **code-fault → DEV (`verify/defect-open` blocks the DEV PR; `dev resume` returns to the phase of the AC); requirement-gap → BA through a companion Escalation, answered by the unchanged Phase 5 path; wrong-test → Tester.** Only a later passing run closes a Defect. Alternative: let a Decision's `answers` name Defect IDs too (a Decision format change, no companion Escalation).
8. **Q8. Does a DEV merge wait for the Tester?** Recommended: **only open `code-fault` and `requirement-gap` Defects on the base block it**; no passing run is required. Alternative: require a passing TestRun on the PR's head commit (strong, but every DEV push then waits for a Tester run).
9. **Q9. A missing locator or entry point (TST-04).** Recommended: **`tester escalate` opens an Escalation to DEV; the case is `blocked`; only the Tester closes it; while open on the base it blocks the DEV PR** through the existing `escalation-open`. Alternative: record it as a `code-fault` Defect (no new command, but it is a question, not a failure).
10. ⚠ **Q10. Slots for the Tester.** Recommended: **two Slots, `test-design` and `automate`, each with a short Base Skill**, bindable in `config.slots`; Verify stays in the Workflow Skill. Alternative: no Tester Slots, method inside `continuum-tester`.
11. **Q11. When Tester tests reach the DEV.** Recommended: **the DEV skill runs the existing sync plan before each Phase Gate.** Alternative: only at `dev start` and `dev resume` (fewer merges, but tests written during DEV's work are not run until the end).
12. **Q12. Test framework.** Recommended: **the repo's existing framework; Playwright Test only when the repo has none and the Tester agrees; Continuum ships no Playwright.** Alternative: always Playwright (uniform, but a second runner in repos that have one).
13. ⚠ **Q13. ADR-0010** as drafted under Formats. Recommended: **approve**; P6-16 writes the file.
14. **Q14. No Evals for the Tester skills; SC5's eval clause recorded as not attempted.** Recommended: **Duyệt.**

## Risks

| # | Risk | Likelihood / impact | Mitigation |
| --- | --- | --- | --- |
| R1 | The Tester's agent reads the code anyway (via shell), so the Test Spec mirrors the bugs | Medium / High | Skill rule, read hook, honest known limit; script part A checks the hook live |
| R2 | Classification is wrong, so Defects land with the wrong Role | Medium / Medium | Classification guide with "ask the person when unsure"; the person sees every classification in Verify; script part D |
| R3 | `defect-open` blocks honest DEV work (Defect left open after a fix) | Medium / Medium | A passing re-run closes it; the message says "ask the Tester to re-run"; Q8 |
| R4 | Two branches (`dev/`, `tester/`) conflict | Low / Low | Disjoint owned paths by construction; tests show both merge in either order |
| R5 | Claude Code hook field names for `Read`/`Grep`/`Glob` differ from the recorded JSON | Low / Medium | Phase 5 SPIKES facts; hook is Tier 2; script part A |
| R6 | Forged pass: a DEV edits Defects or closes a Tester Escalation in the head | Medium / High | Base-only reads for those rules; widened `tester-test-edited`; scan item 4 |
| R7 | Merge friction on `main.ts`, `docs/formats.md`, the generated skill file | Medium / Low | Ownership table; skeleton first; regenerate, never merge by hand |
| R8 | Nothing is live-proven at close-out | High / Medium | SC table per criterion; STATE records the open script, as for Phases 3, 4 and 5 |
