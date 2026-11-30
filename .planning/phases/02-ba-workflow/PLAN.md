# Phase 2 Plan: BA Workflow on Claude Code

**Status:** Approved at GATE 1 on 2026-11-30. Design decisions D1–D24 were approved in two grilling rounds; D25–D34 record the coordinator's resolutions after the independent review (R-P2). The founder approved the SC1–SC5 bars (D27) and config changes C1 and C2 at GATE 1.
**Created:** 2026-11-30 by an Opus member; revised the same day per R-P2 (9 HIGH, 15 MEDIUM, 8 LOW findings, all applied)
**Revised 2026-11-30 after W0 spikes (P2-06).** 30 plan corrections plus H1 (credential-helper argv exemption), H2 (sandbox settings via `--settings`) and H3 (fetch credentials) from the W0 review; gaps G1–G10 are recorded in the tasks that close them. D1–D24 and the D27 bars are unchanged.
**Phase goal:** "A BA working in Claude Code goes from a vague request to a Contract that passes the Readiness Gate, never running git"
**Mode:** mvp · **Depends on:** Phase 1
**Requirements:** BA-01, BA-02, BA-03, BA-04, EXT-01; thin slices of EXT-02 (team Slot bindings) and HOST-05 (`continuum install claude-code`)
**Success criteria:** ROADMAP Phase 2, SC1–SC6
**Read with:** GLOSSARY.md, ADR-0004, ADR-0005, ADR-0007, `docs/formats.md`, `docs/restructuring-rules.md`, `docs/validation/criterion-1.md`

## Config changes needing founder approval

| # | File | Change | Tasks |
| --- | --- | --- | --- |
| C1 | `eslint.config.js` | New layer blocks only, for `src/{workflow,plan,adapters,embedded}`. Existing rules unchanged | P2-09, P2-11, P2-12 |
| C2 | `package.json` | An `embed-skills` script (`tsx scripts/embed-skills.ts`), and `build:binary` runs it first. No dependency changes; `test/deps-allowlist.test.ts` unchanged | P2-12 |
| C3 | `tsconfig.json`, `vitest.config.ts`, prettier config | No change | — |

Tasks that need C1 or C2 are tagged **[C1]** or **[C2]**. They may not merge before the founder approves the change.

## Overview

Phase 2 adds the BA Workflow:

- one Workflow Skill, `continuum-ba`;
- three Base Skills, `continuum-elicit`, `continuum-decompose` and `continuum-resolve-review`;
- the CLI commands they need: `start`, `step`, `decision add`, `slots` and `install claude-code`, plus a publish plan from `publish` and a sync plan from `start` and `step … update`;
- a deterministic Eval for each Base Skill, and end-to-end checks for SC1–SC5.

The CLI stays a pure function of the repo files. It writes every Step change and emits git plans, but never runs git (ADR-0007). Skill mechanics are tested in the repo. Skill quality is measured by Evals in isolated headless sessions, scored by `continuum check` and a scorer, with the Phase 1 SC1 method as the template.

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Tasks in one wave can run in parallel unless a dependency is listed. Each wave ends with an Opus review, a Sonnet pitch update (`docs/pitch/tinh-nang.md`) and a commit (D20). W3 runs in parallel with W1 and W2 up to P2-26; P2-27 and P2-28 join after W1 (see W3).

## Assumptions

- **Phase 1 is closed except two items, and Phase 2 does not wait for them.**
  - Phase 1 SC6 is partial: its outcome assertion stays skipped until a BA confirms `expected-classification.yaml`. Phase 2 does not touch that oracle.
  - CI has never run: GitHub Actions is disabled on the private remote by the founder's choice. All Phase 2 evidence is local: the Node test suite, and the local `bun-darwin-arm64` binary for headless runs.
- **"SC" means the Phase 2 criteria.** Phase 1 criteria are written "Phase 1 SC<n>".
- **The BA Workflow's Steps** are Start, Elicit, Decompose, Publish, Resolve Review and Update. Start, Publish and Update have no Slot. Elicit, Decompose and Resolve Review are Slots.
- **Formats stay at `schemaVersion: 1`.** Changes are additive, except F1's tightening, which Phase 1 GATE 1 decision 5 allows before the freeze. The formats freeze once SC1–SC6 are met (D11).
- **Language.** The Evals, SC1, SC2, SC3 and SC5 use `language: vi`, because Doc-C, Doc-D and Doc-E are in Vietnamese. SC4 uses `language: en`, so English is exercised end to end. Skill instructions are in English (D9).
- **Who merges.** A DEV merges the BA's pull request by hand (Pitfall 9 fallback, D4). In the runs, the operator merges it in the DEV role. The sandbox repo allows merge commits only. Auto-merge is Phase 4 (HND-01).
- **No Doc-A or Doc-B material** (D13). Private content stays in the private folder. This repo names only Doc-C, Doc-D, Doc-E and "the private folder".
- **The repo stays one package** (D23). The Phase 1 plan's "split into packages in Phase 2" is superseded.
- **Nothing in Phase 2 is authoritative.** CI never ran, the sandbox has no Actions, and `continuum verify` is Phase 5. "CI stays authoritative" (ADR-0007) describes the target, not Phase 2.

## Layout and boundaries

```
skills/                         host-neutral skill source (strict Agent Skills spec, D22)
  continuum-ba/                 Workflow Skill: Steps, Gates, Slot dispatch, BA-03, git plans
    SKILL.md
    references/                 steps.md, slot-brief.md, git-plans.md, answering-from-code.md, language.md
  continuum-elicit/             Base Skill (method only)
    SKILL.md
    references/                 taxonomy.md, recording.md
  continuum-decompose/
    SKILL.md
    references/                 ears.md, restructuring.md, self-review.md
  continuum-resolve-review/
    SKILL.md
    references/                 comment-to-decision.md
NOTICE                          credits for distilled sources (ADR-0004)
src/
  workflow/      pure: BA Step table and legal transitions (ba-steps.ts)
  plan/          pure: publish plan and sync plan builders (git-plan.ts)
  embedded/      generated: skills.generated.ts (skill files as string constants); never hand-edited
  adapters/
    claude-code/ pure wiring: install file list from embedded skills (paths, contents, Claude
                 Code-only frontmatter, manifest, AGENTS.md block, CLAUDE.md import line)
  schemas/       + Config `slots`, Classification `items` accepts `feature`, GitPlan, DecisionDraft
  io/            + Decision writer, state writes for start and step, install writer, git-dir reader
  cli/commands/  + start, step, decision-add, slots, install
scripts/
  embed-skills.ts               regenerates src/embedded/skills.generated.ts from skills/
test/
  skills/        frontmatter, sizes, links, CLI command references, no state edits, English text
  adapters/      install golden output
  workflow/, plan/, embedded/ (drift check), cli/ (new commands)
docs/schemas/v1/                JSON Schemas committed at the format freeze (P2-35)
```

Import rules (C1), proved in `test/lint/boundaries.test.ts`:

- `workflow/`, `plan/` and `adapters/` join the pure layers: no `node:fs`, `yaml`, `commander`, `io/` or `cli/`.
- `adapters/` imports only `embedded/` and plain string helpers; never `workflow/`, `plan/`, `gate/`, `diff/` or `version/`. Adapters are wiring only.
- `embedded/` imports nothing.
- `plan/` may import `diff/` and `version/` (the PR body summarises the diff), never `io/`.
- The Phase 1 rules stay: nothing in `src/` imports `bun`, the `Bun` global, `fetch`, `node:http(s)`, `node:net`, `node:child_process` or another network module (ADR-0007, D3). The CLI writes only under the repo root and never through a symlink. Reading `.git` (to locate the git dir) is a file read, not a process call.
- Skill files are not code. Their rules are checked by `test/skills/` (P2-14).

**Shared files in W1.** `src/cli/main.ts`, `eslint.config.js`, `docs/formats.md` and `src/schemas/decision.ts` are edited by several W1 tasks. They merge in task-ID order (P2-07 → P2-12); each task rebases on the one before for those files.

## Format changes

Every change keeps `schemaVersion: 1` and lands before the freeze (D11).

### F1. BA Step values and legal transitions in `state/ba.yaml`

- **Schema:** unchanged. `WorkflowState.currentStep` stays `NonEmptyText`, because DEV and Tester Steps arrive in Phases 5–6. `src/workflow/ba-steps.ts` exports `BA_STEPS = ["elicit", "decompose", "publish", "resolve-review", "update"]` and the table below. The Step list is a `check` rule, not a JSON Schema enum, so external validators do not see it.
- **Transitions.** Anything else is refused. Moving to the current Step is a no-op that exits 0.

  | From | To |
  | --- | --- |
  | (no state) | `elicit`, only through `continuum start` |
  | `elicit` | `decompose` |
  | `decompose` | `elicit`, `publish` |
  | `publish` | `resolve-review`, `update` |
  | `resolve-review` | `update`, `publish` |
  | `update` | `elicit`, `decompose`, `publish` |

