# Phase 3 Plan: Kiro Adapter and Host Switch

**Status:** Draft for GATE 1. Nothing in it is approved yet.
**Created:** 2026-12-01 by an Opus member.
**Phase goal (ROADMAP):** "The shared core runs unchanged on a second host, and a Workflow started on one host finishes on the other."
**Mode:** mvp · **Depends on:** Phase 2. Phase 2 is still open: its counted runs stopped, and real BAs are now testing the skills. This plan assumes Phase 3 runs in parallel with that testing (D8).
**Requirements:** HOST-03 and HOST-04, plus the Kiro slices of HOST-01 (Tier 1 Adapter) and HOST-05 (one install command).
**Success criteria:** ROADMAP Phase 3, SC1–SC4.
**Read with:** GLOSSARY.md, ADR-0001, ADR-0002, ADR-0004, ADR-0005, ADR-0007, `docs/formats.md`, and the Phase 2 PLAN (P2-12 install).

## Founder decisions that bind this plan (2026-12-01)

1. **The skills are accepted as they are.** No skill Eval, no simulated-BA run, no scorer work. Real BAs test the skills, and the founder reports bugs. The one skill edit in this plan (P3-02) moves host-specific text without rewording it (D1).
2. **Nobody runs Kiro on this machine in Phase 3.**
   - Every Kiro format comes from Kiro's official docs, with a link for each choice.
   - Every format is checked by deterministic tests on the files the CLI writes.
   - SC1 and SC2 need a live run. They are covered by a manual check script that the founder or a BA runs later. **They stay "not shown" until a person runs it.**
3. **Host Switch comes from repo state only** (ADR-0002, and STACK "what not to use"). A deterministic test shows that a Workflow started under one host's install continues under the other's, and that no state lives outside `.continuum/`.

## Config changes needing founder approval

| # | File | Change | Tasks |
| --- | --- | --- | --- |
| C1 | `eslint.config.js` | Narrows the `src/adapters/**` block: (a) `adapters/<host>/` may import `adapters/shared/`; (b) only `src/adapters/kiro/spec-render.ts` may import `schemas/` (types) and `render/ears.ts`. Every other rule stays | P3-01, P3-03 |
| C2 | `package.json`, `tsconfig.json`, `vitest.config.ts`, prettier config | No change. No new dependency: runtime stays commander, yaml and zod | — |

`scripts/embed-skills.ts` changes in P3-02. It is code, not config, but it feeds the binary, so the W1 review checks it.

## Success criteria and how each is shown

| SC | Criterion (ROADMAP) | Shown by a test | Needs the manual script | Status at the end of Phase 3 |
| --- | --- | --- | --- | --- |
| SC1 | The BA Workflow runs in Kiro with the same skills, CLI and state files as in Claude Code | The "same" part. Installed skill bodies are byte-identical across hosts, apart from the listed host files. There is one CLI binary, and the state files are identical (P3-05, P3-08) | The "runs" part: Kiro finds and triggers `continuum-ba`, runs the CLI and runs the git plans (script part A) | **Not shown** until a person runs part A |
| SC2 | A BA starts in Kiro, switches to Claude Code mid-Workflow, and continues from the same Step with no re-explanation | The state part (P3-08). The CLI reads nothing outside `.continuum/`. Deleting either host's install changes no CLI output. The Step and the open items come back identical | The "no re-explanation" part: a person switches host mid-Elicit, in both directions (script part B) | **Not shown** until a person runs part B |
| SC3 | Kiro specs are generated from the Contract and stay derived (editing them never changes the Contract) | P3-06. Editing or deleting `.kiro/specs/<feature>/` changes no `.continuum/` byte and no `check`, `status`, `diff` or `publish` output. Re-export restores the file | Kiro shows the spec in its Specs panel and its agent reads it (script part C). Part C is needed because the docs do not settle the minimal file set | **Shown** for the "derived" half. Kiro's reading of the spec stays open risk K-R3 until part C runs |
| SC4 | Any change the shared core needed for Kiro is reviewed; if heavy, the abstraction is fixed before Phase 4 | P3-10: an Opus review of the actual diff against the list in "Shared core changes", plus the host-name guard test (P3-08) | — | **Shown** after P3-10 |

## Research findings from Kiro's docs

Fetched on 2026-12-01. The docs describe IDE 1.4.x and CLI V3 3.x and change often, so P3-05 re-reads each linked page on its first day and notes any change in the W2 review. Anything the docs leave open is listed as an open risk (K-R…) and checked by the manual script.

### Skills

