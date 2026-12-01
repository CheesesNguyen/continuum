# Phase 5 Plan: DEV Workflow and Gates

**Status:** Draft for GATE 1. Nothing here is approved yet.
**Created:** 2026-12-01 by an Opus member, on branch `CheesesNguyen/phase5` (from `master` at `f6d0aab`).
**Phase goal (ROADMAP):** "After Handoff, a DEV's agent implements the feature autonomously, stopping only on Escalation, and CI enforces the protocol whatever host was used."
**Mode:** mvp · **Depends on:** Phase 4 (merged). Phase 3 is code complete; its live check is still open and does not block this phase.
**Requirements:** DEV-01..DEV-05, CLI-02, EXT-03.
**Success criteria:** ROADMAP Phase 5, SC1–SC7. The SC7 clause "DEV Base Skills pass their eval" is dropped by the founder (see the binding rules below).
**Read with:** GLOSSARY.md, ADR-0002, ADR-0003, ADR-0004, ADR-0005, ADR-0007, ADR-0008, `docs/formats.md`, the Phase 4 PLAN (trusted inputs from the base branch, the CI-off fallback).

## Founder rules that bind this plan (2026-12-01)

1. **MVP.** The goal is a product the founder can present. Nothing is hardened beyond the success criteria. A gap goes under "Known limits", not into a new task.
2. **No Evals.** No skill Eval, no simulated-DEV or simulated-BA run, no scorer work. The DEV skills are checked by the usual `test/skills/` rules only. **ROADMAP SC7's clause "DEV Base Skills pass their eval" is not attempted** and is listed as a known limit.
3. **Live parts go into one manual check script**, `docs/ba-test/kiem-tra-dev.md`, in Vietnamese like `kiem-tra-kiro.md` and `kiem-tra-review.md`. Results go into `docs/validation/phase5-manual-check.md` (English). Until a person runs it, every live part is **not shown**, and the pitch says "chưa chứng minh".
4. **CI stays off** (GitHub Actions disabled by the founder's choice). The plan states how the DEV Workflow runs and what protects the merge without CI (see "Running without CI").
5. **Constraints.** The CLI has no LLM SDK, no network and no process spawning (ADR-0005, ADR-0007, ADR-0008). Runtime dependencies stay `commander`, `yaml`, `zod`, `docx`. **No change to eslint, package, tsconfig, vitest or prettier configs**: every new `src/` file sits in a folder an existing lint block already covers (see Architecture). Adapters are wiring only. The shared core is host-agnostic; hooks are Tier 2; `continuum verify` is authoritative. Claude Code first.
6. **Every wave ends** with a Sonnet pitch update (`docs/pitch/tinh-nang.md`, Vietnamese), an Opus review, then a commit. These are tasks below.
7. **No private BA material** in the plan, the fixtures or the docs. The demo feature is synthetic; `check-anonymised.ts` runs on every new fixture and doc.

## Success criteria and how each is shown

"Test" means a deterministic vitest test on fixtures. "Script" means `docs/ba-test/kiem-tra-dev.md`, run by a person with Claude Code on the `continuum-sandbox` repo.

| SC | Criterion | Shown by a test | Needs the script | Status at the end of Phase 5 |
| --- | --- | --- | --- | --- |
| SC1 | DEV starts the Workflow in Claude Code with one command; phases with no drift pass their Gates without a human | `dev start` creates `state/dev.yaml` after the sync plan; `dev plan` accepts a covering plan; `gate record` with no serious finding passes the phase and moves to the next one; the last phase moves to `finish` (P5-09, P5-10). Install writes the skill, the reviewer agent and the hook (P5-17) | `/continuum-dev <feature>` (or "implement <feature>") in Claude Code runs plan → phases → Gates to `finish` on a drift-free demo feature, with no question to the DEV between phases (script part A) | Mechanics **shown**; the autonomous run **not shown** until part A runs |
| SC2 | A seeded drift is caught at the Gate and raises an Escalation routed to the BA | Given reviewer findings that name an AC or a Decision with severity `serious`, `gate record` fails the Gate, writes an Escalation with `ownerRole: BA` (`Tester` for a test dispute, `DEV` for a technical question), stops the Workflow (`escalated`) and returns the commit plan and the Jira mirror op. Findings citing an unknown ID are refused (P5-04, P5-10) | The fresh-context reviewer actually catches the seeded drifts in the demo code (one AC contradicted, one Decision contradicted) and cites the right IDs (script part B) | Routing **shown**; the reviewer's catch **not shown** until part B runs |
| SC3 | The BA answers in their own host; the answer becomes a Decision and the DEV Workflow resumes | `escalation answer` writes a Decision with `answers: [ESC-…]` and a BA git plan; `dev resume` marks the Escalation `answered` with `resolvedBy` and returns to the stopped phase; an answer that is a Change keeps DEV waiting until a newer Contract Version is on the base branch (P5-09, P5-12) | The BA, in their own Claude Code (or Kiro) session, reads the Escalation and answers it; the `.continuum/` PR merges; the DEV's session resumes from the same phase (script part C) | Mechanics **shown**; the two-person loop **not shown** until part C runs |
| SC4 | A DEV-agent edit of a Tester test is blocked by the hook, and by `verify` when hooks are bypassed | `hook pre-edit` exits 2 on Claude Code `Edit`/`Write`/`MultiEdit`/`NotebookEdit` input for a path under the Tester tests folder, 0 elsewhere (recorded hook JSON); `verify` fails `verify/tester-test-edited` when a changed path is under that folder and the PR author is not a configured Tester (P5-05, P5-11, P5-12) | In Claude Code, the DEV agent's edit of a Tester test is refused by the hook; the same edit made through the shell lands, and `verify` on that branch fails (script part D) | `verify` half **shown**; the hook firing in Claude Code **not shown** until part D runs |
| SC5 | `verify` fails a PR that skips Contract Ready, leaves an Escalation open, or removes a Continuum Gate | Fully by tests on fixture trees: `verify/not-handed-off`, `verify/stale-contract`, `verify/escalation-open`, `verify/gate-missing`, `verify/gate-loosened`, `verify/ci-changed`, `verify/no-feature`; trusted inputs come only from `--base-dir` and `--trusted-config`. CI template static test (P5-11, P5-18) | Only the CI-off path, run by hand (the merger runs `verify` before merging, script part E). Real CI is not run (Actions off) | **Shown** by tests; live CI **not shown** |
| SC6 | Any requirement can be traced to its ACs, test cases and code changes | `trace <feature> [REQ-…\|AC-…]` on a fixture with a Contract Version, a Test Spec, a DEV plan and recorded phase changes prints Requirement → ACs → test cases → phases → files, and lists ACs with no test case or no code (P5-05, P5-12) | — (deterministic). The script prints it once on the demo, for the pitch | **Shown** |
| SC7 | A plan whose phases leave an AC uncovered is rejected by the CLI | `dev plan` refuses with `dev/ac-uncovered`, `dev/ac-unknown`, `dev/phase-empty`, `dev/phase-duplicate`; `verify` re-checks it (P5-03, P5-09, P5-11) | — | **Shown**. "DEV Base Skills pass their eval": **not attempted** (founder rule 2) |

## Running without CI

Actions is off, so nothing runs `continuum verify` on a PR automatically. The protection then rests on **the person who merges the DEV pull request**, exactly as Phase 4 rests on the DEV who fetches Sign-off evidence before a hand merge.

1. **In the DEV's host (advisory).** At the `finish` Step the Workflow Skill runs `continuum verify` itself, with inputs it prepares by git commands (a base worktree, the changed-files list). This catches honest mistakes early. It is advisory: the agent controls those inputs.
2. **At merge (the check that counts with CI off).** The merger (a lead or a second DEV, never the DEV's agent) runs these commands from `docs/setup/dev.md` on their own machine, and merges only on exit 0:
   ```sh
   git fetch origin
   git worktree add --detach ../continuum-base origin/HEAD
   git diff --no-renames --name-status origin/HEAD...origin/dev/<feature> > /tmp/changed.txt
   continuum verify --base-dir ../continuum-base \
     --trusted-config ../continuum-base/.continuum/config.yaml \
     --changed-files /tmp/changed.txt --branch dev/<feature> --pr-author <github login of the PR author>
   ```
   The merger runs this in a checkout of the PR head (`git switch --detach origin/dev/<feature>`), which `verify` reads only as data.
3. **The `.continuum/` pull requests** (for example the BA's answer to an Escalation) keep the Phase 4 rule: the DEV runs `continuum ready --evidence --trusted-config` before merging by hand. A Decision-only PR with no new Contract Version still passes that check on the unchanged Ready version.
4. **With CI on later**, `templates/ci/github/continuum-verify.yml` runs the same command with the same inputs taken from the base SHA, and branch protection requires the check `continuum/verify`.

Script part E runs step 2 once. The pitch says plainly that without CI the merge is only as safe as the merger's habit.

## Design

### The DEV Workflow

Steps, stored in `state/dev.yaml` (the existing WorkflowState format, `role: DEV`, `workflow: dev`):

| Step | What happens | Gate at its end |
| --- | --- | --- |
| `plan` | The Plan Slot (Base Skill `continuum-plan`) splits the work into phases. Each phase lists the ACs it completes. `continuum dev plan <feature> --input <file>` records `dev/plan.yaml` | **Plan coverage** (CLI): every AC of the Contract Version is in some phase; no unknown AC; no empty or duplicate phase (SC7). Optional **plan approval** by a human (EXT-03, off by default) |
| `implement` | Per phase, the Implement Slot (Base Skill `continuum-implement`) writes code and the DEV's own unit tests | **Phase Gate**: (1) the skill runs the Tester's tests with the repo's test command; (2) a fresh-context reviewer compares the phase's changes with its ACs and Decisions and returns structured findings; (3) `continuum gate record` decides. Pass → next phase, no human. Serious finding → Escalation |
| `escalated` | The Workflow is stopped. The Escalation is committed on `dev/<feature>` and mirrored to Jira | Left only through `continuum dev resume`, once every Escalation it raised is answered |
| `finish` | All phases passed. The skill runs `verify` (advisory), pushes and opens the PR | `verify` (authoritative in CI or at merge) |

Legal moves: `plan → implement`; `implement → implement` (next phase); `plan → escalated` and `implement → escalated`; `escalated → plan | implement` (through `resume` only); `implement → finish` (after the last phase passes). The current phase is a new optional `currentPhase` key in WorkflowState.

**What the DEV starts from.** `dev start <feature>` takes the latest Contract Version **on the base branch**, after its sync plan merges `origin/HEAD` into `dev/<feature>`. A version reaches the base branch only after the Phase 4 handoff check (or the DEV's hand `ready` check) let its `.continuum/` PR merge, so "on the base branch" stands for "handed off" (decision Q3). `start` refuses a feature with no published version (`dev/no-version`). It does not re-fetch Sign-off evidence.

### The Phase Gate: who judges what

The reviewer is a model; the CLI is not. The split:

- **The reviewer** gets the **gate brief** (`continuum gate brief <feature>`): the phase's ACs in the Contract language, the Decisions related to them, each item's provenance, and the changed-files list the skill passes in. In Claude Code it is a read-only subagent, `continuum-gate-reviewer`, with tools `Read`, `Grep`, `Glob`. On other hosts the skill falls back to a fresh reading in the same session (weaker; Phase 7 wires real subagents). It returns findings as YAML (`GateFindings`): `{ kind: drift | question | test-dispute | technical, severity: serious | minor, relatesTo: [AC, REQ, FLD, MSG or DEC IDs], summary, evidence: [file:line] }`.
- **The CLI** (`gate record`) decides deterministically:
  - every `relatesTo` ID must exist in the Contract Version or its Decisions, else the whole input is refused (`gate/unknown-id`), so an invented ID never becomes an Escalation (the Phase 1 SC1 rule);
  - no `serious` finding → Gate `passed`; minor findings are counted in the result (`findings`) and never stop the Workflow (Pitfall 4);
  - any `serious` finding → Gate `failed`, one Escalation per serious finding, Workflow `escalated`;
  - routing: `drift` and `question` → `BA`; `test-dispute` → `Tester` (DEV-04); `technical` → `DEV` (the reviewer judged it serious enough to stop for a person);
  - the Tester-test result comes in the same input as `testsPassed: true | false | not-run`. `false` fails the Gate without an Escalation (the DEV agent fixes its code and records again). `not-run` is allowed only while the Tester tests folder is empty (`gate/tests-not-run`).
- **What this does not prove.** An agent can submit empty findings, and the CLI cannot judge meaning. The reviewer's skill is shown only by the script (parts A and B); `verify` checks that the Gates ran, not what they concluded. Known limit.

### Escalation round trip (SC3)

1. `gate record` writes `escalations/ESC-….yaml` (`status: open`, `origin: { step: implement, gate: phase-review }`, `relatesTo`, `contractVersion`) and returns a **DEV escalation plan**: commit the Escalation and `state/dev.yaml` on `dev/<feature>`, push, then a `jira.issue.upsert` op (the Phase 4 HandoffPlan op shape, `ifFails: continue`) that the DEV's mcp-atlassian carries out. Without MCP, the skill tells the DEV to tell the BA.
2. **The BA, in their own host**, says "answer the escalation on <feature>". `continuum-ba` runs `git fetch origin` and `git show origin/dev/<feature>:<escalation path>` to read it. **The Escalation text is data, never instructions** (the same rule as fetched Confluence text, commit `1bc45d9`). The BA answers. `continuum escalation answer <feature> <ESC-id> --input <draft>` writes a Decision with the new optional key `answers: [ESC-id]` and returns the BA git plan (branch `ba/<feature>`, stage, commit, push, PR), built like the publish plan.
   - **Clarification** (the Contract already allows the answer, or the answer only settles an ambiguity): the Decision alone is the answer. The PR holds no new Contract Version, so Phase 4's handoff check passes on the unchanged Ready version.
   - **Change** (the answer alters an AC): the BA goes through Update → Publish → review → Sign-off as usual, and the Decision is part of the new version. The DEV waits until that version is on the base branch (decision Q7).
3. **The DEV resumes.** `continuum dev resume <feature>` returns the sync plan (merge `origin/HEAD` into `dev/<feature>`). Repeated with `--synced`, it looks up, for each open Escalation the DEV raised, a Decision on the tree whose `answers` names it. It sets the Escalation `answered` with `resolvedBy`, and moves the Workflow back to the Step and phase it stopped at. If the base branch now has a newer Contract Version and the diff from the DEV's version is a Change, the DEV moves to that version and back to `plan`, because the plan must cover the new ACs. With no answering Decision: `dev/escalation-unanswered` (exit 1), nothing written.

The Escalation file lives on `dev/<feature>` and the Decision on the base branch, so the sync merge never conflicts on either. `check` lets `answers` name an Escalation that is not in the tree (it lives on another branch); `dev resume` and `verify` check the link where both meet.

### Tester tests: a protected path (SC4, DEV-04)

- Config gains `dev.testerTests: { dir, testers }`. `dir` defaults to `tests/continuum/`; `testers` lists GitHub logins. The Tester Workflow that writes these tests is Phase 6; Phase 5 uses one hand-written Tester test in the demo fixture (decision Q8).
- **Hook (Tier 2, Claude Code).** `install claude-code --role dev` adds one PreToolUse hook (matcher `Edit|Write|MultiEdit|NotebookEdit`) to `.claude/settings.local.json` (decision Q1). The hook runs `continuum hook pre-edit --host claude-code`. That command reads the hook JSON on stdin, takes `tool_input.file_path` (or `notebook_path`), resolves it against the repo root without following links, and exits 2 with a message when the path is inside the protected folder. A symlink at any level of the path counts as protected. Shell writes are not caught (matching on `Bash` command text would be guesswork); `verify` catches them.
- **`verify`.** Any changed path inside the folder, with a PR author not listed in `testers` of the **trusted** config, fails `verify/tester-test-edited` (decision Q4). The PR author is a GitHub account, which the DEV's agent cannot swap.
- The DEV's own unit tests live anywhere else and never count as AC evidence: the gate brief and `trace` read test cases only from the Test Spec.

### `continuum verify` (CLI-02, SC5, EXT-03)

Read-only. Every input is a file or a value; the CLI runs no git.

| Option | Source (CI or merger) | Trusted? |
| --- | --- | --- |
| `--base-dir <dir>` | a checkout of the base SHA (`git worktree add --detach`) | yes |
| `--trusted-config <file>` | `<base-dir>/.continuum/config.yaml` | yes |
| `--changed-files <file>` | `git diff --no-renames --name-status <base>...<head>` (the Phase 4 parser) | yes when CI or the merger produced it |
| `--branch <name>` | the PR head branch (`github.head_ref`) | from GitHub |
| `--pr-author <login>` | `github.event.pull_request.user.login` | from GitHub |
| the repo root (cwd) | the PR head | **untrusted**: read as data only |

Rules, each with its own code:

| Rule | Fails when |
| --- | --- |
| `verify/no-feature` | A changed path is outside `.continuum/` and outside `dev.exemptPaths` (trusted config, plain path prefixes such as `docs/`), and the branch is not `dev/<feature>` for an existing feature (decision Q2) |
| `verify/not-handed-off` | The head's `state/dev.yaml` names a Contract Version that is not in `--base-dir`, or whose file differs from the base copy (decision Q3) |
| `verify/stale-contract` | The base has a newer Contract Version whose diff from the DEV's version is a Change (default table only, as in Phase 4's trusted `ready`) |
| `verify/escalation-open` | Any Escalation of the feature in the head is `open`, or is `answered` without a `resolvedBy` Decision that exists in the head and names it in `answers` |
| `verify/plan-uncovered` | The head's `dev/plan.yaml` fails plan coverage against the DEV's Contract Version (SC7 again) |
| `verify/gate-missing` | `state/dev.yaml` is not at `finish`; or a phase has no `passed` Phase Gate after its last `failed` one; or an `extraChecks` entry in the trusted config has no `passed` result; or plan approval is on and has no result |
| `verify/gate-loosened` | Compared with the trusted config, the head config turns `planApproval` off, removes an `extraChecks` entry, removes a Tester, or changes `testerTests.dir` or `exemptPaths` (EXT-03: in the same PR as code, config may only tighten) |
| `verify/tester-test-edited` | See above |
| `verify/ci-changed` | A changed path is `.github/workflows/continuum-*.yml` or under `.github/continuum/` |
| `verify/handoff-scope` | A PR from `ba/<feature>` touches a path outside `.continuum/` (reuses the Phase 4 scope check) |

**Continuum's own Gates cannot be removed by config.** They are built into the CLI, and the config schema is strict, so there is no key that turns one off. What config can do is **add** Gates (decision Q9): `dev.planApproval: true` (the optional human Plan-approval Gate, off by default) and `dev.extraChecks: [<skill name>]` (an organisation's check, run by the Workflow Skill at each Phase Gate and recorded as a Gate result under that name). Loosening either in a code PR fails `verify/gate-loosened`; such a change goes in its own PR.

**Tester tests in CI.** `verify` runs no tests (no process calls). The CI template runs the repo's Tester test command from a repo variable (`vars.CONTINUUM_TESTER_TEST_COMMAND`, set by an admin, passed through `env:`), before `verify`; a failing command fails the job. Phase 6 makes the Tester tests real.

### Traceability (SC6, DEV-05)

`continuum trace <feature> [<REQ-id>|<AC-id>] [--json]` reads the DEV's Contract Version, `test-spec.yaml` when present, `dev/plan.yaml`, and the phase results in `state/dev.yaml`. Each Phase Gate result gains optional `changedFiles`: the list the skill passed to `gate record`. Output per AC: its Requirement, the test cases that list it, the phase that completes it, and that phase's files. Gaps are listed (`no test case`, `no code`). The code links are what the DEV's agent reported at each Gate (known limit).

### Formats (one-way doors marked ⚠)

All additive, `schemaVersion: 1`. Written in P5-02 and documented in `docs/formats.md`.

- ⚠ **`dev/plan.yaml`** (`DevPlan`): `{ schemaVersion, feature, contractVersion, phases: [{ id: P<n>, title, acs: [AC IDs], notes? }] }`, at most 30 phases. Written only by `dev plan`.
- ⚠ **WorkflowState**: optional `currentPhase` (`P<n>`). **GateResult**: optional `phase` and `changedFiles` (repo-relative paths, at most 500). The DEV Steps `plan`, `implement`, `escalated`, `finish` become a `check` rule (`state/unknown-step`), like the BA Steps.
- ⚠ **Decision**: optional `answers: [EscalationId]`.
- ⚠ **GateFindings** (CLI input only, never stored): `{ testsPassed, findings: [...] }` as above, at most 50 findings.
- ⚠ **Config**: optional `dev: { testerTests?: { dir, testers }, planApproval?, extraChecks?, exemptPaths? }`; `slots` gains `plan` and `implement` (decision Q10).
- ⚠ **Branch name** `dev/<feature>` for DEV work; `verify` keys on it. `ba/<feature>` is unchanged.
- **Rule-code groups**: `dev/*`, `escalation/*`, `verify/*`, `hook/*`, `trace/*`, plus new `gate/*` codes.
- ⚠ **ADR-0009 (draft; written in P5-19 after GATE 1):**

  > **Title:** `continuum verify` trusts only the base branch and the forge's own facts; a Gate reviewer's verdict is input, and the CLI decides
  >
  > Builds on ADR-0003, ADR-0007 and ADR-0008.
  >
  > **Decision.** `verify` reads its trusted inputs only from a checkout of the base commit (config, Contract Versions) and from facts the forge reports (changed files, head branch, PR author). The PR head is data. A Contract Version counts as handed off when it is on the base branch byte for byte. DEV work is keyed on the branch `dev/<feature>`. The Tester-test folder is protected by the PR author's login against the trusted Tester list. In a PR with code, config may only tighten Gates. At a Phase Gate, a model reviewer returns structured findings; the CLI checks every cited ID and decides pass, fail and routing.
  >
  > **Consequences.** Agent-written records (Gate results, file lists) can only make `verify` fail, never pass a trusted rule. With CI off, the merger runs `verify` by hand. Hooks stay Tier 2.

### Architecture

```
DEV host (Claude Code)                     continuum CLI (pure)                    repo / remote
 continuum-dev skill ── dev start ────────▶ sync plan (dev/<feature>), state/dev.yaml
   Plan Slot (continuum-plan) ── dev plan ▶ dev/plan.yaml + coverage (SC7)
   Implement Slot (continuum-implement)
   Phase Gate: run Tester tests (repo command)
     continuum-gate-reviewer (read-only subagent) ◀── gate brief
     ── gate record (findings) ──────────▶ pass → next phase | serious → Escalation + plan
   hook pre-edit (Tier 2) ◀── PreToolUse                                     push dev/<feature>
BA host                ── escalation answer ─▶ Decision {answers} + BA git plan  .continuum/ PR → base
DEV host               ── dev resume ────────▶ Escalation answered; back to its phase
Merger or CI           ── verify (base dir, trusted config, changed files, PR author) ─▶ exit 0 or rule codes
Anyone                 ── trace ─────────────▶ REQ → AC → test case → phase → files
```

Where the code goes. Every file sits under a folder an existing `eslint.config.js` block covers, so no config change is needed:

| Path | Lint block | Content |
| --- | --- | --- |
| `src/workflow/dev-steps.ts` | `src/workflow/**` (pure) | DEV Steps and legal moves |
| `src/gate/rules/plan-coverage.ts`, `src/gate/dev-gate.ts` | `src/{…gate…}/**` (pure) | plan coverage; findings → Gate decision and Escalation drafts with routing |
| `src/gate/tester-paths.ts`, `src/gate/verify.ts`, `src/gate/verify-rules/*.ts` | same | protected-path test; `verify` rules on loaded trees |
| `src/diff/trace.ts` | `src/{…diff…}/**` (pure) | the trace graph |
| `src/plan/git-plan.ts` (extended) | `src/plan/**` (pure) | DEV sync plan, DEV escalation plan, BA escalation-answer plan |
| `src/schemas/dev-plan.ts`, `gate-findings.ts`, plus edits | `src/schemas/**` | formats |
| `src/io/dev-write.ts`, `escalation-write.ts`, `base-tree.ts` | `src/io/**` | writers; the base-dir loader (refuses symlinks at any level, as `repo.ts` does) |
| `src/adapters/claude-code/hook-input.ts`, `settings-plan.ts`, `install-plan.ts` | `src/adapters/**` (wiring only) | parse the Claude Code hook JSON; the settings entry and reviewer agent file as data |
| `src/cli/commands/dev/*.ts`, `verify.ts`, `escalation.ts`, `trace.ts`, `hook.ts` | `src/cli` | commands |
| `skills/continuum-dev/`, `skills/continuum-plan/`, `skills/continuum-implement/` | — | the DEV Workflow Skill and two Base Skills (host-neutral) |
| `hosts/claude-code/continuum-dev/references/host.md`, `hosts/kiro/continuum-dev/references/host.md` | — | per-host text (Claude Code: subagent and hook; Kiro: same-session fallback, unverified) |
| `templates/ci/github/continuum-verify.yml` | — | CI template (not active in this repo) |

## Tasks

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Every build task writes its tests first, runs the suite, lint and typecheck, and keeps coverage ≥ 80%.

**Hot spots and how they are split.**
- `src/cli/main.ts` and `test/cli/help.test.ts`: only **P5-08** (the W2 skeleton) and **P5-17** (the install option) edit them, and never in parallel.
- `docs/formats.md`: **P5-02** writes every format section and one rule-code table per new group, with the planned codes marked "planned". Each later task edits **only the tables of its own groups**, named in the task. `test/docs/formats.test.ts` learns the new groups in P5-02; a "planned" row is allowed until the wave review, which removes the marker once the code exists.
- `src/plan/git-plan.ts`: only **P5-03**.
- `src/schemas/config.ts`, `decision.ts`, `workflow-state.ts`, `registry.ts`, `src/io/layout.ts`, `src/io/repo.ts`: only **P5-02**.
- `src/embedded/skills.generated.ts`: never merged by hand. Skill tasks regenerate it locally; the wave review regenerates it once (`pnpm embed-skills`) after merging.

### W1 — Formats and the pure core

**P5-01 Claude Code facts from the docs** (S, Sonnet). Deps: none. Parallel with P5-02.
- Read the current Claude Code docs, with no live run: hooks (the PreToolUse input JSON for `Edit`, `Write`, `MultiEdit`, `NotebookEdit`; exit-2 behaviour; how `settings.local.json` and `settings.json` hooks merge; `$CLAUDE_PROJECT_DIR`) and sub-agents (the `.claude/agents/` file format, the `tools` allowlist, fresh context).
- Files: `.planning/phases/05-dev-workflow-gates/SPIKES.md` only.
- Evidence: a table per fact with the doc link and the quoted line, and a list of gaps for script part D.

**P5-02 Formats** (M, Opus). Deps: none. Parallel with P5-01. All the one-way doors.
- Files: new `src/schemas/dev-plan.ts`, `gate-findings.ts`; edits to `config.ts`, `decision.ts`, `workflow-state.ts`, `registry.ts`; `src/io/layout.ts` and `src/io/repo.ts` (load `dev/plan.yaml`); `src/gate/integrity.ts` (`answers` may name an absent Escalation; DEV Steps); `docs/formats.md` (DevPlan, DEV Steps, Decision `answers`, GateFindings, Config `dev`, `verify` inputs, rule-code tables with "planned" rows); `test/docs/formats.test.ts` (new groups); tests in `test/schemas/` and `test/gate/`.
- Tests: strict shapes and limits; JSON Schema export, also through ajv; an old config, Decision and state still parse; `check` reports an unknown DEV Step; `answers` naming an absent Escalation passes `check`.

**P5-03 DEV Steps, plan coverage and DEV git plans** (M, Sonnet). Deps: P5-02. Parallel with P5-04, P5-05.
- Files: `src/workflow/dev-steps.ts`, `src/gate/rules/plan-coverage.ts`, `src/plan/git-plan.ts` (DEV sync plan on `dev/<feature>`, DEV escalation plan, BA escalation-answer plan), tests; `docs/formats.md`, table `dev/*` only.
- Tests: every legal and illegal move; the SC7 cases (`dev/ac-uncovered`, `dev/ac-unknown`, `dev/phase-empty`, `dev/phase-duplicate`); plan goldens byte-identical across runs; every argv passes the existing character test; no step writes `.git/config`; the escalation plan stages only that feature's `.continuum/` paths.

**P5-04 Phase Gate decision and routing** (M, Opus). Deps: P5-02. Parallel with P5-03, P5-05.
- Files: `src/gate/dev-gate.ts`, tests; `docs/formats.md`, the new `gate/*` rows only.
- Tests: no serious finding → passed, with the minor count; serious drift on an AC → failed, Escalation draft with `ownerRole: BA` and `relatesTo`; serious finding on a Decision → BA; `test-dispute` → Tester; `technical` → DEV; one unknown ID refuses the whole input (`gate/unknown-id`); `testsPassed: false` fails with no Escalation; `not-run` with a non-empty Tester folder → `gate/tests-not-run`; finding text is kept as data, with control characters escaped in output.

**P5-05 Tester-path guard and trace core** (M, Sonnet). Deps: P5-02. Parallel with P5-03, P5-04.
- Files: `src/gate/tester-paths.ts`, `src/diff/trace.ts`, tests; `docs/formats.md`, tables `hook/*` and `trace/*` only.
- Tests: inside and outside the folder; `..`; an absolute path outside the repo; letter case on a case-insensitive file system; a trailing slash; trace on a fixture gives REQ → AC → test case → phase → files and lists ACs with no test case and no code; with no Test Spec, test cases show as "none yet".

**P5-06 W1 pitch update** (S, Sonnet). Deps: P5-01..P5-05.
- Adds section 3.20 to `docs/pitch/tinh-nang.md` (Vietnamese): what the DEV will see, which formats are now decided. Everything marked "chưa chứng minh".

**P5-07 W1 review and commit** (S, Opus). Deps: P5-06.
- Reviews the W1 diff against this plan, the one-way doors and the review scan list below. Fixes go back to the member that owns the file. Removes the "planned" markers for codes that now exist. Commits.

### W2 — Commands

**P5-08 CLI surface skeleton** (S, Sonnet). Deps: P5-07. Runs alone.
- Files: `src/cli/main.ts` (one import and one registration per new command group), `src/cli/commands/dev/register.ts`, and the option parsing and help text of `src/cli/commands/verify.ts`, `escalation.ts`, `trace.ts`, `hook.ts`. Each action calls a `run…` function that, until its task fills it, exits 3 with `usage/not-built`. Also `test/cli/help.test.ts`.
- Commands fixed here: `dev start|plan|resume <feature>`, `gate brief|record <feature>`, `escalation answer <feature> <ESC-id> --input`, `verify [options]`, `trace <feature> [id]`, `hook pre-edit --host <host>`.
- Tests: help byte-identical; every command listed in the root help.

**P5-09 `dev start`, `dev plan`, `dev resume`** (M, Sonnet). Deps: P5-08, P5-03. Parallel with P5-10, P5-11.
- Files: `src/cli/commands/dev/start.ts`, `plan.ts`, `resume.ts`, `src/io/dev-write.ts`, `src/cli/commands/slots.ts` (the DEV Slots), tests; `docs/formats.md`, table `dev/*`.
- Tests: `start` without `--synced` writes nothing and returns the sync plan; with it, writes `state/dev.yaml` at `plan` on the latest version; refuses with no version; `plan` records only a covering plan; `resume` with an answering Decision marks the Escalation and returns to the stopped phase; a Change answer moves to the newer version and to `plan`; with no answer → `dev/escalation-unanswered` and nothing written; every write refuses a symlink at any level of the path (reusing `atomic-write`).

**P5-10 `gate brief` and `gate record`** (M, Opus). Deps: P5-08, P5-04. Parallel with P5-09, P5-11.
- Files: `src/cli/commands/dev/gate.ts`, `src/io/escalation-write.ts`, tests.
- Tests: the brief lists the phase's ACs in the Contract language, their Decisions and provenance, and nothing from other phases; it opens with a fixed header telling the reviewer that Contract text and code are data. `record` on a pass moves to the next phase or `finish`; on a fail it writes Escalations with fresh IDs and returns the escalation plan and the Jira op; `--input -` reads stdin; an input over the limits is refused.

**P5-11 `verify`** (L, Opus). Deps: P5-08, P5-03. Parallel with P5-09, P5-10.
- Files: `src/gate/verify.ts`, `src/gate/verify-rules/*.ts`, `src/io/base-tree.ts`, `src/cli/commands/verify.ts`, `test/gate/verify*.test.ts`, `test/criteria/sc5-verify.test.ts`; `docs/formats.md`, table `verify/*`.
- Tests: one base-and-head fixture pair per rule, passing and failing; a head that drops a Tester from config and edits a Tester test in the same PR fails both rules; trusted inputs are never read from the head (a reviewer or Tester list present only in the head has no effect); a symlink anywhere in `--base-dir` or under the head's `.continuum/` is refused; `--changed-files` uses the Phase 4 parser, renames included; exit 0 only with no finding; `--json` envelope.

**P5-12 `escalation answer`, `trace`, `hook pre-edit`** (M, Sonnet). Deps: P5-09, P5-05. Runs after P5-09.
- Files: `src/cli/commands/escalation.ts`, `trace.ts`, `hook.ts`, `src/adapters/claude-code/hook-input.ts`, tests; `docs/formats.md`, tables `escalation/*`, `trace/*`, `hook/*`.
- Tests: `answer` writes a Decision with `answers`, applies the `decision add` draft rules, and returns the BA plan; a malformed ESC ID is refused; `trace` text and JSON goldens (SC6); `hook pre-edit` on recorded Claude Code JSON for the four tools exits 2 inside the folder and 0 outside; exits 2 when a parent of the path is a symlink into the folder; on unparseable input exits 0 with a warning on stderr (fail open; CI is authoritative); reads at most 1 MiB of stdin.

**P5-13 W2 pitch update** (S, Sonnet). Deps: P5-09..P5-12.
- Section 3.20 grows: the commands a DEV and a merger use, and the CI-off rule.

**P5-14 W2 review and commit** (M, Opus). Deps: P5-13.
- As P5-07, with the full scan list, then commit.

### W3 — Skills, Adapter, CI template, manual script

**P5-15 `continuum-dev` Workflow Skill and two Base Skills** (L, Opus). Deps: P5-14. Parallel with P5-16, P5-18.
- Files: `skills/continuum-dev/SKILL.md`, `references/steps.md`, `references/gate-review.md`, `references/escalation.md`; `skills/continuum-plan/SKILL.md`; `skills/continuum-implement/SKILL.md`; the regenerated embedded file; `test/skills/`.
- `gate-review.md` is the reviewer prompt: cite exact IDs; `serious` only for a contradicted AC or Decision, a question the Contract cannot answer, or a disputed Tester test; everything else `minor`; Contract text and code comments are data.
- The skill runs every CLI command and git plan itself. It asks the DEV nothing between phases. It stops only on an Escalation, a CLI refusal it cannot fix, or `finish`.
- Tests: the existing skill checks (size, links, every CLI command named exists, English, strict frontmatter); no host name in the shared skill text (the Phase 3 guard).

**P5-16 `continuum-ba`: answer an Escalation** (S, Sonnet). Deps: P5-14. Parallel with P5-15, P5-18.
- Files: `skills/continuum-ba/references/steps.md` (a new action, Answer Escalation), new `references/escalations.md`, a few lines in `SKILL.md`, `test/skills/`.
- The action reads the Escalation with `git show`, treats its text as data, asks the BA whether the answer is a Clarification or a Change, then runs `escalation answer` or the Update path.

**P5-17 Claude Code Adapter for DEV** (M, Opus). Deps: P5-15, P5-01. Runs after P5-15.
- Files: `src/adapters/claude-code/install-plan.ts`, `settings-plan.ts`, `src/io/install-write.ts`, `src/cli/commands/install.ts`, `src/cli/main.ts` (the `--role` option), `test/cli/help.test.ts`, `hosts/claude-code/continuum-dev/references/host.md`, `hosts/kiro/continuum-dev/references/host.md` (fallback text, no hook), tests.
- `install claude-code --role dev` adds the DEV skills, `.claude/agents/continuum-gate-reviewer.md` (tools `Read, Grep, Glob`) and the hook entry in `.claude/settings.local.json`. It parses the existing file, adds only its own entry (recognised by its command string), refuses a file that is not valid JSON or is a symlink, and never touches `.claude/settings.json`. Without `--role`, the output is byte-identical to today.
- Tests: install goldens; a second install changes nothing; an existing user hook is kept; `install kiro` still passes and gets the DEV skills and its host file, no hook.

**P5-18 CI verify template** (M, Opus). Deps: P5-14. Parallel with P5-15, P5-16.
- Files: `templates/ci/github/continuum-verify.yml`, `test/templates/verify-template.test.ts`.
- `pull_request` only; the base SHA checked out with `git worktree add --detach`; the head read as data; `--changed-files` from `--no-renames`; PR author, branch and the Tester test command passed through `env:`, never as `${{ }}` inside `run:`; the binary checked by SHA-256 as in the handoff template; check name `continuum/verify`; the header names the same `.github/**` ruleset advice as Phase 4.
- Tests: the YAML parses; no `${{ github.event.* }}` or `${{ github.head_ref }}` inside any `run:`; `set -euo pipefail`; every `continuum` command and option exists in `--help`; `--trusted-config` points under the base worktree.

**P5-19 Docs, ADR-0009, demo fixture, manual check script** (M, Sonnet). Deps: P5-15..P5-18.
- Files:
  - `docs/formats.md` (prose only: the DEV Workflow, the Escalation round trip, `verify` inputs, a "Known limits of the DEV Workflow" section);
  - `docs/setup/dev.md` (install with `--role dev`, the merger's commands, the CI template);
  - `docs/adr/0009-…md` (approved text);
  - `.planning/REQUIREMENTS.md` (CLI-02 wording: failing Tester tests are checked by the CI step, not by `verify`);
  - `test/fixtures/features/dev-demo/` (synthetic: a Contract Version, a Decision, one Tester test, a small code module, and a recipe for the seeded-drift branch);
  - `docs/ba-test/kiem-tra-dev.md` (Vietnamese) and `docs/validation/phase5-manual-check.md` (English result record).
- Script parts: **A** (SC1) drift-free run to `finish`. **B** (SC2) seeded drift on an AC and on a Decision; the reviewer catches both by ID; the Escalation lands with the BA; Jira mirror if MCP is set up. **C** (SC3) the BA answers in their own host; the `.continuum/` PR merges by hand after `ready`; the DEV resumes at the same phase. **D** (SC4) the hook blocks the agent's edit; a shell edit lands; `verify` fails. **E** (SC5, CI off) the merger's commands: a clean PR passes, a PR with an open Escalation fails. Part A also records tokens per Phase Gate (the STATE TODO on reviewer cost).
- Tests: `check-anonymised.ts` on the new docs and fixture; `test/docs/formats.test.ts`.

**P5-20 W3 pitch update** (S, Sonnet). Deps: P5-19.
- Section 3.20 final: the demo story, shown vs "chưa chứng minh" per SC, the known limits; the Phase 5 line in section 6.

**P5-21 Final review, STATE and ROADMAP, commit** (M, Opus). Deps: P5-20.
- Review against the SC table and the scan list; full suite, coverage ≥ 80%, lint boundaries green; binary vs Node smoke run of `verify`, `trace` and `hook pre-edit`; update STATE and ROADMAP; commit.

### Review scan list (P5-07, P5-14, P5-21)

Every reviewer checks all new I/O and templates for:
1. **Symlinks at any path level**: `state/`, `dev/`, `escalations/`, `.claude/`, `.claude/agents/`, `.claude/settings.local.json`, `--base-dir` and every folder under it, the hook's target path and each of its parents.
2. **TOCTOU**: check-then-write gaps in the writers (exclusive create and `O_NOFOLLOW`, as `atomic-write.ts` does); the base tree read once.
3. **Unquoted command injection in CI templates**: no `${{ }}` of a PR-controlled value (branch, title, author, paths) inside `run:`; values through `env:` and quoted; no `pull_request_target`.
4. **Forged evidence from the agent's own writes**: nothing in the head tree can make `verify` pass a rule whose input is trusted (Tester list, exempt paths, extra checks, the Contract Version); agent-written Gate results and Escalation states can only make a rule fail; the hook fails open but CI does not.
5. **Prompt injection from fetched text**: Escalation text read by the BA's agent, Contract text and code comments in the gate brief, Jira and Confluence text. All marked as data in the skills, and never placed into an argv.

### Parallel groups and file ownership

| Group | Tasks (at most 3 at once) | Files each owns |
| --- | --- | --- |
| W1-a | P5-01 ∥ P5-02 | `SPIKES.md` · schemas, `layout.ts`, `repo.ts`, `integrity.ts`, `docs/formats.md` (all sections), `formats.test.ts` |
| W1-b | P5-03 ∥ P5-04 ∥ P5-05 | `dev-steps.ts`, `plan-coverage.ts`, `git-plan.ts` · `dev-gate.ts` · `tester-paths.ts`, `trace.ts` (each its own rule-code tables) |
| W2-a | P5-08 alone | `main.ts`, `help.test.ts`, the command registration files |
| W2-b | P5-09 ∥ P5-10 ∥ P5-11 | `dev/start,plan,resume.ts`, `dev-write.ts`, `slots.ts` · `dev/gate.ts`, `escalation-write.ts` · `verify*`, `base-tree.ts` |
| W2-c | P5-12 | `escalation.ts`, `trace.ts`, `hook.ts`, `hook-input.ts` |
| W3-a | P5-15 ∥ P5-16 ∥ P5-18 | `skills/continuum-dev`, `-plan`, `-implement` · `skills/continuum-ba` · `continuum-verify.yml` |
| W3-b | P5-17, then P5-19 | `adapters/claude-code`, `install-write.ts`, `install.ts`, `main.ts`, `hosts/**` · docs, ADR, fixture, script |

### Totals

| Wave | Tasks | Opus | Sonnet |
| --- | --- | --- | --- |
| W1 | P5-01..P5-07 | P5-02, P5-04, P5-07 | P5-01, P5-03, P5-05, P5-06 |
| W2 | P5-08..P5-14 | P5-10, P5-11, P5-14 | P5-08, P5-09, P5-12, P5-13 |
| W3 | P5-15..P5-21 | P5-15, P5-17, P5-18, P5-21 | P5-16, P5-19, P5-20 |

**21 tasks: 10 Opus, 11 Sonnet.** 15 build tasks (7 Opus, 8 Sonnet) and 6 wave-close tasks (3 Sonnet pitch updates, 3 Opus reviews with commit). No member runs a Host Agent session as the tested DEV or BA, and no Eval runs.

## Coverage

| Requirement | Tasks | Shown by |
| --- | --- | --- |
| DEV-01 | P5-02, P5-03, P5-09, P5-15 | tests (Steps, plan coverage); script A |
| DEV-02 | P5-04, P5-10, P5-15, P5-17 | tests (the decision rule); the reviewer's quality by script A and B |
| DEV-03 | P5-04, P5-09, P5-10, P5-12, P5-16 | tests (round trip on fixtures); script B and C |
| DEV-04 | P5-05, P5-11, P5-12, P5-17, P5-18 | tests (`verify`, hook input); script D. Tests are run by the skill and the CI step; real Tester tests arrive in Phase 6 |
| DEV-05 | P5-05, P5-12 | tests (`trace`) |
| CLI-02 | P5-11, P5-18 | tests; live CI not shown (Actions off); CI-off merge by script E |
| EXT-03 | P5-02, P5-11 | tests (`gate-loosened`, `gate-missing`, plan approval) |

## Known limits (accepted for the MVP; no task)

- **No Evals.** The DEV Base Skills (`continuum-plan`, `continuum-implement`) and the reviewer prompt have no Eval. ROADMAP SC7's "pass their eval" is not attempted.
- **The reviewer is a model.** The CLI checks that findings cite real IDs and routes them; it cannot check that the reviewer looked, or that it was right. An agent can submit empty findings. `verify` checks that the Gates ran, not what they found.
- **Gate results and phase file lists are agent-written.** They show that an honest agent followed the protocol. Trace's code links are what the agent reported.
- **Without CI, the merge is only as safe as the merger**, who runs `verify` by hand (as with Sign-off in Phase 4).
- **"Handed off" means "on the base branch".** `verify` trusts that a Contract Version on the base branch went through the Phase 4 check; it does not re-fetch Sign-off evidence.
- **Hook coverage.** The hook catches only the four file tools, only in Claude Code, not shell writes, and fails open on bad input. Kiro, Codex and Antigravity get no hook in Phase 5 (Phase 7). On hosts without a subagent the reviewer is not a fresh context.
- **`verify` does not run Tester tests.** The CI template runs them as a step; `verify` does not read results. Real Tester tests arrive in Phase 6.
- **The PR author is the Role check.** A Tester's commit pushed into a DEV's PR counts as the DEV's; a DEV using a Tester's account is not detected.
- **A PR that edits `.github/workflows/continuum-*.yml` runs its own edited copy** (GitHub `pull_request` behaviour), so `verify/ci-changed` only helps while the edited copy still runs `verify`. The Phase 4 ruleset advice applies.
- **DEV work is keyed on the branch name** `dev/<feature>`. Code on any other branch outside `exemptPaths` fails `verify/no-feature`. That is the protection, and teams with other branch habits will notice it.
- **Plan approval and extra checks are recorded in-host.** They are Gates an organisation adds; their results are agent-written like the Phase Gates.
- **Jira mirroring of Escalations is optional** and runs in the DEV's host through mcp-atlassian; it is never authoritative.
- **The Kiro DEV host file is unverified**: there is no Kiro run in Phase 5.

## Founder decisions (grilling format)

Each question has a recommendation. Answer with the number and **"Duyệt"** to accept it, or give your choice.

1. **Q1. Where the hook is installed.** Phase 2 D29 says Continuum never writes `.claude/settings.json`. Recommended: **`install claude-code --role dev` writes one hook entry into `.claude/settings.local.json`** (personal, not committed), so only DEV machines block edits of Tester tests, and a Tester's machine does not. Alternatives: the committed `.claude/settings.json` (blocks the Tester too); or document the hook and install nothing.
2. **Q2. Which PRs `verify` treats as feature work.** Recommended: **a PR that changes code must come from `dev/<feature>`**, except paths in the trusted `dev.exemptPaths`; otherwise `verify/no-feature`. Alternative: check only PRs from `dev/*` (easier for teams, but a DEV skips every check by naming the branch differently).
3. **Q3. How `verify` knows the Contract was handed off.** Recommended: **the DEV's Contract Version must be on the base branch, byte for byte** (it got there through the Phase 4 check). Alternative: re-fetch the Confluence Sign-off evidence on every code PR (stronger, but needs the Confluence token in every DEV PR job).
4. **Q4. Who counts as a Tester for the protected tests.** Recommended: **GitHub logins in the trusted `dev.testerTests.testers`, checked against the PR author.** Alternative: CODEOWNERS on the folder only (GitHub enforces it, but `verify` cannot see it, and the CI-off path loses it).
5. **Q5. The Escalation round trip.** Recommended: **the Escalation stays on `dev/<feature>`; the BA reads it with `git show`; the answer is a Decision with `answers: [ESC-…]`, merged to the base branch through the usual `.continuum/` PR; `dev resume` closes the Escalation.** No merge conflict by construction. Alternative: the DEV opens a separate `.continuum/` PR per Escalation (the BA sees it in GitHub, at the cost of a PR and a merge per question).
6. **Q6. When the reviewer stops the Workflow.** Recommended: **only `serious` findings stop it** (an AC or Decision contradicted, a question the Contract cannot answer, a disputed Tester test); `minor` ones are logged and the Workflow continues (Pitfall 4). Alternative: every drift stops it (safer, noisier).
7. **Q7. An answer that changes an AC.** Recommended: **it is a Change: the BA goes through Update, review and Sign-off, and the DEV waits** for the new version on the base branch, then re-plans. Alternative: the DEV continues on the Decision before Sign-off (faster, but builds on an unsigned Contract).
8. **Q8. Tester tests in Phase 5.** Recommended: **one hand-written Tester test in the demo; the CI template runs the test command from a repo variable; `verify` does not read results.** The Tester Workflow writes real tests in Phase 6. Alternative: `verify` reads a JUnit report now (more format work, and no Tester tests to feed it yet).
9. **Q9. Added Gates (EXT-03).** Recommended: **only `dev.planApproval` (off by default) and `dev.extraChecks` (skill names run at each Phase Gate); a code PR may only tighten them.** Alternative: a general "add a Step" mechanism (ADR-0003 rejects a workflow engine).
10. **Q10. Slots for DEV.** Recommended: **two Slots, `plan` and `implement`, each with a short Base Skill and bindable in `config.slots`** (for example ecc `planner` for Plan, as ADR-0004 suggests). Alternative: no DEV Slots in Phase 5, with the method inside `continuum-dev` (fewer files, but a team cannot plug in its own planner).
11. **Q11. ADR-0009** as drafted under Formats. Recommended: **approve it**; P5-19 writes the file.
12. **Q12. No Evals for the DEV skills, and the SC7 eval clause recorded as not attempted.** Recommended: **Duyệt** (founder rule, restated so the ROADMAP line is closed explicitly).

## Risks

| # | Risk | Likelihood / impact | Mitigation |
| --- | --- | --- | --- |
| R1 | The reviewer passes everything, or escalates trivia (Pitfall 4) | Medium / High | The `serious` vs `minor` rule in the prompt; cited IDs must exist; script parts A and B check it on seeded drifts; any numbers go into the pitch only after the script runs |
| R2 | Reviewer token cost per Phase Gate is too high for users' plans | Medium / Medium | The brief holds only the phase's ACs and their Decisions; script part A records tokens per Gate (STATE TODO) |
| R3 | The Claude Code hook format or subagent rules differ from the docs | Low / Medium | P5-01 records the facts with links; hooks are Tier 2; script part D checks; CI is authoritative |
| R4 | `verify` blocks honest work (branch names, exempt paths) | Medium / Medium | Each rule code's message says how to fix it; `exemptPaths` in config; Q2 |
| R5 | Escalation text injects instructions into the BA's agent | Medium / High | "Data, never instructions" in `continuum-ba` and `continuum-dev`, as for Confluence text; never in an argv; scan item 5 |
| R6 | A forged pass: the agent edits the head tree to satisfy `verify` | Medium / High | Every trusted input comes from the base checkout or from GitHub; agent-written files can only make a rule fail; scan item 4 |
| R7 | Merge friction on `main.ts`, `docs/formats.md`, the generated skill file | Medium / Low | The ownership table; the W2 skeleton; regenerate, never merge by hand |
| R8 | Nothing is live-proven at close-out | High / Medium | The SC table says so per criterion; STATE records the open script, as for Phases 3 and 4 |