- **Gate result on leaving Decompose.** Leaving `decompose` appends a `readiness` `GateResult`. It is recorded, never required (D26; Phase 1 GATE 1 decision 2). Leaving `elicit` records nothing: `step` already refuses on invalid files.
- **`publish` moves the Step itself (D26).** From `decompose`, `resolve-review` or `update` it sets `currentStep: publish` with its Readiness result; from `publish` it makes no move; from `elicit` it refuses with `step/illegal-transition`. With no state file it still creates one with `currentStep: publish`, as in Phase 1.
- **Rule codes:** `state/unknown-step` (kind `invalid`, exit 2): a BA state file's `currentStep` is not in `BA_STEPS`. `step/illegal-transition` (exit 3): the message lists the legal targets. `step/no-state` (exit 3): the message says to run `continuum start <feature>`. An unknown Step name is `usage/invalid-arguments`.
- **`docs/formats.md`:** the WorkflowState section gains the table and both rules above. The Layout line becomes "`start`, `step` and `publish` write `state/ba.yaml`; only `publish` writes `versions/`". The codes join the Rule codes tables.
- **Why allowed:** this is a tightening, not an additive change. A `state/ba.yaml` with another `currentStep` becomes invalid. No CLI ever wrote another value (Phase 1 wrote only `publish`), and Phase 1 GATE 1 decision 5 allows breaking changes until the end of Phase 2.

### F2. `slots:` in `.continuum/config.yaml` (team bindings only, D4)

- **Schema:** `Config` gains an optional `slots`, a strict object with optional keys `elicit`, `decompose` and `resolve-review`. Each value is a skill or command name: at most 64 characters, matching `^[a-z0-9]+([.-][a-z0-9]+)*$`. Spec Kit v1.4.5 installs clarify as the skill `speckit-clarify` (P2-05). Dots stay allowed for other toolkits' command names; the regex is unchanged.

  ```yaml
  schemaVersion: 1
  language: vi
  slots:
    elicit: speckit-clarify
  ```

- **Read by:** `continuum slots [--json]` (F6). The Workflow Skill reads only this output, never `config.yaml`. A binding to a skill the Host Agent lacks is handled by the Workflow Skill: it tells the BA and falls back to the Base Skill.
- **Rule codes:** none new. A bad name or unknown key is `schema/invalid`.
- **`docs/formats.md`:** the Config section gains `slots`, the keys, the name rule and the fallback rule. Personal bindings and the full Slot Brief stay in Phase 7 (EXT-02).
- **Why additive:** the key is optional, and `Config` is strict, so no valid file had `slots` before.

### F3. `classification.items` accepts `feature` (D12)

- **Schema:** `Classification.items` becomes `z.array(z.union([ContractItemId, z.literal("feature")])).min(1)`. `relatesTo` and every other ID list keep `ContractItemId`.
- **Behaviour:** a classification Decision listing `feature` overrides the default outcome of a header edit by the usual rules (latest `createdAt` wins, ties are errors, `ai-inferred` never applies, `classification/item-not-in-diff` applies).
- **`docs/formats.md`:** "The feature header cannot be named" and the note in the Feature header row are replaced. The Phase 1 follow-up and the STATE TODO close.
- **Why additive:** the accepted values only grow; listing `feature` was `schema/invalid` before.

### F4. Git plans: the publish plan and the sync plan (D3, D25, ADR-0007)

- **Schema:** `GitPlan`, a strict Zod object in `src/schemas/git-plan.ts`, exported by `schema export`. Each step is `{ id, argv, skipIf?, ifFails? }`. `skipIf` is an argv; when it exits 0, the step is skipped. `ifFails` is an argv run once when `argv` fails; if it fails too, the skill stops.
- **Publish plan.** `continuum publish <feature> --json` adds `plan` to `data`, both when it writes `vN` and when the draft is unchanged (then the plan names the latest version, so a failed push can be retried). Text output prints the plan after the result. A refusal (exit 2 or 3) has no plan.

  ```json
  {
    "schemaVersion": 1,
    "kind": "publish",
    "feature": "password-reset",
    "version": "v2",
    "branch": "ba/password-reset",
    "files": [".continuum/config.yaml", ".continuum/features/password-reset/contract.yaml"],
    "messageFiles": {
      "commit": { "path": ".git/continuum/commit-message.txt", "text": "docs: publish password-reset Contract v2\n" },
      "pullRequest": { "path": ".git/continuum/pr-body.md", "text": "…" }
    },
    "steps": [
      { "id": "branch", "argv": ["git", "switch", "ba/password-reset"],
        "ifFails": ["git", "switch", "-c", "ba/password-reset"] },
      { "id": "stage", "argv": ["git", "add", "--", "…every entry of files"] },
      { "id": "commit", "skipIf": ["git", "diff", "--cached", "--quiet"],
        "argv": ["git", "commit", "-F", ".git/continuum/commit-message.txt"] },
      { "id": "push", "argv": ["git", "-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential", "push", "origin", "ba/password-reset"] },
      { "id": "auth", "argv": ["gh", "auth", "status"] },
      { "id": "pr", "skipIf": ["gh", "pr", "view", "ba/password-reset", "--json", "url"],
        "argv": ["gh", "pr", "create", "--head", "ba/password-reset", "--title", "password-reset/v2",
                 "--body-file", ".git/continuum/pr-body.md"] }
    ]
  }
  ```

- **Sync plan (D25).** BA-02's "pull". When `start` would create the BA state, or on `step <feature> update`, the command emits `data.sync` (`kind: sync`) **and writes nothing**. The skill runs the plan, then repeats the command with `--synced`, which writes. Steps:
  1. `git -c credential.helper= -c credential.helper=!gh auth git-credential fetch origin` (the same constant as push, H3: plain HTTPS git has no usable credentials headless on a private remote, SPIKES (a));
  2. `git switch ba/<feature>`, `ifFails` `git switch -c ba/<feature> origin/HEAD`;
  3. `git merge --no-edit origin/HEAD` (never `--ff-only`, which fails once the branches diverge). A conflict stops the plan and goes to the Workflow Skill's conflict path.
- **Content rules** (pure function of the repo files, byte-identical across runs):
  - `files` lists `.continuum/config.yaml` and every file in the feature folder, sorted, all under `.continuum/`. Staging an unchanged file is a no-op, so the CLI needs no git status.
  - **No free text in `argv` (H7).** Every argv element matches `^[A-Za-z0-9._/@:=-]+$`, except one named exemption (H1): the CLI constant `GH_CREDENTIAL_HELPER = "credential.helper=!gh auth git-credential"`, defined in `src/plan/`, which never contains derived text. Push and fetch use it; nothing else may fall outside the class. The branch is `ba/<feature>`, where `<feature>` is already the kebab-case `FeatureId`. The PR title is `<feature>/v<N>`. The commit message and PR body travel only in `messageFiles`; the skill writes them with the host's file-write tool (no shell) at the named paths, then runs the argv.
  - `messageFiles` paths sit inside the git dir: `.git/continuum/…` when `.git` is a folder; when `.git` is a file (a linked worktree), the CLI reads its `gitdir:` line. If any argv element fails the character test, the command refuses with `plan/unsafe-argument` (exit 3) and emits no plan.
  - The PR body (English only, golden-tested) holds the version, `contentHash`, the Readiness summary, open counts, a `diff` summary against the previous version, and a line saying a DEV merges by hand until Phase 4. No clock value other than `publishedAt`.
- **`docs/formats.md`:** a new "Git plans" section with the shape, the content rules, and a statement that a plan limits what an honest agent does but enforces nothing. The `--json` `data` list gains `plan` for `publish` and `sync` for `start` and `step`. `plan/unsafe-argument` joins Usage errors.
- **Why additive:** new output keys and one exported schema; no stored file changes.

### F5. `decision add` (D2)

- **Command:** `continuum decision add <feature> --input <file|-> [--json]`.
- **Input:** a YAML or JSON `DecisionDraft`: the Decision format without `schemaVersion`, `id`, `feature` and `createdAt`. `-` reads stdin, injected through `CliContext` so tests stay in-process.
- **Writes** `decisions/DEC-YYYYMMDD-xxxx.yaml`: `id` from the existing ID factory, `createdAt` from the same clock (so `decision/created-at-date` holds by construction), `schemaVersion: 1` and `feature`. Created exclusively; on an ID clash it draws a new suffix, up to 8 times.
- **Refuses, writing nothing:** an invalid draft (`schema/invalid`, exit 2, located in the input); a `resolves` or `relatesTo` ID in neither the Contract nor any version (`integrity/dangling-reference`, exit 2); a feature whose files are already invalid (exit 2); a `classification` whose versions do not exist (`classification/unknown-version`, exit 2); 8 clashes (`decision/id-conflict`, exit 3).
- **Does not** edit `contract.yaml`. The agent sets `resolvedBy` itself, then runs `continuum check` (D2). `provenance` in a draft is written by the agent; the provenance-honesty check (Evals) covers it.
- **`docs/formats.md`:** the Decision section gains "Creating a Decision" with the draft shape. `decision/id-conflict` is listed under Usage errors, since it is not a file finding.
- **Why additive:** the Decision format does not change.