Source: [kiro.dev/docs/skills](https://kiro.dev/docs/skills/).

**Folder.**
- The workspace folder is `.kiro/skills/<name>/`, with a required `SKILL.md` and optional `scripts/`, `references/` and `assets/`.
- The global folder is `~/.kiro/skills/`; workspace skills win over global ones.
- Kiro CLI 3.7.1+ also reads `.agents/skills/`. The IDE docs name only `.kiro/skills/`, so the Adapter writes there.

**Frontmatter.**
- `name` and `description` are required. `license`, `compatibility` and `metadata` are optional.
- `name` must "match folder name. Lowercase letters, numbers, and hyphens only (max 64 chars)". `description` is at most 1024 characters.
- The page lists no Kiro-only key.
- Our skills already meet these rules: `test/skills/spec.test.ts` checks strict Agent Skills keys (D22). **So Kiro gets `SKILL.md` byte for byte**, without Claude Code's extra `argument-hint` line.

**Activation.**
- Kiro reads each skill's name and description at startup. It loads the body when "Kiro matches your request against skill descriptions". It also offers `/<skill-name>`.
- Reference files load "only when the instructions direct it to". Our skills already link `references/` this way.
- A skill under 30,000 characters loads in full (IDE 1.4.178+). `continuum-ba/SKILL.md` is about 17,700 characters.

**Custom agents** "don't load skills by default". The Adapter does not configure custom agents (K-R4).

**Open:** whether Kiro tolerates an extra file in a skill folder. Our install writes `.continuum-manifest.json` there (K-R2).

### `AGENTS.md` and steering

Source: [kiro.dev/docs/steering](https://kiro.dev/docs/steering/).

- `AGENTS.md` at the workspace root is supported on IDE, CLI, Web and Mobile. These files "do not support inclusion modes and are always included".
- **Kiro needs no pointer line.** Claude Code needs `@AGENTS.md` in `CLAUDE.md`, and only when `CLAUDE.md` exists. The Kiro Adapter never touches `CLAUDE.md`.
- Steering files live in `.kiro/steering/*.md`, with frontmatter `inclusion: always | fileMatch | manual | auto`.
- **The Adapter writes no steering file.** The `AGENTS.md` block already carries the routing lines, and a second copy would drift. Steering stays as a fallback if part A shows the block is not enough (K-R1).
- The block text is host-neutral, so both Adapters write **the same block between the same markers**. Installing both hosts leaves one block, and the second install does not change `AGENTS.md` (tested in P3-05).

### Specs

Sources: [kiro.dev/docs/specs](https://kiro.dev/docs/specs/), [feature specs](https://kiro.dev/docs/specs/feature-specs/), [requirements-first](https://kiro.dev/docs/specs/feature-specs/requirements-first/), [best practices](https://kiro.dev/docs/specs/best-practices/), [quick spec](https://kiro.dev/docs/specs/quick-spec/).

**Layout.**
- `.kiro/specs/<name>/` holds `requirements.md` (or `bugfix.md`), `design.md` and `tasks.md`.
- Best practices shows the tree `.kiro/specs/user-authentication/`. It says "You can have as many specs as you want in a single repo" and that specs "are designed to be version-controlled".

**requirements.md.**
- It holds "User stories with clear acceptance criteria" and "System behaviors in EARS format (WHEN...THE SYSTEM SHALL...)".
- The only sample is a `##`/`###` heading followed by EARS lines.
- The docs show **no** fixed heading scheme, no "User Story:" line, no numbering rule and no metadata file.

**design.md and tasks.md.**
- `design.md` covers architecture, sequence diagrams, data models, error handling and testing strategy.
- `tasks.md` holds trackable checkbox tasks that Kiro marks done itself ("Sync Files … Kiro will automatically mark completed tasks").
- The syntax of neither file is documented.

**Hand edits.** The docs allow them: "Either modify the `requirements.md` file directly or initiate a spec session". They never say whether Kiro accepts a spec folder it did not create, or one that holds only `requirements.md` (K-R3).

**Mapping, one way only.** The Contract fills `requirements.md` and nothing else.
- `design.md` and `tasks.md` are DEV work (the Phase 5 Plan Step).
- The Contract has no content for them, and Kiro rewrites `tasks.md` as tasks finish. A generator would either write empty files or overwrite DEV progress.

How one published Contract Version maps onto `requirements.md`:

| Contract | `requirements.md` |
| --- | --- |
| (generated header) | An HTML comment `<!-- continuum: generated from <feature> <vN> <contentHash>; edits are overwritten; change the Contract with the continuum-ba skill -->`, plus the same sentence as one visible line |
| `feature.title`, `feature.summary` | `# <title>`, then the summary as the introduction paragraph |
| Requirement (`story`) | `## <REQ-ID> <title>`, then the user-story sentence in the Contract's language, the priority and the independent test |
| Requirement (`constraint`) | `## <REQ-ID> <title>`, with no story line |
| Acceptance criteria | `### Acceptance criteria`, one numbered line per AC: `<AC-ID>: <sentence>`. The sentence comes from `renderAcceptanceCriterion` with Message texts, the same wording as the Review Surface |
| Fields of a Requirement | `### Fields`: a Markdown table of type, mandatory, limits, format and default |
| Messages | `## Messages`: `<MSG-ID>`, kind and text |
| Open Questions | `## Open questions`: ID and question. A Ready version has none, but an exported draft-era version may |
| Supporting material | `## Supporting material`: ID, title and link |
| Decisions, provenance, Sign-off | Not exported; they stay in `.continuum/` |

Contract IDs stay in every heading and line, so a DEV in Kiro can quote `REQ-001.AC-02`. Phase 5 Gates and Defects depend on that.

### Hooks (Tier 2 only; nothing installed in Phase 3)

Sources: [hooks](https://kiro.dev/docs/hooks/), [hook triggers](https://kiro.dev/docs/hooks/types/), [hook actions](https://kiro.dev/docs/hooks/actions/).

**Format.**
- Each hook group is one JSON file at `.kiro/hooks/<id>.json`: `version: "v1"` and `hooks: [{ name, trigger, matcher?, action: { type: "command" | "agent", command | prompt }, timeout?, enabled? }]`.
- Triggers are PascalCase (`PreToolUse`, `PostToolUse`, `PostFileSave`, `Stop`, …).
- This format came in with IDE 1.0 and CLI V3.

**Blocking.** The docs disagree across pages, as the STACK note already said.
- The actions page: a command that exits non-zero sends its STDERR to the agent, and for Pre Tool Use "the tool invocation is blocked".
- The triggers page gives different codes per trigger: Permission Request denies on exit 2, and Subagent Stop blocks on exit 1 or on JSON output.

**Stop.**
- Agent Stop runs in the IDE, CLI and Web, and has no documented way to block or continue.
- Only Subagent Stop (CLI V3 only) can send a subagent back for another turn.
- So the STACK row "Can block finishing: CLI V3 only (unverified)" becomes "Subagent Stop only, CLI V3; Agent Stop cannot block on any surface". **The Kiro IDE cannot block at Stop.**

**What Phase 3 does.**
- It writes no hook. Hooks are Tier 2 (HOST-02, Phase 7), and nothing needed for correctness may depend on them.
- The two STATE TODOs on Kiro hook semantics move to Phase 7.

### Shell commands and permissions (needed by the git plans)

Sources: [permissions](https://kiro.dev/docs/permissions/), [autopilot](https://kiro.dev/docs/ide/chat/autopilot/).

**Approval and rules.**
- In every mode, Kiro asks before it runs a shell command unless a permission rule allows it.
- Rules live **outside the repo**, in `~/.kiro/settings/permissions.yaml` or `~/.kiro/workspace-roots/<hash>/permissions.yaml`. The docs say "A cloned repo cannot inject permission rules". So the Adapter cannot write them and does not try, which matches D29.

**Command parsing.**
- Shell patterns use `*` only. Chained commands are split, and each part is checked on its own.
- "Bash or PowerShell commands Kiro can't parse are blocked."
- The plan's push and fetch carry `credential.helper=!gh auth git-credential`, which the skill quotes in single quotes. Whether Kiro's parser accepts it is K-R5.

**Protected paths.**
- Writes to `.git/**` always ask.
- The message files in the git dir are written by the CLI, not the agent (ADR-0007, `src/io/message-files.ts`), so this does not affect the plans.
- The agent's Decision drafts go to `.continuum/.work/`, which Kiro does not protect.

**The host-specific gap.**
- Kiro documents no `!` prefix for the user to run a command in the chat.
- The skill's one allowed command, `! gh auth login`, is Claude Code syntax. The macOS `x509`/`OSStatus` triage describes Claude Code's sandbox.
- **This is the one place where the shared skills are host-specific** (see "Shared core changes").

## Architecture

### Where the code goes

```
src/adapters/
  shared/            pure: group embedded skills, path check, manifest, AGENTS.md block (moved from claude-code/)
  claude-code/       pure: .claude/skills root, argument-hint, CLAUDE.md import line
  kiro/
    install-plan.ts  pure: .kiro/skills root, no frontmatter change, no pointer file
    spec-render.ts   pure: Contract Version → requirements.md text (the one adapter file that may read schemas/ types and render/ears, C1b)
src/io/
  install-write.ts   host-neutral: owned files + AGENTS.md block + an optional pointer edit (CLAUDE.md, Claude Code only)
  spec-write.ts      writes .kiro/specs/<feature>/requirements.md; reads only that file's own header
src/cli/commands/
  install.ts         `install claude-code` | `install kiro` (one action; the host picks the plan)
  export-kiro-spec.ts
hosts/                                       new: host-specific text that ships inside a skill
  claude-code/continuum-ba/references/host.md
  kiro/continuum-ba/references/host.md
scripts/embed-skills.ts                      also embeds hosts/ as HOST_FILES
src/embedded/skills.generated.ts             SKILLS + HOST_FILES
```

### What the Claude Code and Kiro Adapters share

- **Shared (`adapters/shared/`):** grouping the embedded skills by name, the skill-path regex, building and hashing the manifest, the routing lines and the `AGENTS.md` block. Today this is all of `install-plan.ts` except three Claude Code items.
- **Claude Code only:** `SKILLS_ROOT = ".claude/skills"`, the `argument-hint` frontmatter line, and the `@AGENTS.md` line in an existing `CLAUDE.md`.
- **Kiro only:** `SKILLS_ROOT = ".kiro/skills"`, no frontmatter change, no pointer file, and the spec renderer.
- **Both, per host:** the `hosts/<host>/…` files are laid over the skill set before hashing, so each manifest covers its own `host.md`.
- **The same for every host, by construction:** the CLI binary, `.continuum/`, the plans, every Gate and the skill instructions.

### Keeping the Adapters wiring only

- **Lint (C1).**
  - `adapters/<host>/` imports only `embedded/` and `adapters/shared/`.
  - The one exception is the spec renderer, which reads data and renders text and never decides anything.
  - No adapter imports `gate/`, `workflow/`, `plan/`, `diff/`, `version/`, `io/` or `cli/`.
- **Host-name guard (new test, P3-08).**
  - No file in `src/` may contain `.claude`, `.kiro`, `CLAUDE.md` or `kiro`, comments included, except these: `adapters/`, `cli/commands/install.ts`, `cli/commands/export-kiro-spec.ts`, `cli/main.ts` (command registration), `io/install-write.ts`, `io/spec-write.ts` and `embedded/`.
  - This keeps the core host-blind.
- **The CLI never reads a host folder.**
  - The loader reads only `.continuum/`.
  - `spec-write.ts` reads only the header of the file it is about to replace.
  - P3-08 proves this by deleting each host's folder.
- **Host text is data.**
  - `hosts/<host>/…/host.md` tells the agent how things work on that host: how the BA logs in, and which permission rules to suggest. It holds no Step, Gate or plan logic.
  - A P3-02 test checks that it names no `continuum` command that changes state.

### Shared core changes (criterion 4)

Every change outside new Kiro files, with its weight:

| # | Change | Where | Weight |
| --- | --- | --- | --- |
| S1 | Split `install-plan.ts` into shared and Claude Code parts. No behaviour change: the Claude Code golden output stays byte-identical | `src/adapters/` | Light (a move) |
| S2 | `install-write.ts` stops importing `adapters/claude-code/` and takes the pointer edit as an option. The `CLAUDE.md` logic stays, used by Claude Code only | `src/io/install-write.ts` | Light |
| S3 | Host-specific text moves out of `continuum-ba` into `hosts/<host>/continuum-ba/references/host.md`. `SKILL.md` and `git-plans.md` keep one generic line each pointing to `references/host.md`. For Claude Code, the moved text is byte-identical | `skills/continuum-ba/`, `hosts/`, `scripts/embed-skills.ts`, `test/skills/` | **Medium: the abstraction fix.** The only change to shared skills |
| S4 | `install` gains a `kiro` subcommand; new `export kiro-spec` command | `src/cli/` | Light (new wiring) |
| S5 | Comments that give Claude Code as the reason for a rule are reworded host-neutrally (for example `src/io/work-dir.ts`, `docs/formats.md`). No code change | comments, docs | Trivial |
| — | **No change** to formats, schemas, `state/`, Steps, Gates, plans, `check`, `status`, `diff` or `publish` | — | — |

**Judgment: not heavy.** No protocol file, Workflow rule or Gate changes.

The one real abstraction gap is S3: the shared Workflow Skill names Claude Code's `!` syntax and `.claude/settings.local.json`. P3-02 fixes it first, before the Kiro install is built on it, so Phase 4 starts on a clean abstraction. P3-10 re-checks this judgment against the real diff.

## Host Switch: what is in scope

- **Host Switch means the same working tree on one machine.** For example, a BA's Claude Code quota runs out, and they open Kiro in the same folder. Moving between machines needs a publish or a push of the BA branch first. That is Handoff or a git question, and out of scope here.
- **All the state a switch carries is in `.continuum/`:** the Contract draft, Decisions, `state/ba.yaml` (current Step and Gate results) and versions.
  - The schemas are strict, so a host key is rejected (`docs/formats.md`, WorkflowState).
  - Elicit records every answer at once, so a switch loses at most the question being asked at that moment.
- **What a switch loses by design:** the host's chat history. "No re-explanation" holds because the Workflow Skill's Entry runs `continuum status --json` and resumes from the Step and the open items, not from memory. The manual script checks this.

## Tasks

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Each wave ends with an Opus review, a Sonnet pitch update (`docs/pitch/tinh-nang.md`) and a commit (Phase 2 D20). Tests are written first.

### W1 — Abstraction fix and spec renderer

**P3-01 Split the install code into shared and Claude Code parts** (M, Opus) — S1, S2 **[C1a]**

- **Depends on:** none.
- **Files:** `src/adapters/shared/skill-install.ts` (new), `src/adapters/claude-code/install-plan.ts`, `src/io/install-write.ts`, `src/cli/commands/install.ts`, `eslint.config.js`, `test/adapters/claude-code-install.test.ts`, `test/adapters/shared-install.test.ts` (new), `test/lint/boundaries.test.ts`.
- **Tests first:**
  - The Claude Code golden install output is byte-identical before and after. This is the refactor proof.
  - `install-write` with no pointer edit never reads or creates `CLAUDE.md`.
  - Boundary lint:
    - `adapters/claude-code/` may import `adapters/shared/`, and still not `io/`, `schemas/` and the rest;
    - `adapters/shared/` imports only `embedded/`;
    - `io/install-write.ts` imports no `adapters/<host>/`.
- **Evidence:** the full suite is green, with no golden diff.

**P3-02 Move host-specific skill text into `hosts/<host>/…/references/host.md`** (M, Opus) — S3, D1

- **Depends on:** P3-01.
- **Files:** `skills/continuum-ba/SKILL.md`, `skills/continuum-ba/references/git-plans.md`, `hosts/claude-code/continuum-ba/references/host.md` (new), `hosts/kiro/continuum-ba/references/host.md` (new), `scripts/embed-skills.ts`, `src/embedded/skills.generated.ts`, `src/adapters/shared/skill-install.ts` (overlay), `test/skills/*.test.ts`, `test/helpers/skills.ts`, `test/embedded/*`.
- **What moves, word for word, into the Claude Code `host.md`:**
  - the `! gh auth login` rule;
  - the `x509`/`OSStatus` sandbox triage;
  - "Suggested permission rules";
  - the "macOS sandbox note".
- **What stays in the shared files.** `SKILL.md` and `git-plans.md` each keep one line. It says the login, the permission setup and any safety-box failure are described in `references/host.md`, and the agent must follow it.
- **The Kiro `host.md`**, written from the docs above:
  - Login: the BA types `gh auth login` in Kiro's terminal. This is the one command the BA may run, the same exception as Claude Code's `!`. It stays unverified until script part A (K-R6).
  - Suggested permission rules in Kiro's `permissions.yaml` syntax: allow `continuum *`; ask for the plan's push prefix and for `gh pr create *`. `install` never writes them.
  - No sandbox triage. Kiro's local command sandbox is optional, and its failure text is unknown. Any failure takes the generic path: stop and hand it to a DEV.
- **Tests first:**
  - Every host in `hosts/` supplies every file a skill links to, so `references/host.md` resolves in each host's overlay. The spec test runs once per host.
  - The content rules (English only, no state edits, no plan text inside a shell command) also run on `hosts/**`.
  - No `host.md` names `continuum start`, `step`, `publish` or `decision add`.
  - The shared `skills/` text has no `.claude`, no `.kiro`, no `! ` command form and no `settings.local.json`.
  - The Claude Code install output differs from the old golden only by the moved lines and the new `host.md`. A reviewer checks this against a saved diff.
  - Drift test: `skills.generated.ts`, including `HOST_FILES`, equals a fresh `embed-skills` run.
- **Evidence:**
  - The suite is green.
  - The W1 review confirms the Claude Code text moved verbatim.
  - **It lands between BA test rounds** (D1, K-R7). The founder is told that the Claude Code skill text changed place but not wording.

**P3-03 Kiro spec renderer** (M, Opus) — HOST-04, SC3 **[C1b]**

- **Depends on:** none. Runs in parallel with P3-01.
- **Files:** `src/adapters/kiro/spec-render.ts`, `eslint.config.js`, `test/adapters/kiro-spec-render.test.ts`, goldens under `test/adapters/golden/kiro/`.
- **Behaviour:**
  - A pure function `(version: ContractVersion, language) → string`, following the mapping table above.
  - It reuses `renderAcceptanceCriterion` and adds no new EARS wording.
  - Its output is NFC, ends with a newline, and is byte-stable.
- **Tests first:**
  - Goldens for the two public fixtures, `directory-search` and `room-booking-series` (vi), each on its latest version.
  - Every Requirement, AC, Field and Message ID in the version appears exactly where the mapping says.
  - The header carries the feature, `vN` and `contentHash`.
  - No Decision, provenance or Sign-off text appears.
  - A title full of Markdown or HTML (`<!--`, `-->`, `#`, `|`) cannot break the header comment or a table.
  - Lint: `spec-render.ts` imports only `schemas/` types and `render/ears.ts`; no other `adapters/kiro/` file may import either.
- **Evidence:** tests green.

**P3-04 W1 review, pitch and commit** (S, Opus review; Sonnet pitch)

- **Depends on:** P3-01..P3-03.
- **Review:** Opus checks the changes against rows S1–S3, checks that P3-02 moved the text verbatim, and checks that no adapter holds Workflow logic.
- **Then:** CRITICAL and HIGH findings are fixed, the pitch is updated, and the wave is committed.

### W2 — Kiro install and spec export

**P3-05 `continuum install kiro`** (M, Sonnet) — HOST-01 (Kiro, Tier 1), HOST-05 (Kiro)

- **Depends on:** P3-02.
- **Files:** `src/adapters/kiro/install-plan.ts`, `src/cli/commands/install.ts`, `src/cli/main.ts`, `docs/formats.md`, `test/adapters/kiro-install.test.ts`, `test/cli/install-kiro.test.ts`, `test/cli/help.test.ts`.
- **Behaviour:**
  - Writes each skill to `.kiro/skills/<name>/`. `SKILL.md` is byte-identical to `skills/`, and the Kiro `host.md` is laid over the skill.
  - Writes `.continuum-manifest.json` per skill, with the same ownership rules as Claude Code.
  - Writes the same `AGENTS.md` block.
  - Never touches `CLAUDE.md`, `.kiro/steering/`, `.kiro/hooks/`, `.kiro/settings/` or any permission file.
  - Writes only files. Runs no process and makes no network call.
- **Day one:** re-read the linked Kiro doc pages and record any change.
- **Tests first:**
  - Golden install on an empty repo; a second run is a no-op.
  - An edited installed file is refused with `install/user-content`, and nothing is written.
  - A symlinked `.kiro/skills` is refused.
  - Every installed `SKILL.md` meets Kiro's limits:
    - its frontmatter keys are within Kiro's documented set;
    - `name` equals the folder and is at most 64 characters;
    - `description` is at most 1024 characters;
    - the body is under 30,000 characters.
  - With both hosts installed, in either order, `AGENTS.md` holds one block, and the second install leaves it byte-identical.
  - Installed skill bodies are identical across the two hosts, except Claude Code's `argument-hint` line and each `host.md`.
  - `--help` and `--json` work.
  - The local binary's install output equals Node's.
- **Evidence:** tests green, and one binary comparison recorded.

**P3-06 `continuum export kiro-spec <feature> [--contract-version vN] [--json]`** (M, Sonnet) — HOST-04, SC3, D2–D6

- **Depends on:** P3-03, and P3-01 for the safe-write helpers.
- **Files:** `src/cli/commands/export-kiro-spec.ts`, `src/io/spec-write.ts`, `src/cli/main.ts`, `docs/formats.md`, `test/cli/export-kiro-spec.test.ts`, `test/criteria/sc3-derived-spec.test.ts`.
- **Behaviour:**
  - Renders the latest Contract Version, or the one given by `--contract-version`, to `.kiro/specs/<feature>/requirements.md`.
  - Never creates, reads or changes `design.md` or `tasks.md`.
  - Refuses with exit 3 when no version exists; the message says to publish first.
  - Refuses with exit 2 when the feature's files are invalid.
  - Overwrites a hand-edited `requirements.md` and reports `edited: true`. The file counts as edited when its body differs from the hash in its own header (D4).
  - Refuses a symlink or non-file on the path (`usage/unsafe-path`).
  - Writes only under the repo root.
  - `--json` `data`: `{ feature, version, file, edited, unchanged }`.
- **Tests first (SC3):**
  - Editing, deleting or adding files under `.kiro/specs/<feature>/`, including a broken YAML-looking file and a symlink, changes no byte in `.continuum/`. It also changes no output of `check`, `status`, `diff` or `publish`.
  - Re-export restores the generated text and reports `edited: true`.
  - A second export of the same version reports `unchanged: true` and writes nothing.
  - `design.md` and `tasks.md` stay byte-identical.
  - A draft newer than the latest version is not exported.
  - Output is byte-identical across runs.
- **Evidence:** tests green. This shows the "derived" half of SC3.

**P3-07 W2 review, pitch and commit** (S, Opus review; Sonnet pitch)

- **Depends on:** P3-05, P3-06.
- **Review:** Opus checks:
  - each Kiro format choice against its doc link;
  - the rule that the CLI never reads a host folder;
  - the overwrite and symlink paths, by hand.
- **Then:** the pitch is updated and the wave is committed.

### W3 — Host Switch proof, manual script and review

**P3-08 Host Switch deterministic test and host-name guard** (M, Opus) — HOST-03; SC1 (same part), SC2 (state part), SC4

- **Depends on:** P3-05.
- **Files:** `test/criteria/host-switch.test.ts`, `test/lint/host-names.test.ts`.
- **The test** runs in a temp git repo with no remote, so sync is skipped:
  1. Install `claude-code` and `kiro`. Run `start`, write a Contract draft from a public fixture, run `decision add` and `step … decompose`. Record `status --json` and `check --json`.
  2. Delete `.claude/` and `CLAUDE.md`. Re-run `status`, `check` and `step … publish`. The outputs equal those of a control repo that never had them. Then restore, delete `.kiro/`, and expect the same.
  3. Snapshot the whole tree before and after every Workflow command. Nothing changes outside `.continuum/` and `<gitdir>/continuum/`.
  4. Start under one install and continue under the other, in both orders. `currentStep`, the Gate results, the open items and the next legal Steps equal those of a run on a single host.
  5. The installed skill instructions are identical across hosts (shared with P3-05).
- **Host-name guard:** the grep rule from "Keeping the Adapters wiring only".
- **Evidence:** tests green. This shows the state half of HOST-03.

**P3-09 Manual check script for Kiro and Host Switch** (S, Sonnet) — SC1, SC2, SC3 (Kiro side)

> **Note 2026-12-01 (Kiro doc re-read):** Autopilot is renamed "Accept file changes". Kiro needs workspace trust before it loads skills, so the manual script's setup must include trusting the workspace.

- **Depends on:** P3-05, P3-06.
- **Files:**
  - `docs/ba-test/kiem-tra-kiro.md`: in Vietnamese, in the style of `huong-dan-test.md`, for a BA or the founder. About 45 minutes; no git needed.
  - `docs/validation/kiro-manual-check.md`: in English. The result record has one row per check, plus the Kiro IDE version, the date and who ran it.
- **Setup:**
  - install Kiro IDE and log in;
  - put the `continuum` binary on the PATH;
  - run `continuum install kiro` and `continuum install claude-code`;
  - log in to `gh` once.
- **Part A (SC1):**
  - A1: the Kiro panel lists the four `continuum-*` skills (K-R2).
  - A2: "Em muốn viết một yêu cầu mới" triggers `continuum-ba` without the slash form (K-R1).
  - A3: the BA answers two Elicit questions, and each answer appears in the Contract at once.
  - A4: `continuum check` runs after a permission prompt.
  - A5: Publish runs the plan, and push and PR succeed. The tester notes whether Kiro blocked the credential-helper argument (K-R5).
  - A6: after a forced login failure, the agent gives the Kiro login instruction (K-R6).
  - A7: the agent never asks the BA to run git.
- **Part B (SC2):**
  - B1: start in Kiro, answer two Elicit questions, and close Kiro mid-question. Open Claude Code in the same folder and say "tiếp tục". The agent resumes at Elicit, does not repeat the answered questions, and re-asks at most the unanswered one.
  - B2: the same in the other direction (Claude Code to Kiro), during Decompose.
- **Part C (SC3):**
  - C1: run `continuum export kiro-spec <feature>`. The Kiro Specs panel shows the spec (K-R3).
  - C2: ask Kiro's agent "REQ-001.AC-01 nói gì?". It answers from the spec.
  - C3: edit `requirements.md`, then ask the agent to continue the Workflow. `continuum status` shows no change, and the agent does not treat the spec as the Contract (K-R8).
  - C4: export again; the edit is gone.
- **Report:** pass or fail per check, with a screenshot of any failure, sent to the founder in the same way as the BA test guide.
- **Evidence:** `check-anonymised.ts` and prettier pass. The script names only the public fixtures or "a real feature of your choice".

**P3-10 Criterion 4 review, docs and close-out** (S, Opus review; Sonnet docs and pitch)

- **Depends on:** P3-08, P3-09.
- **Review:** Opus diffs the repo against the Phase 3 start commit, outside the new Kiro files, and compares the result with S1–S5. It records any change not on the list and judges whether it is heavy. If one is, it stops and escalates before Phase 4.
- **Docs:**
  - STACK, the Kiro row: "Can block finishing" and the note on hook exit codes.
  - STATE:
    - move the two Kiro hook TODOs to Phase 7;
    - add Phase 3's status, with SC1 and SC2 "not shown — waiting on the manual script".
  - REQUIREMENTS traceability for HOST-03 and HOST-04, plus the Kiro slices of HOST-01 and HOST-05.
  - `docs/formats.md`:
    - the Install section becomes host-neutral;
    - add the Kiro install and spec export sections.
- **Then:** pitch and commit.

### Totals

| Wave | Tasks | Opus | Sonnet |
| --- | --- | --- | --- |
| W1 | P3-01..P3-04 | P3-01, P3-02, P3-03, review | pitch |
| W2 | P3-05..P3-07 | review | P3-05, P3-06, pitch |
| W3 | P3-08..P3-10 | P3-08, review | P3-09, docs, pitch |

**10 tasks:**
- 6 build tasks: 4 Opus M, including the P3-08 test, and 2 Sonnet M;
- 1 Sonnet S script;
- 3 review and close-out tasks.

No member runs Kiro or any Host Agent session, and no Eval runs.

## Coverage

| Requirement | Tasks | Shown by |
| --- | --- | --- |
| HOST-01 (Kiro, Tier 1) | P3-02, P3-05 | install tests; script part A |
| HOST-03 | P3-08, P3-09 | state half by test; "no re-explanation" by script part B |
| HOST-04 | P3-03, P3-06 | derived-spec tests; Kiro reading the spec by script part C |
| HOST-05 (Kiro) | P3-05 | `install kiro` tests |
| HOST-02 (Kiro hooks) | — | Phase 7; formats recorded above |

## Decisions for the founder

Each decision has a recommendation. Answer with the number and "ok", or your choice.

1. **D1. Host-specific text in the shared `continuum-ba` skill.** It names Claude Code's `! gh auth login`, `.claude/settings.local.json` and the Claude Code sandbox, which is wrong advice in Kiro.
   - **(a) Recommended.** Move the text word for word into a per-host `references/host.md` that each Adapter installs (P3-02). Claude Code BAs see the same words in a different file. We land it between BA test rounds.
   - (b) Put both hosts' text in the shared skill. Simpler now, but the skill grows with each of four hosts, and the agent must work out which host it is in.
   - (c) Leave it as it is, and accept wrong login advice in Kiro.
2. **D2. Which Kiro spec files the CLI writes.**
   - **(a) Recommended.** `requirements.md` only. `design.md` and `tasks.md` are DEV work, and Kiro edits `tasks.md` itself.
   - (b) Also write `design.md` and `tasks.md` stubs when they are absent. Choose this only if script part C shows Kiro ignores a folder without them.
3. **D3. Language of the spec.**
   - **(a) Recommended.** The Contract's language, with the same EARS wording as the Review Surface (`render/ears.ts`).
   - (b) English EARS keywords (`WHEN … THE SYSTEM SHALL`) around Vietnamese parts, as in Kiro's examples. This mixes languages and adds a second wording to keep up.
4. **D4. A hand-edited `requirements.md` on re-export.**
   - **(a) Recommended.** Overwrite it and report `edited: true`, the same as ADR-0002 does for page edits.
   - (b) Refuse, as `install` does, unless `--force` is given. Safer for the edit, but it lets a stale spec survive.
5. **D5. Who runs the spec export, and when.**
   - **(a) Recommended.** It is only a command, run by a DEV or BA when they want the spec. Phase 5 (DEV Workflow) decides whether the DEV Workflow Skill runs it.
   - (b) The Kiro `host.md` tells `continuum-ba` to run it after each publish. Keeps the spec fresh, but puts a Step-like rule into host text.
   - Never: `publish` writing the spec itself. That would make the core host-aware.
6. **D6. What the spec is built from.**
   - **(a) Recommended.** A published Contract Version: the latest one, or the one given by `--contract-version`. It cannot change, and it can be quoted by hash.
   - (b) The current draft. Fresher, but it changes under the reader and has no hash.
7. **D7. Config change C1** (`eslint.config.js`). Adapters may import `adapters/shared/`, and only `adapters/kiro/spec-render.ts` may read `schemas/` types and `render/ears.ts`.
   - **(a) Recommended.** Approve it.
   - (b) Put the renderer in `src/render/` instead. That puts a Kiro name into the core.
8. **D8. Start Phase 3 now, in parallel with the Phase 2 BA tests.** Skip this if you have already approved it.
   - **(a) Recommended.** Yes. Phase 3 reuses the same skills, CLI and state. A skill fix from BA testing lands in `skills/`, and both hosts pick it up.

## Risks

| # | Risk | Likelihood / impact | Mitigation, and how the manual script catches it |
| --- | --- | --- | --- |
| K-R1 | **Kiro's docs and real behaviour differ:** the skill is not found, its description does not trigger it, or the `AGENTS.md` block is not loaded | Medium / High | Every format choice cites a doc page, and tests pin what the CLI writes. Script A1 (listed), A2 (natural trigger) and A3 (Elicit) show it directly, and the result record names the Kiro version. Fallbacks: the `/continuum-ba` slash form, then an `inclusion: always` steering file (a small Adapter-only change) |
| K-R2 | Kiro rejects or shows the extra `.continuum-manifest.json` in a skill folder | Low / Medium | Script A1. Fallback: one manifest at `.kiro/.continuum-manifest.json` (Adapter-only change) |
| K-R3 | Kiro does not show a spec folder it did not create, or one with only `requirements.md` | Medium / Medium | Script C1 and C2. Fallback: D2(b), stubs when absent |
| K-R4 | A BA uses a Kiro custom agent, which loads no skills or steering by default | Low / High | The script uses the default agent, and the Kiro `host.md` and BA guide say so. A custom-agent `resources` line is Phase 7 |
| K-R5 | Kiro's command parser blocks the plan's credential-helper argument (`!` inside single quotes), so push or fetch fails | Medium / High | Script A5. The fix would change the plan, which needs a new ADR-0007 review, so it is escalated rather than patched |
| K-R6 | The Kiro login path (the BA types `gh auth login` in Kiro's terminal) is confusing or blocked | Medium / Low | Script A6. The text lives only in Kiro's `host.md`, so a fix touches no shared skill |
| K-R7 | P3-02 moves Claude Code skill text while real BAs are testing it | Medium / Medium | The words do not change (W1 review). It lands between BA test rounds, and the founder is told which round saw which layout |
| K-R8 | In Kiro, the BA edits the spec instead of the Contract, because Kiro's own spec flow invites it | Medium / Medium | A visible header line in `requirements.md`. Re-export overwrites edits and reports them. CI and the CLI never read the spec (SC3 tests). Script C3 |
| K-R9 | Kiro's docs change between this plan and P3-05 (IDE 1.4.x and CLI V3 move fast) | High / Low | P3-05 re-reads every linked page on its first day, and the result record names the Kiro version |
| K-R10 | Phase 2 BA tests find a skill bug that changes `continuum-ba` while Phase 3 builds on it | Medium / Low | After P3-02 the skills are host-neutral, so a fix lands once in `skills/`, and both installs pick it up through the drift and golden tests |
| K-R11 | SC1 and SC2 stay "not shown" for a long time because nobody runs the script | Medium / Medium | The script takes about 45 minutes. STATE and the pitch say plainly that both criteria are not shown until a person runs it, and Phase 3 does not close before then |