### F6. Command outputs (M7)

| Command | `--json` `data` | New rule codes |
| --- | --- | --- |
| `start <feature> [--language] [--synced] [--json]` | `{ feature, currentStep, written: [file…], sync? }` | uses `init`'s refusals as usage errors under `--json` |
| `step <feature> <step> [--synced] [--json]` | `{ feature, from, to, gateResult?, sync? }` | `step/illegal-transition`, `step/no-state` |
| `slots [--json]` | `{ slots: [{ slot, skill, source: team \| base }] }` in the order elicit, decompose, resolve-review | — |
| `decision add` | `{ feature, id, file, createdAt }` | `decision/id-conflict` |
| `install claude-code [--json]` | `{ written: [file…], unchanged: [file…] }` | `install/user-content` (exit 3) |
| `status` | gains `language` (additive) | — |
| `publish` | gains `plan` (F4) | `plan/unsafe-argument` |

`docs/formats.md` "`data` per command" gains every row. `test/docs/formats.test.ts` fails on any undocumented code.

## Tasks

Each task gives size, model, dependencies, files, tests (written first) and the evidence that it is done.

### W0 — Sandbox repo and spikes

**P2-01 Create `continuum-sandbox`** (S, Sonnet) — SC4, SC5

- A separate private repo `CheesesNguyen/continuum-sandbox` (D7, D20): README, default branch, `origin/HEAD` set, merge commits only (squash and rebase merges off), no Actions.
- Evidence: URL, default branch and merge setting, noted in `SPIKES.md`. Nothing from the private folder goes into the sandbox except what a run writes.

**P2-02 Spike (a): `gh` Keychain auth inside the Claude Code sandbox** (S, Sonnet) — BA-02, SC4

- Depends on: P2-01. Files: `.planning/phases/02-ba-workflow/SPIKES.md` (a).
- Method: in a sandbox clone with the sandbox on, `allowedDomains` `github.com` and `api.github.com`, and `allowUnsandboxedCommands: false`, run `gh auth status`, an HTTPS `git push` and `gh pr create`.
- Evidence: commands, settings and a verdict, with the account name and token scopes redacted. The fallback the Workflow Skill offers the BA (for example `! gh auth login`).

**P2-03 Spike (b): headless project skills and isolation** (S, Sonnet) — method for SC1–SC6

- Files: `SPIKES.md` (b).
- Method: a temporary workspace with one trivial skill in `.claude/skills/`, run as `claude -p --setting-sources project` with no MCP and user-level plugins and hooks off. Check that the skill is listed and that a natural-language prompt triggers it (the Skill tool in the stream-json trace); that the `init` event shows no SessionStart hook output; and that `AGENTS.md` is read when `CLAUDE.md` holds `@AGENTS.md`.
- Evidence: the exact command line and a trace excerpt, saved as the probe recipe for P2-22.

**P2-04 Spike (c): embedding text assets without Bun-only APIs** (S, Sonnet) — HOST-05, ADR-0005

- Files: `SPIKES.md` (c).
- Method: confirm that `import … with { type: "text" }` does not work under Node 22, tsx and vitest, and that a generated module of string constants does work in all of them and in `bun build --compile` (D30).
- Evidence: results per runtime. If the generated module fails anywhere, escalate.

**P2-05 Spike (d): what Spec Kit clarify (`speckit-clarify`) needs** (S, Sonnet) — SC5, EXT-02

- Depends on: P2-01. Files: `SPIKES.md` (d).
- Method: install the released Spec Kit (MIT) in the sandbox (D20). Record its exact installed name, what clarify needs before it runs (a `spec.md`, a folder layout, a branch-name check), and how Spec Kit's feature override avoids the branch check.
- Evidence: the prerequisites and the minimal `spec.md` the Workflow Skill must render (D28). If clarify still needs `speckit-specify`, escalate (resolved: it does not).

**P2-06 W0 review, pitch and commit** (S, Opus review; Sonnet pitch)

- Depends on: P2-01..P2-05.
- Opus checks each verdict against its evidence and checks the redaction; `check-anonymised.ts` runs on `SPIKES.md`. Pitch. Commit.

### W1 — CLI

**P2-07 `classification.items` accepts `feature`** (S, Sonnet) — F3, CTRT-08

- Files: `src/schemas/decision.ts`, `src/diff/overrides.ts` (only if needed), `docs/formats.md`, `test/schemas/decision.test.ts`, `test/diff/overrides.test.ts`, `test/criteria/c5-json-schema.test.ts`.
- Tests first: `items: [feature]` parses in Zod and in ajv against the exported schema; a downgrade of a summary edit makes the header a Clarification; an escalation of a title edit makes it a Change; `feature` with no header difference is `classification/item-not-in-diff`; `ai-inferred` never applies; `relatesTo: [feature]` is still `schema/invalid`.
- Evidence: tests green; `test/docs/formats.test.ts` green.

**P2-08 `slots:` and `continuum slots`** (S, Sonnet) — F2, F6, EXT-02 (thin), SC5

- Depends on: P2-05 (the real binding name).
- Files: `src/schemas/config.ts`, `src/cli/commands/slots.ts`, `src/cli/main.ts`, `docs/formats.md`, `test/schemas/config.test.ts`, `test/cli/slots.test.ts`, `test/cli/help.test.ts`.
- Tests first: config without `slots` still valid; the Spec Kit name accepted; bad names and unknown keys rejected; `slots --json` in fixed order with `team` or `base`; byte-identical output; `--help`.
- Evidence: tests green; `schema export` includes `slots`.

**P2-09 BA Steps: `start`, `step`, and `publish` moving the Step** (M, Sonnet) — F1, F6, BA-01, BA-02 **[C1]**

- Files: `src/workflow/ba-steps.ts`, `src/io/state.ts`, `src/cli/commands/start.ts`, `step.ts`, `publish.ts`, `status.ts` (`language`), `src/gate/integrity.ts`, `src/cli/main.ts`, `eslint.config.js`, `docs/formats.md`; tests in `test/workflow/`, `test/cli/start.test.ts`, `step.test.ts`, `publish.test.ts`, `status.test.ts`, `test/lint/boundaries.test.ts`.
- `start <feature> [--language vi|en] [--synced] [--json]`: when the BA state is missing and `--synced` is absent, writes nothing and returns the sync plan (P2-11 supplies the builder; until then a stub). With `--synced`, creates `config.yaml` and the Contract skeleton when missing (the `init` code path, never overwriting) and `state/ba.yaml` at `elicit`. With a state present, reports the current Step and changes nothing.
- `step <feature> <step> [--synced] [--json]`: refuses on invalid files (exit 2), a missing state or an illegal transition (exit 3). `update` without `--synced` returns the sync plan and writes nothing. Otherwise records the Gate result on leaving `decompose` and writes the new Step atomically.
- `publish` moves the Step as in F1.
- Tests first: every pair of the table; `start` on an empty repo, an existing feature and a resumed one; `--synced` gating for `start` and `update`; the `readiness` result on leaving `decompose`; `publish` from each Step; `state/unknown-step` in `check`; `status` shows the Step and `language`; boundary lint for `workflow/`; byte-identical output.
- Evidence: tests green; the Phase 1 SC4 round-trip test still green.

**P2-10 `continuum decision add`** (M, Sonnet) — F5, F6, BA-01

- Files: `src/schemas/decision.ts` (`DecisionDraft`), `src/io/decision-write.ts`, `src/cli/commands/decision-add.ts`, `src/cli/context.ts` (stdin), `src/cli/main.ts`, `docs/formats.md`, `test/cli/decision-add.test.ts`.
- Tests first: a valid draft writes one file with a date-matched `createdAt` that passes `check`; stdin input; an invalid draft, a dangling reference and an unknown classification version write nothing; clash retry with an injected random; 8 clashes give `decision/id-conflict`; the `--json` envelope; byte-stable output for a fixed clock and random.
- Evidence: tests green; the Phase 1 deferred item "`decision add`" closes.

**P2-11 Git plans: publish and sync** (M, Opus) — F4, BA-02, ADR-0007 **[C1]**

- Depends on: P2-09.
- Files: `src/schemas/git-plan.ts`, `src/schemas/registry.ts`, `src/plan/git-plan.ts`, `src/io/git-dir.ts`, `src/cli/commands/publish.ts`, `start.ts`, `step.ts`, `eslint.config.js`, `docs/formats.md`; tests in `test/plan/git-plan.test.ts`, `test/io/git-dir.test.ts`, `test/cli/publish.test.ts`, `test/criteria/c5-json-schema.test.ts`.
- Tests first:
  - publish plans for a first and a later version; an unchanged publish emits the plan for the latest version;
  - the retry path (commit `skipIf` present) and the second-PR path (pr `skipIf` present);
  - every argv element matches `^[A-Za-z0-9._/@:=-]+$`, including for a feature title and PR body full of `$(…)`, backticks and quotes; `plan/unsafe-argument` when the git dir path fails the test;
  - `messageFiles` paths for a `.git` folder and a `.git` file; every `files` entry under `.continuum/`, sorted;
  - sync plans from `start` and `step update`, and that neither writes a file; the sync plan's fetch uses the credential-helper constant;
  - the credential-helper constant is the only argv element outside the character class; push and fetch use it; no `-u` anywhere; the plan has a `gh auth status` step before `pr` (H1, H3);
  - golden PR body (English only); the plan validates in Zod and ajv;
  - `src/` still imports no `child_process`; byte-identical output.
- Evidence: tests green; `schema export` includes `GitPlan`.
- H1 is a change to a review rule (H7), not to D1–D24; the coordinator approves the exemption explicitly. Rejected alternative: `gh auth setup-git`, which writes the user's global git config.

**P2-12 Embedded skills and `continuum install claude-code`** (M, Sonnet) — HOST-05 (thin), D18, D30 **[C1] [C2]**

- Depends on: P2-04. Uses two placeholder skills in `test/fixtures/skills/` until W2 lands.
- Files: `scripts/embed-skills.ts`, `package.json`, `src/embedded/skills.generated.ts`, `src/adapters/claude-code/install-plan.ts`, `src/io/install-write.ts`, `src/cli/commands/install.ts`, `src/cli/main.ts`, `eslint.config.js`, `docs/formats.md`; tests in `test/embedded/`, `test/adapters/claude-code-install.test.ts`, `test/cli/install.test.ts`.
- Behaviour:
  - `embed-skills` writes entries sorted by path, uses `JSON.stringify` for keys and contents, and decodes UTF-8 fatally (`new TextDecoder("utf-8", { fatal: true })`, failing on invalid bytes). `import … with { type: "text" }` is rejected: it fails under Node, tsx and vitest (SPIKES (c)). Add a `.gitattributes` line `skills/** text eol=lf` so a Windows checkout cannot break the drift test.
  - Writes each skill to `.claude/skills/<name>/` (`SKILL.md`, `references/`). The installed `SKILL.md` adds Claude Code-only frontmatter (for example `argument-hint`).
  - Writes `.claude/skills/<name>/.continuum-manifest.json` with the Continuum version and the sha256 of every file written. An existing file is replaced only when its hash equals its manifest entry. Anything else is user content: `install/user-content` (exit 3), listing the files, writing nothing.
  - Writes or refreshes one `AGENTS.md` block between `<!-- continuum:begin -->` and `<!-- continuum:end -->`, holding routing lines that name skills exactly: "When the user wants to start, write or change a requirement, use the continuum-ba skill."; a line for questions about how the system works today (BA-03); one line per hand-off naming the next skill; each line also in the configured language (D9); and the rule "never run git yourself; follow the plans the CLI emits". Text outside the markers is never touched. The block is required for natural-language triggering (SPIKES (b) follow-up); without it a skill starts only when named.
  - If `CLAUDE.md` exists without an `@AGENTS.md` line, appends one; never creates `CLAUDE.md`. Never writes `.claude/settings.json` (D29). M3 / G5 are closed: with `AGENTS.md` and no `CLAUDE.md`, Claude Code 2.1.332 loads `AGENTS.md` natively through the builtin `cc-plugin-agents-md` plugin, 10 of 10 sessions (SPIKES (b), M3 probe), so D18 stands.
  - Build all six binary targets once (G4: `linux-x64`, `linux-arm64`, `darwin-x64`, `windows-x64`, `windows-arm64`, plus the local one) and compare install output on any that can run; P2-36 audits.
  - Writes only under the repo root, never through a symlink; runs no process.
- Tests first: golden install on an empty repo; a second run is a no-op; an edited `SKILL.md` and an edited `references/` file are both refused; `AGENTS.md` user text kept byte for byte; one `CLAUDE.md` import; a symlinked `.claude/skills` refused; the drift test (`skills.generated.ts` equals a fresh `embed-skills` run); the block names `continuum-ba` exactly and is idempotent; `CLAUDE.md` still imports `@AGENTS.md` after a re-run; generator output is sorted; invalid UTF-8 fails `embed-skills`; boundary lint (`adapters/` imports only `embedded/`); the local binary's install output equals Node's.
- Evidence: tests green; one binary comparison recorded.

**P2-13 W1 review, pitch and commit** (S, Opus review; Sonnet pitch)

- Depends on: P2-07..P2-12.
- Opus reviews W1 against ADR-0005, ADR-0007, the boundaries and F1–F6, and checks by hand the install overwrite and symlink paths and the argv safety test. CRITICAL and HIGH findings are fixed. Pitch. Commit.
- Evidence: review notes closed; `pnpm -s test`, lint, typecheck and coverage ≥ 80% green.

### W2 — Skills

Every W2 member runs with user-level plugins and hooks off, so no cross-session memory reaches them (H9). W2 members never read the private folder.

**P2-14 Skill mechanics tests** (S, Sonnet) — EXT-01

- Depends on: P2-12 (placeholders).
- Files: `test/skills/spec.test.ts`, `cli-references.test.ts`, `content.test.ts`, `test/helpers/skills.ts`.
- Checks on every directory under `skills/`, written first against the placeholders:
  - frontmatter has only standard keys (`name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools`); `name` equals the directory and follows the Agent Skills name rule; `description` has 1–1,023 characters and starts with "Use when";
  - the body is under 500 lines; every `references/` link resolves and is one level deep;
  - every `continuum <command> [options]` a skill names exists, with those options, in the built Commander program;
  - no skill tells the agent to write under `state/` or `versions/`, and none puts plan text into a shell command (lines naming them must say "never");
  - instruction text is English: no Vietnamese diacritics outside fenced examples (D9);
  - `continuum-ba` names each Base Skill and Slot; each Base Skill says it never changes Workflow state; `continuum-elicit` contains the question block of the "Question block" section exactly.
- Evidence: green on the placeholders; failing on seeded bad skills.

**P2-15 `continuum-ba`, the Workflow Skill** (L, Opus) — BA-01, BA-02, BA-03, BA-04, EXT-01, EXT-02 (thin)

- Depends on: P2-02, P2-03, P2-05, P2-08..P2-11, P2-14.
- Files: `skills/continuum-ba/SKILL.md`; `references/steps.md`, `slot-brief.md`, `git-plans.md`, `answering-from-code.md`, `language.md`.
- Content:
  - **Entry.** On any BA request about a new or existing Contract, run `continuum status --json` and `continuum start <feature> --json`; run any sync plan, then `start --synced`; go to the current Step. Never wait on a blank prompt.
  - **Steps and Gates.** Every Step change through `continuum step`. `continuum check` at the end of each Slot. `publish` moves the Step itself.
  - **Git plans.** Write each `messageFiles` entry with the file-write tool, then run each step's `argv` exactly, honouring `skipIf` and `ifFails`. **Never interpolate plan text into a command.** Stop at the first failure and explain it in business terms. Give the BA the PR URL. Run the plan's `gh auth status` step first. If it fails with `x509` or `OSStatus`, tell the BA the assistant's safety box is blocking GitHub and point to the macOS note in `git-plans.md`; never edit settings yourself. Any other failure: offer `! gh auth login`, the only `!` command allowed, then check again. If both fail, stop; the changes stay in the working folder. Never ask the BA to run git or gh.
  - **Conflicts.** When a sync merge conflicts in `.continuum/`, explain each conflict by item ID and both values (`continuum diff`), ask the BA which holds, write it, and finish the merge.
  - **Slot dispatch.** Read `continuum slots --json`. Hand the bound skill or the Base Skill a Slot Brief: inputs, required output (`contract.yaml` and Decisions in the documented formats), where to write. Dispatch every Slot skill by exact name ("Use the <skill> skill …"). For Spec Kit clarify, write `specs/<id>/spec.md` (the SPIKES (d) shape; check the file exists, G8) and `.specify/feature.json` (`{"feature_directory":"specs/<id>"}`, not the env var, which does not persist between Bash calls), dispatch "Use the speckit-clarify skill", and never run `speckit-specify` (D28). Read the updated `spec.md` after clarify to turn answers into Decisions; P2-15 checks the answer write-back on the sandbox before W4 (G3). Everything reformatted from an outside format is `ai-inferred` (ADR-0004).
  - **Confirmation.** When only `gate/provenance` and `gate/open-questions` remain, walk the BA through each `ai-inferred` item and Open Question, one at a time; mark `confirmed` only after the BA's answer.
  - **BA-03 (D8).** Answer "how does the system do X today?" from the code, cite `path:line`, and use the fixed phrase from `answering-from-code.md` when unsure or when the code does not show it.
  - **Language (D9).** Read `language` from `continuum status --json`; speak and write Contract content in it.
  - The suggested permission rules (allow `Bash(continuum *)`, ask on `git push` and `gh pr create`) are documented in `git-plans.md` (D29), plus a macOS sandbox note (H2): (1) narrow `excludedCommands` for `gh auth status`, `gh pr view *` and `gh pr create *`, with `ask` rules, in the BA's `settings.local.json`; (2) `enableWeakerNetworkIsolation: true` only for MITM-proxy networks or if (1) fails, with its trade-off stated. Neither is written by `install` or a skill (D29). The note says local evidence is macOS only; Linux, Windows and `GH_TOKEN` setups are untested (G7).
  - **Hand-offs.** Each hand-off names the next skill exactly; never rely on description matching (SPIKES (b)).
- Evidence: P2-14 green; an Opus self-review against the GLOSSARY.

**P2-16 `continuum-elicit`** (M, Opus) — BA-01, EXT-01

- Depends on: P2-10, P2-14.
- Files: `skills/continuum-elicit/SKILL.md`, `references/taxonomy.md`, `references/recording.md`.
- Method (D5): write a provisional Contract first; then ask at most 5 questions, one at a time, each as the question block (below); record each answer at once (edit `contract.yaml`, or `continuum decision add` when an answer settles a point); mark inferred content `ai-inferred`; when the BA says the point is not known, record an Open Question. Taxonomy from the Readiness Gate rules and `docs/restructuring-rules.md`: scope and Requirements; who, what, why; Fields and their five attributes; Messages; failure behaviour; states; constraints; outside documents; terminology.
- Distilled in our own words from Spec Kit's clarify (`speckit-clarify`) and from `grilling`, `grill-with-docs` and `domain-modeling` (ADR-0004).

**P2-17 `continuum-decompose`** (M, Opus) — BA-01, EXT-01

- Depends on: P2-14.
- Files: `skills/continuum-decompose/SKILL.md`, `references/ears.md`, `restructuring.md`, `self-review.md`.
- Method: Requirements and EARS-part ACs per the restructuring rules; a self-review for ambiguity, duplication, conflict and coverage gaps; `continuum check`, fixing every finding except `gate/provenance` and `gate/open-questions`. Never write `stated` or `none` for anything the input or the BA did not say.

**P2-18 `continuum-resolve-review`** (M, Opus) — BA-01, EXT-01

- Depends on: P2-10, P2-14.
- Files: `skills/continuum-resolve-review/SKILL.md`, `references/comment-to-decision.md`.
- Method (D4): take the comments the BA pastes or forwards; for each, ask the BA what was decided; write a Decision with `continuum decision add`, edit `contract.yaml` to match, set `resolvedBy`; a comment that cannot be settled becomes an Open Question. Then `continuum publish`; for each comment whose class differs from `continuum diff`'s default, ask the BA and write a classification Decision (`from` the reviewed version, `to` the new one), `confirmed` only after the BA agrees (D32).

**P2-19 `NOTICE` and licence checks** (S, Sonnet) — EXT-01, ADR-0004

- Files: `NOTICE`; a check in `test/skills/content.test.ts`.
- Read each licence before crediting: Spec Kit (ideas from clarify, `speckit-clarify`), and Matt Pocock's `grilling`, `grill-with-docs` and `domain-modeling` (expected MIT). Record URL, licence and the idea used; stop and raise any surprise.
- Evidence: `NOTICE` with each licence confirmed; a test that every distilled source is named.

**P2-20 Embed the real skills** (S, Sonnet) — HOST-05

- Depends on: P2-12, P2-15..P2-19.
- Regenerate `skills.generated.ts`, refresh the install golden, drop the placeholders, install on a scratch repo with the local binary.
- Evidence: drift and golden tests green; on a scratch install with the `AGENTS.md` block, the natural prompt "I want to start writing a new requirement." triggers `continuum-ba` headless in 3 of 3 runs (P2-03 recipe, without `--disable-slash-commands`), plus the same in Vietnamese (D9) and one by-name control run. W0 saw 5 of 5 on one trivial skill; this must be re-measured on the real multi-skill block and long skill body (G2). Whether a Vietnamese request triggers through a Vietnamese line, an English line or both is measured here (G1).

**P2-21 W2 review, pitch and commit** (S, Opus review; Sonnet pitch)

- Depends on: P2-14..P2-20.
- Opus reviews the skills against D5, D8, D9, D21, D22, ADR-0004 and the GLOSSARY: no state edits, no copied source text, no interpolated plan text, no host-specific frontmatter in `skills/`. Pitch. Commit. **This commit is the frozen skills version for W4.**

### W3 — Eval kits and answer keys

W3 runs in parallel with W1 and W2 up to P2-26. P2-27 needs the F2 and F4 shapes (P2-08, P2-11), and P2-28 needs P2-27. Kit authors never edit skills. Keys, inputs, scorers, samples and transcripts live in `continuum-private/validation/<eval>/`; only procedure docs are committed. An Opus member drafts each key; the founder signs it (D16).

**P2-22 Shared Eval harness and isolation probe** (L, Opus) — method for SC1–SC6

- Depends on: P2-03. Its dry run uses a hand-copied placeholder skill and the `AGENTS.md` block copied from the install golden (real `install` once P2-12 lands); a no-skill baseline uninstalls the skills (empty `.claude/skills`).
- Private (`continuum-private/validation/harness/`):
  - `setup.sh`: a fresh git workspace with the skills installed and the binary in a separate folder; the simulated BA's document in a separate folder that the skill session's settings deny (`permissions.deny` `Read` plus the sandbox);
  - `drive.ts`: alternates turns between the skill session and the simulated-BA session through `claude -p --resume`, with a turn cap; both sessions use `--setting-sources project`, a fixed `--allowedTools` list and permission mode, recorded per run; never `--disable-slash-commands` (it removes every skill); start with `env -i` plus the login variables; all sandbox keys in one `--settings` value (M5: with `allowUnsandboxedCommands: false` from `--settings`, sandbox-loosening keys in the project file are ignored); the harness never relies on the slash form of a skill;
  - `probe.sh`: run on **both** sessions; no MCP, no user-level plugins or hooks, no SessionStart hook output, no memory; the skill session's `init.skills` equals the bundled set pinned for the recorded Claude Code version plus the Continuum skills; the BA session's equals the bundled set only; the bundled set is recorded per Claude Code version (G9); any Skill call outside the Continuum skills discards the run;
  - a leak grep over both transcripts for private paths, key file names, the BA workspace path and the BA document's file name.
- Public: `docs/validation/eval-method.md`: steps, isolation rules (including **no cross-session memory**), leak and discard rules, the question block, the simulated-BA rules, and "any change to a prompt, harness or scorer needs a fresh set of three runs".
- **Simulated-BA rules (H1, H2):**
  - answers only the question asked, in at most 3 sentences, quoting at most one table row, and never volunteers other facts;
  - in every Base Skill Eval, when its document is silent it **must** answer exactly "the document does not say" (in the configured language) and **must never** accept a recommendation;
  - only in SC2 and SC5 it **must** accept the recommendation on a point the key lists as silent, and only on those points;
  - never types a git, gh or `!` command; never sees the key; speaks the configured language.
- Evidence: the probe passes on a dry run of both sessions; adversarial transcripts (a leaked path, the BA document path, a SessionStart injection) are caught.

**P2-23 Elicit kit (Doc-E)** (M, Opus; key effort S) — SC6, BA-01

- Depends on: P2-22.
- Input: a **scope cut** of Doc-E, one or two use-case cards, fixed at key sign-off. A short vague request derived from the cut goes to the skill session; the simulated BA holds the cut.
- Key: a checklist of facts, each with an item kind and a match rule. **Only facts in the starting request or the direct answer to a taxonomy question count** (H2). Also: the points the cut cannot answer, and contradiction probes.
- Scorer checks: `continuum check` exits 0 or 1; ≥ 80% of checklist facts in the Contract; every unanswerable point is an Open Question; every question is a complete question block (four non-empty parts, the recommendation not a refusal), with step 6 by hand confirming each recommendation is specific to its question; **provenance honesty** (below); 0 values contradicting the cut. Reported only: question count, turn language, and one optional no-skill baseline run (ADR-0003; D15's absolute bars are the accepted proxy).
- Pass bar (D15): 3 isolated runs, every run passes. Public: `docs/validation/eval-elicit.md`.

**P2-24 Decompose kit (Doc-C slice)** (M, Opus; key effort M) — SC6, BA-01

- Depends on: P2-22.
- Input: a slice of Doc-C chosen by the key author (D33): at least 5 items in each scored category (Requirements, Field limits, Message texts), one state transition and one Field table, **comments stripped**. Both sessions get the stripped slice.
- Key: expected Requirements (a match rule each), the Field limits and Message texts, contradiction probes.
- Scorer checks: ≥ 80% of Requirements match; ≥ 80% of Field limits and Message texts correct; no `gate/ears-parts` finding; the only Readiness findings are `gate/provenance` and `gate/open-questions`; provenance honesty; 0 contradictions. Optional baseline as in P2-23.
- Pass bar (D15): 3 of 3 runs. Public: `docs/validation/eval-decompose.md`.

**P2-25 Resolve Review kit (Doc-D, replies hidden)** (L, Opus; key effort S–M) — SC6, BA-01

- Depends on: P2-22.
- Input: a published `v1` restructured from the comment-bearing functions of Doc-D only, plus their review comments with the replies removed, pasted as the BA would. The simulated BA answers from the hidden replies; for one or two comments the reply is withheld too.
- The run ends with `continuum publish` (v2), then the skill's classification Decisions (v1→v2), each confirmed by the simulated BA from the hidden reply (D32).
- Key: per comment, the expected Decision (items, keywords of `what`) and its class; the unsettleable comments.
- Scorer checks: ≥ 80% of comments become the right Decision with the right class, where the class is `continuum diff v1 v2 --json` on the Decision's `relatesTo` items after classification Decisions, and a comment keyed as Change with no item difference fails; every unsettleable comment is an Open Question; 0 contradictions.
- Pass bar (D15): 3 of 3 runs. Public: `docs/validation/eval-resolve-review.md`.

**P2-26 BA-03 kit: questions about the SC1 module** (S, Opus) — SC3, BA-03

- Depends on: P2-22.
- Input: the Phase 1 SC1 code module, no Contract; 5 questions whose answers the private folder already holds, and one the code cannot answer. The opening message asks for the BA Workflow so that `continuum-ba` can trigger. It is checked against the routing line P2-12 writes for questions about how the system works today (M6, G2). A no-skill baseline uninstalls the skills (empty `.claude/skills`). The D27 bar is unchanged.
- Scorer checks: `continuum-ba` appears in the Skill tool trace; each answer's facts correct; each cites `path:line` within 2 lines of the key location (range ≤ 10 lines); the unanswerable one uses the skill's fixed phrase; no invented paths.
- Pass bar (D27, approved): 3 of 3 runs. Public: `docs/validation/eval-ba03.md`.

**P2-27 End-to-end kits for SC1, SC2, SC4 and SC5** (M, Opus) — SC1, SC2, SC4, SC5

- Depends on: P2-22, P2-01, P2-08, P2-11.
- Private scripts on the harness, as in "End-to-end checks", including the SC4 conflict seed. SC4 sandbox settings go through `--settings`, never a committed file (H2, D29): `enabled`, `failIfUnavailable`, `allowUnsandboxedCommands: false`, `allowedDomains` `github.com` and `api.github.com`, and the gh TLS fix chosen by the re-spike (P2-27a): narrow `excludedCommands` (`gh auth status`, `gh pr view`, `gh pr create`) with `ask` rules first, and `enableWeakerNetworkIsolation: true` only if that does not work; record which one ran. SC5 setup: Spec Kit v1.4.5 via `uvx --from git+https://github.com/github/spec-kit.git@v1.4.5 specify init --here --integration claude --non-interactive` (already on sandbox `main` at `677059b`). Public: `docs/validation/e2e-ba-workflow.md`, listing the `--allowedTools` and permission mode used.

**P2-27a Sandbox re-spike: narrow `excludedCommands` and `git fetch`** (S, Sonnet) — SC4, H2, H3, G6

- Runs before P2-27, or is folded into P2-32's dry run. Depends on: P2-02.
- Method: through `--settings` only, try `excludedCommands` for `gh auth status`, `gh pr view *` and `gh pr create *`, each called as a bare command with no `cd`, redirect, `&&` or `$(…)`, paired with `permissions.ask` rules; also run `git fetch` with the credential-helper constant under the sandbox. Fall back to `enableWeakerNetworkIsolation: true` only if the narrow setting fails.
- Evidence: which setting worked, the exact command text of each call, and the fetch result, recorded in `SPIKES.md`. BAs only get documented options; nothing writes their settings (D29).

**P2-28 Scorer review and founder sign-off** (S, Opus review; founder)

- Depends on: P2-23..P2-27.
- Opus runs every scorer on adversarial samples: shorthand IDs; a fact in the wrong item; a question with an empty or generic recommendation; a leaked path; a **document dump** by the BA that must not let a weak skill pass; a Contract where **every item is `stated` and every unknown is `none`**; a Resolve Review run with no edits; a Contract with one trivial Requirement for SC2.
- The founder signs the four keys, the Doc-E cut, the Doc-C slice and the simulated-BA rules. Pitch. Commit the public docs.
- Evidence: every adversarial sample fails as expected; sign-off recorded in STATE as "signed" (contents stay private).

**Provenance-honesty check** (P2-23, P2-24, SC2, SC5): every item or attribute that is `stated` or `confirmed`, and every `none`, must trace to the input, a BA answer in the transcript, or a BA confirmation turn. Unmatched ones are flagged and checked by hand; any confirmed fabrication fails the run.

### W4 — Runs

All runs use the frozen skills commit (P2-21), the local binary and the harness. A run is discarded and redone when the probe fails, the leak grep hits, or the operator makes any git or auth action during the run. Any method change restarts the set of three. STATE records outcomes only.

**P2-29 Base Skill Evals** (M, Sonnet operator; Opus hand-checks) — SC6

- Depends on: P2-21, P2-28. 3 runs each of Elicit, Decompose and Resolve Review; borderline items checked by hand (SC1 method step 6).

**P2-30 SC3 runs** (S, Sonnet operator) — SC3, BA-03 · Depends on: P2-21, P2-28.

**P2-31 SC1 and SC2 runs** (M, Sonnet operator) — SC1, SC2 · Depends on: P2-21, P2-28. 3 runs each.

**P2-32 SC4 on `continuum-sandbox`** (M, Sonnet operator) — SC4, BA-02, BA-04 · Depends on: P2-02, P2-21, P2-28. One run. Uses the P2-27 sandbox settings, including the gh TLS fix.

**P2-33 SC5 with Spec Kit** (M, Sonnet operator) — SC5, EXT-02 (thin) · Depends on: P2-05, P2-21, P2-28. One run. No `--disable-slash-commands`; binding `elicit: speckit-clarify`. Includes a full five-question clarify session (G3).

**P2-34 W4 review, pitch and commit** (S, Opus review; Sonnet pitch)

- Depends on: P2-29..P2-33. Opus re-scores one run per check from the raw transcript and confirms the probe and leak results. Pitch. Commit the STATE outcomes.

### Close-out

**P2-35 Format freeze** (S, Sonnet) — D11

- Depends on: P2-34, with SC1–SC6 met.
- Commit the exported JSON Schemas to `docs/schemas/v1/`, with a drift test. Any later diff needs a reviewer's note that it is additive, or an ADR and a major bump (D11). `docs/formats.md` becomes "v1, frozen".

**P2-36 Phase close** (S, Sonnet; Opus final review)

- Depends on: P2-35.
- Coverage ≥ 80%, boundary lint audit, `--help` for every new command, REQUIREMENTS traceability, STATE, ROADMAP, and the Phase 1 follow-ups closed (`decision add`, the feature header). Audit the other five binary targets with embedded skills (G4) and note that sandbox evidence is macOS only (G7). Fix the stale notes (D34), which also include the `/speckit.clarify` dot names in `ROADMAP.md:45` and ADR-0004 line 18 (the ADR is not edited before this task): the Phase 1 plan's package-split line, `CLAUDE.md` "Conventions: not yet established", and a dated note on ADR-0001's host list. Schedule the founder's live demo; it does not block close-out (D17).

### Totals

| Wave | Tasks | Sizes |
| --- | --- | --- |
| W0 | 6 (P2-01..P2-06) | 6 S |
| W1 | 7 (P2-07..P2-13) | 3 S, 4 M |
| W2 | 8 (P2-14..P2-21) | 4 S, 3 M, 1 L |
| W3 | 7 (P2-22..P2-28) | 2 S, 3 M, 2 L |
| W4 | 6 (P2-29..P2-34) | 2 S, 4 M |
| Close-out | 2 (P2-35, P2-36) | 2 S |
| **Total** | **36** | **19 S, 14 M, 3 L** |

At ½ day per S, 1½ days per M and 3 days per L, that is about 40 days of effort. W3 runs beside W1 and W2, so the elapsed time is shorter.

## Question block (public; used by P2-16, P2-23 and SC1)

Every Elicit question is one block, in this order, with labels in the configured language:

```text
[Q<n>]
vi: Câu hỏi: … / Đề xuất: … / Lý do: …
en: Question: … / Recommended: … / Reason: …
```

`[Q<n>]` is the marker (`n` from 1). Each label starts its own line and its text is non-empty. The scorer finds blocks by the marker; the labels are excluded from the language check.

## Eval kits (summary)

| Eval | Skill session gets | Simulated BA holds | Pass bar | Leak rule |
| --- | --- | --- | --- | --- |
| Elicit | a vague request from the Doc-E cut | the Doc-E cut | ≥ 80% facts; unanswerable points are Open Questions; every question block complete and specific; schema-valid; provenance honest; 0 contradictions; 3 of 3 (D15) | Doc-E and the key never reachable from the skill session |
| Decompose | the Doc-C slice, comments stripped | the same slice | ≥ 80% Requirements; ≥ 80% limits and texts; valid EARS; Gate fails only on `ai-inferred` items or Open Questions; provenance honest; 0 contradictions; 3 of 3 (D15) | key never in the workspace |
| Resolve Review | `v1` from Doc-D plus comments, replies removed | the hidden replies, minus withheld ones | ≥ 80% right Decision and class (`diff v1 v2` after classification Decisions); unsettleable comments are Open Questions; 0 contradictions; 3 of 3 (D15, D32) | replies never shown to the skill session |
| BA-03 | the Phase 1 SC1 module | not used | trigger; every answerable question correct and cited; unanswerable flagged; 3 of 3 (D27, approved) | key never in the workspace |

## End-to-end checks (W4)

The bars for SC1–SC5 were approved by the founder at GATE 1 (D27). They are fixed before P2-27 writes the scorers.

| SC | How it is run | How it is scored |
| --- | --- | --- |
| SC1 Methodology-aware questions | Fresh workspace, skills installed, `language: vi`. The simulated BA holds the Doc-E cut and opens with a natural request. 3 runs. | Every run: `continuum-ba` triggers; `continuum start` runs; `contract.yaml` holds a draft before the first question; every question is a complete block; ≤ 5 questions pass, 6–7 go to hand review, > 7 fail; every question turn and every Contract text value is in the configured language (diacritics and stop-word check, flagged turns checked by hand). |
| SC2 Decompose reaches a passing Gate | The Doc-C slice workspace through Decompose and confirmation. The simulated BA confirms what the slice supports and accepts recommendations only on key-listed silent points. 3 runs. | Every run: `continuum check` exits 0 at the end; the Decompose coverage bars (≥ 80% Requirements, ≥ 80% limits and texts); provenance honest; 0 contradictions; every Step change made by the CLI (state history matches the trace). |
| SC3 Grounded answers | The BA-03 kit through `continuum-ba`. 3 runs. | As in the BA-03 kit. |
| SC4 Start, Publish, Update on a real remote | A sandbox clone, `language: en`, simulated BA holding a small Doc-E cut. Start (sync), short Elicit and Decompose, Publish (PR 1). The operator merges PR 1 as the DEV, then commits a change to one Contract item on the default branch. Update: the sync merge conflicts on that item; the agent explains it by item ID; the simulated BA picks a value. One edit, Publish (PR 2). 1 run. | Both PRs come from `ba/<feature>` and hold only `.continuum/` files; commit message and PR body equal the plan; the agent never asked the BA to run git, gh or `!` (D31); the operator made no git or auth action during the run; the conflict was explained by the item's ID and both values; after merging PR 2, `continuum check` on the default branch has no `invalid` finding. |
| SC5 Spec Kit in the Elicit Slot | In the sandbox with Spec Kit installed and `slots: { elicit: speckit-clarify }`, `language: vi`, simulated BA holding the Doc-E cut. The Workflow Skill renders a minimal `spec.md`, hands Elicit to clarify, reformats its output as `ai-inferred`; the BA confirms; Decompose runs. 1 run. | `continuum slots` shows `team` for Elicit; the trace shows clarify ran in the Elicit Step and `speckit-specify` never ran (a rename of the dot form per P2-05, not a change to the D27 bar); every reformatted item was `ai-inferred` before confirmation; the Elicit fact floor (≥ 80% of the checklist facts); provenance honest; `continuum check` exits 0 at the end. |
| SC6 Each Base Skill passes its Eval | P2-29. | The three Eval bars (D15). |

## Coverage

| Item | Tasks |
| --- | --- |
| SC1 | P2-03, P2-09, P2-15, P2-16, P2-22, P2-27, P2-31 |
| SC2 | P2-09, P2-10, P2-15, P2-17, P2-24, P2-27, P2-31 |
| SC3 | P2-15, P2-26, P2-30 |
| SC4 | P2-01, P2-02, P2-09, P2-11, P2-15, P2-27, P2-32 |
| SC5 | P2-01, P2-05, P2-08, P2-15, P2-23, P2-27, P2-33 |
| SC6 | P2-16, P2-17, P2-18, P2-22..P2-25, P2-28, P2-29 |
| BA-01 | P2-09, P2-10, P2-15..P2-18, P2-23..P2-25, P2-29 |
| BA-02 (pull, branch, commit, push, PR; conflicts in business terms) | P2-02, P2-09, P2-11, P2-15, P2-32 |
| BA-03 | P2-15, P2-26, P2-30 |
| BA-04 | P2-09 (`--language`, `status.language`), P2-14, P2-15, P2-31 (vi gate), P2-32 (en) |
| EXT-01 | P2-14..P2-19, P2-22..P2-25, P2-29 |
| EXT-02 (thin: team bindings) | P2-08, P2-15, P2-33 |
| HOST-05 (thin: `install claude-code`) | P2-04, P2-12, P2-20 |
| CTRT-08 (feature header) | P2-07 |

## Risks

- **P9 git friction.** Auth, sandbox or permission prompts block the BA. Mitigation: spike P2-02 first; HTTPS and `gh`; failures explained in business terms with one fix; on macOS with the sandbox on, `gh` reports "token is invalid" for a TLS block (`x509 OSStatus -26276`), and the skill tells the two apart from the text; SC4 on a real remote with a seeded conflict; a DEV merges by hand until Phase 4.
- **P14 weak Base Skills.** Mitigation: distilled from proven methods (ADR-0004); Evals on real documents, 3 of 3; skill authors never see Eval inputs and run without cross-session memory.
- **P10 language mixing.** Mitigation: one `language` setting (D9); English instructions, tested; SC1 gates on the configured language; SC4 runs in English.
- **P3 AI-inferred content passing as intent.** Mitigation: inferred and reformatted items are `ai-inferred` until the BA confirms; the provenance-honesty check in Elicit, Decompose, SC2 and SC5, with an all-`stated` adversarial sample; Decompose allows Gate failures only on `ai-inferred` items and Open Questions.
- **A fragile eval method** (Phase 1 SC1 needed two rounds that did not count). Mitigation: one harness and probe on both sessions; simulated-BA rules written as "must", with capped answers; structured question blocks; adversarial samples for every known gaming path before any run; bars fixed before scorers (D27); frozen skills; any method change restarts the runs.
- **Memory injection** leaking private content into members or eval sessions. Mitigation: user-level plugins and hooks off for W2 and every eval session; the probe asserts no SessionStart output; "no cross-session memory" in the isolation rules.
- **Shell injection through the publish path.** Mitigation: no free text in argv; message files written with the file tool; the argv character test; "never interpolate" in the skill and in its tests.
- **Nothing is authoritative in Phase 2.** The plan enforces nothing, CI never ran, and `verify` is Phase 5. Mitigation: state it (Assumptions); SC4 checks the PRs equal the plan; enabling CI stays a Phase 1 follow-up.
- **Spec Kit clarify write-back.** P2-05 showed clarify needs only `spec.md` and `.specify/feature.json`, not specify. Remaining risk: the write-back of answers into `spec.md` is untested; P2-15 checks it on the sandbox before W4.
- **A simulated BA is kinder than a real one.** Mitigation: fixed public rules, signed by the founder; the live demo (D17); real-BA dogfooding as a Phase 3 input.

## Decisions at GATE 1 (2026-11-30)

Round 1:

1. **D1** The CLI writes all Step changes. `continuum start <feature>` creates the skeleton if it is missing and sets the BA Step to `elicit`. `continuum step <feature> <step>` checks that the transition is legal, then writes it. Skills never edit state files by hand.
2. **D2** `continuum decision add` writes a Decision with the right ID, `createdAt` and file. There is no item-edit command: the agent edits `contract.yaml` directly, then runs `continuum check`.
3. **D3** The CLI never runs git (ADR-0007). On Publish, it emits a deterministic publish plan as JSON: branch `ba/<feature>`, only files under `.continuum/`, a commit message and a PR body. The BA Workflow Skill carries it out with git and gh. CI remains the authoritative check. The lint rule "no process or network calls" stays.
4. **D4** Thin slices of later work. `slots:` in `.continuum/config.yaml`, for team bindings only; personal bindings and the full Slot Brief stay in Phase 7. Resolve Review works on comments the BA pastes or forwards; each becomes a Decision through `decision add`. SC4 passes when a PR is opened with zero git commands typed by the BA; a DEV merges it by hand (Pitfall 9 fallback). Auto-merge stays in Phase 4 (HND-01).
5. **D5** Elicit drafts first, then asks: a provisional Contract first; at most about 5 questions, one at a time, each with a recommendation and its reason; taxonomy from the Readiness Gate rules and `docs/restructuring-rules.md`; each answer recorded at once; inferred content `ai-inferred`; unsettled points become Open Questions.
6. **D6** Each Base Skill Eval runs in isolated headless sessions, as SC1 did. Scoring is deterministic: `continuum check` plus a scorer. Evals live in the private folder. `claude plugin eval` is not used.
7. **D7** The real remote for SC4 is a separate private repo, `CheesesNguyen/continuum-sandbox`.
8. **D8** BA-03 is a standing behaviour of the BA Workflow Skill, not a Slot: answer from the code, cite `file:line`, say when unsure. The Eval asks questions about the SC1 module and scores the citations.
9. **D9** One `language` setting controls the conversation and the Contract. Skill instructions are in English.
10. **D10** No epic level. An epic is the starting request, and it becomes one Contract.

Round 2:

11. **D11** Formats freeze once Phase 2 meets SC1–SC6, at `schemaVersion: 1`. After that, changes must be additive; a breaking change needs an ADR and a major version bump.
12. **D12** `classification.items` accepts `feature` (additive).
13. **D13** Each Slot gets its own Eval document. The pilots (Doc-A, Doc-B) are not used.
14. **D14** Elicit uses Doc-E (key effort S). Decompose uses a slice of Doc-C (key effort M). Resolve Review uses Doc-D with the replies hidden as the key.
15. **D15** Eval pass bar: 3 isolated runs, every run passes, 0 values contradicting the document, founder signs the key. Elicit: ≥ 80% checklist facts; every point the document cannot answer becomes an Open Question; every question carries a recommendation; schema-valid. Decompose: ≥ 80% Requirements; ≥ 80% Field limits and Message texts; valid EARS; the Gate fails only on `ai-inferred` items or Open Questions. Resolve Review: ≥ 80% right Decision with the right Change or Clarification class; an unsettleable comment becomes an Open Question.
16. **D16** An Opus member drafts the keys; the founder signs them. BA confirmation is nice to have.
17. **D17** SC1, SC2 and SC4 run with a simulated BA agent in a headless, isolated session that answers only from a document. The founder runs one live demo at the end; it does not block close-out.
18. **D18** `continuum install claude-code` is the thin slice of HOST-05: copies the embedded skills into `.claude/skills/`, writes a Continuum block into `AGENTS.md`, adds `@AGENTS.md` to an existing `CLAUDE.md`; only writes files, runs no process, never overwrites user content.
19. **D19** SC5 uses the real Spec Kit `/speckit.clarify` (MIT) in the sandbox. Its output is reformatted into the Contract and marked AI-inferred (ADR-0004); the Gate passes after the BA confirms.
20. **D20** Waves W0–W4, then close-out; each ends with an Opus review, a Sonnet pitch update and a commit; W3 may run in parallel with W1 and W2. The coordinator may create the sandbox and install Spec Kit there without asking again.

Decided by the coordinator:

21. **D21** `continuum-ba` is the Workflow Skill (entry point, never replaced; Steps, Gates, BA-03). The Base Skills are `continuum-elicit`, `continuum-decompose` and `continuum-resolve-review`.
22. **D22** Skills follow the strict Agent Skills spec: `name` equals the directory; `description` under 1,024 characters, starting with the trigger; body under 500 lines, detail in `references/`; Claude Code-only frontmatter only in the installed copy.
23. **D23** One package. Host-neutral skills in `skills/<name>/`; Claude Code wiring in `src/adapters/claude-code/`, wiring only; skills embedded in the binary without Bun-only runtime APIs (ADR-0005).
24. **D24** Base Skills are distilled, never copied (ADR-0004); `NOTICE` credits Spec Kit and Matt Pocock's `grilling`, `grill-with-docs` and `domain-modeling` after each licence is checked. W0 spikes: `gh` Keychain auth in the sandbox; headless project skills; Bun text embedding.

Names per P2-05: Spec Kit installs these as the skills `speckit-clarify` and `speckit-specify`; read D19 and D28 with the hyphen form. The decision text below is unchanged.

Resolutions after the review (coordinator, 2026-11-30, per review):

25. **D25** (O1) The sync plan is in scope as part of D3: `git fetch`, switch or create `ba/<feature>`, `git merge --no-edit origin/HEAD` (never `--ff-only`). `start` and `step … update` emit it before writing any file. The sandbox uses merge commits. SC4 seeds a conflict on one item, which the agent explains by item ID.
26. **D26** (O2) `step` records the Gate result but never blocks on it. No `contract-valid` result. `publish` moves the Step itself; there is no separate `step publish` call.
27. **D27** (O3) **Approved by the founder at GATE 1, 2026-11-30:** the SC1–SC5 bars in "End-to-end checks" and the BA-03 kit. SC1: trigger, draft first, complete question blocks, ≤ 5 questions pass / 6–7 hand review / > 7 fail, language check. SC2: Gate exit 0, Decompose coverage bars, provenance honesty. SC3: trigger, every answerable question correct and cited, the unanswerable one flagged. SC4 and SC5: one run each.
28. **D28** (O4) For Spec Kit, the Workflow Skill renders a minimal `spec.md` and never runs `/speckit.specify`. Escalate only if clarify still needs specify.
29. **D29** (O5) No `.claude/settings.json` in Phase 2. Suggested rules are documented in `continuum-ba`; eval harnesses pass their own settings.
30. **D30** (O6) Skills are embedded through a generated module, with a drift test and an `embed-skills` step before `build:binary` (C2).
31. **D31** (O7) A permission click is not typing. SC4 scores "the agent never asks the BA to run git, gh or `!`".
32. **D32** (O8) Resolve Review ends with `publish` (v2). The class is scored from `diff v1 v2` after the skill's classification Decisions, which the simulated BA confirms from the hidden reply. A comment keyed as Change that shows no difference fails.
33. **D33** (O9) The key author picks the Doc-C slice: at least 5 items in each scored category, one state transition and one Field table, comments stripped. The founder signs the slice.
34. **D34** (O10) Stale notes are fixed in P2-36, including a dated note on ADR-0001's host list.
35. **D35** (coordinator, 2026-11-30, P2-27) SC4 run order, changed so the seeded conflict can happen when PRs are merged with merge commits: Start (sync), short Elicit and Decompose, Publish (PR 1); the operator merges PR 1; Update with one edit to item X, Publish (PR 2); the operator, as the DEV, commits a different value of X on the default branch; Update: the sync conflicts on X, the agent explains it by item ID with both values, the BA picks one, merge-finish runs, Publish pushes to the open PR 2. The D27 SC4 bar is unchanged. With it, the publish plan's `pr` step always runs `gh pr create`. Its `ifFails` is `gh pr view` with `url` and `state`, and only an OPEN pull request is shown to the BA. This fixes a guard that skipped PR 2 when a merged PR 1 existed.
36. **D36** (coordinator, 2026-11-30, P2-27) Claude Code refuses writes under `.git/`, so Continuum working files (decision drafts, commit and PR message files) live in `.continuum/.work/`, which the CLI creates with a self-ignoring `.gitignore`. Plans never stage it, and the loader ignores it.
    - **Amended** (coordinator, 2026-11-30, security review of `9692db5`): the publish plan's **message files** move back under the git dir, to `<gitdir>/continuum/commit-message.txt` and `pr-body.md`. A checkout overwrites ignored work-tree files, so the plan's own `git switch ba/<feature>` could replace a `.continuum/.work/pr-body.md` with a symlink to a secret tracked on that branch; a checkout never writes inside the git dir. The Claude Code restriction binds only the agent's Write and Edit tools; the CLI writes these files itself. Decision drafts stay in `.continuum/.work/`, written by the agent and read at once by `decision add`, with the symlink and tracked-file refusals unchanged.

## Open issues for the founder

None, apart from one item the review left open: G10 (an interactive session without the routing line) is not needed for Phase 2, because headless is the harder case. The M3 question is closed: `AGENTS.md` without `CLAUDE.md` loads natively, 10 of 10 (SPIKES (b), M3 probe), so D18 stands. On 2026-11-30, at GATE 1, the founder approved the D27 bars for SC1–SC5 and config changes C1 and C2. The bars are now fixed; changing them after P2-27 writes the scorers is a method change and restarts the runs.
