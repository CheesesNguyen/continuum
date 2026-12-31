# Continuum formats reference

**Status:** v1-draft, Phase 1 close-out (2026-11-30). Formats may still break compatibility until the end of Phase 2 (GATE 1 decision 5).
**For:** Phase 2 Base Skill and Workflow Skill authors, and Host Agents that read or write `.continuum/`.
**Terms:** as defined in [GLOSSARY.md](../GLOSSARY.md). **Decisions behind the formats:** [ADR-0005](adr/0005-cli-is-typescript-and-zod-shipped-as-one-binary.md), [ADR-0006](adr/0006-contract-is-yaml-and-acs-are-stored-as-ears-parts.md), [ADR-0008](adr/0008-review-surface-and-jira-calls-run-in-the-host-agent-and-ci.md) (Review Surface and Jira). Setup: [setup/atlassian.md](setup/atlassian.md).

The source of truth is the Zod schemas in `src/schemas/`. `continuum schema export` prints the same formats as JSON Schema (Draft 2020-12). Schemas are structural only: they accept an incomplete draft. Completeness and cross-file rules are checked by `continuum check` (integrity rules and the Readiness Gate), and every finding has a stable rule code (see [Rule codes](#rule-codes)).

Every example below is synthetic and generic. It comes from `test/fixtures/synthetic/`, not from any BA document.

## Contents

- [Layout under `.continuum/`](#layout-under-continuum)
- [Common conventions](#common-conventions)
- [ID patterns](#id-patterns)
- [Formats](#formats)
- [EARS parts per pattern](#ears-parts-per-pattern)
- [Content hash `c14n-v1` and the version chain](#content-hash-c14n-v1-and-the-version-chain)
- [Change vs Clarification](#change-vs-clarification)
- [Contract Ready](#contract-ready)
- [Install: `continuum install claude-code`](#install-claude-code)
- [Install: `continuum install kiro`](#install-kiro)
- [Export: `continuum export kiro-spec`](#export-kiro-spec)
- [Git plans](#git-plans)
- [Review plans: `continuum review publish` and `review record`](#review-plans-continuum-review-publish-and-review-record)
- [Handoff: `continuum handoff plan` and `jira record`](#handoff-continuum-handoff-plan-and-jira-record)
- [Export: `continuum export docx`](#export-continuum-export-docx)
- [Known limits of the Review Surface](#known-limits-of-the-review-surface)
- [DEV Workflow](#dev-workflow)
- [Known limits of the DEV Workflow](#known-limits-of-the-dev-workflow)
- [Tester Workflow](#tester-workflow)
- [Known limits of the Tester Workflow](#known-limits-of-the-tester-workflow)
- [`continuum verify` inputs](#continuum-verify-inputs)
- [Rule codes](#rule-codes)
- [Exit codes and the `--json` envelope](#exit-codes-and-the---json-envelope)

## Layout under `.continuum/`

Everything for one feature lives in one folder (GATE 1 decision 3). The folder name is the feature ID.

```
.continuum/
  config.yaml                              Config: repo-wide settings (required)
  features/
    <feature-id>/
      contract.yaml                        Contract: the BA's working draft (required)
      versions/v<N>.yaml                   ContractVersion: published, immutable snapshots
      decisions/DEC-YYYYMMDD-xxxx.yaml     Decision: one per file
      escalations/ESC-YYYYMMDD-xxxx.yaml   Escalation: one per file
      defects/DEF-YYYYMMDD-xxxx.yaml       Defect: one per file
      signoffs/<reviewerId>--v<N>.yaml     SignoffRecord: unverified mirror of one Sign-off
      state/<role>.yaml                    WorkflowState: ba.yaml, dev.yaml or tester.yaml
      state/review.yaml                    ReviewState: the Review Surface page (written only by the CLI)
      review/comments.yaml                 CommentLedger: every review comment (written only by the CLI)
      dev/plan.yaml                        DevPlan: the DEV's phases (written only by `dev plan`)
      test-spec.yaml                       TestSpec: the Tester's cases (written only by `tester spec`, Phase 6)
      test-runs/RUN-YYYYMMDD-xxxx.yaml     TestRun: one Verify run (written only by `tester results`, Phase 6)
  .work/                                   the agent's Decision drafts; never read, never staged (D36)
    .gitignore                             `*`: git ignores the whole folder
    decision-draft.yaml                    a Decision draft before `decision add` (convention)
<git dir>/continuum/                       not under .continuum/: the publish plan's message files (D36, amended)
  commit-message.txt, pr-body.md           written by the CLI itself; no checkout ever writes here
```

- The repo root is the nearest folder above the current folder that holds `.continuum/`. The search stops at the nearest folder that holds `.git`, so an outer repository's `.continuum/` is never used.
- Only files ending in `.yaml` are read. A `.yml` or `.YAML` file in a feature folder is reported (`file/ignored`), never silently skipped. Files with other extensions are ignored.
- Symlinks are never followed: a symlinked file or folder is reported (`file/ignored`). No command writes through a symlink or outside the repo.
- Every file name must match its content: `versions/v3.yaml` holds `version: v3`, `decisions/DEC-….yaml` holds that `id`, and so on (`integrity/file-name`, `version/file-name`, `signoff/file-name`).
- **`.continuum/.work/`** holds the agent's Decision drafts (D36): a Host Agent's sandbox (Claude Code's, for example) refuses every agent write under `.git/`, so they cannot live in the git dir. It no longer holds the publish plan's message files: a checkout overwrites ignored work-tree files, so the plan's own `git switch ba/<feature>` could replace them with a link tracked on that branch. Those live under `<git dir>/continuum/` (see [Git plans](#git-plans)). `start` and `step` (when they write the BA state), `dev start` and `tester start` (when they write their state, and when it already exists) and `publish` (before it emits a plan) create the folder when it is missing, with a `.gitignore` holding exactly `*`, so the folder ignores itself and the repo's own `.gitignore` is never touched. The CLI owns that `.gitignore`: any other content is overwritten with `*`. The folder is created only inside the repo root and never through a symlink. **A repo may still commit files there** (`git add -f`) or plant links, for example a `pr-body.md` linked to a private key that `gh pr create --body-file` would publish. So before any plan or work path is handed out, these are refused with `plan/unsafe-path` (exit 3), and nothing is written:
  - a symlinked `.continuum/.work` (or `.continuum`), or a `.work` that is not a folder;
  - any of `.gitignore`, `commit-message.txt`, `pr-body.md` or `decision-draft.yaml` in it that exists but is not a plain file (a symlink, a folder, a FIFO, …); the message lists each path;
  - any path under `.continuum/.work/` that git tracks, read from the git index (a file read); the message says a DEV must remove it from git. The loader never reads the folder, so a stray or broken file there gives no finding in `check`, `status`, `diff` or any integrity rule, and no plan ever stages it.
- `start`, `step` and `publish` write `state/ba.yaml`; only `publish` writes `versions/`. `init` writes `config.yaml` and a Contract skeleton. `check`, `status` and `diff` never write. `install` writes outside `.continuum/`, see [Install](#install-claude-code).

## Common conventions

- **YAML 1.2, core schema.** No YAML 1.1 booleans (`yes`/`no` are strings), no timestamps (dates stay strings), no merge keys, no custom tags, unique keys (also after Unicode NFC normalisation), at most 100 aliases, at most 64 levels of nesting, one document per file. Integers must be safe integers and numbers must be finite.
- **Strict objects.** An unknown key is a `schema/invalid` error. This is what keeps host-specific keys out of the protocol files.
- **`schemaVersion: 1`** is required at the top of every file and inside a Contract Version's `contract`.
- **Text** (`NonEmptyText`) must contain at least one visible character. Whitespace-only or zero-width-only text is rejected. Text is never trimmed by the CLI.
- **Two spellings of "empty" mean the same thing:** an absent optional list and `[]`, and an absent `resolvedBy` and `resolvedBy: null`. `diff` never reports switching between them as a difference.
- **Provenance** is `stated` (written by a person), `ai-inferred` (inferred by AI, not yet confirmed) or `confirmed` (AI-inferred, then confirmed by the BA). If any part of an item was inferred, the whole item is `ai-inferred`.
- **Times** (`UtcDateTime`) are `YYYY-MM-DDTHH:MM:SS[.fff]Z`, always UTC, written as strings.
- **The literal `none`** in a Field attribute means the BA stated there is nothing to describe. A missing key means the attribute is not described yet.

## ID patterns

| Kind | Pattern | Example | Notes |
|---|---|---|---|
| Feature | kebab-case, at most 64 characters | `password-reset` | Equals the folder name and `feature.id` |
| Requirement | `REQ-NNN` | `REQ-001` | Sequential inside one Contract |
| Acceptance criterion | `REQ-NNN.AC-NN` | `REQ-001.AC-02` | Starts with its Requirement's ID |
| Field | `REQ-NNN.FLD-NN` | `REQ-001.FLD-01` | Starts with its Requirement's ID |
| Message | `MSG-NNN` | `MSG-012` | |
| Open Question | `OQ-NNN` | `OQ-004` | |
| Supporting material | `SUP-NNN` | `SUP-002` | |
| Test case | `TC-NNN` | `TC-003` | Inside a Test Spec |
| Decision | `DEC-YYYYMMDD-xxxx` | `DEC-20261129-7f3a` | UTC date plus 4 lowercase hex digits |
| Escalation | `ESC-YYYYMMDD-xxxx` | `ESC-20261129-a1b2` | Same scheme |
| Defect | `DEF-YYYYMMDD-xxxx` | `DEF-20261129-c3d4` | Same scheme |
| TestRun | `RUN-YYYYMMDD-xxxx` | `RUN-20261129-e5f6` | Same scheme (Phase 6) |
| Contract Version | `v<N>` | `v2` | `v1`, `v2`, … with no gaps |
| Reviewer | kebab-case, at most 64 characters | `business-owner` | Used in Sign-off record file names |
| Content hash | `sha256:` plus 64 lowercase hex digits | `sha256:5e0f…0d1f` | See [c14n-v1](#content-hash-c14n-v1-and-the-version-chain) |

- Sequential numbers are zero-padded to the kind's width (`NNN` = 3 digits, `NN` = 2 digits) and grow past it without a leading zero (`REQ-1000`). They are never zero and have at most 9 digits.
- The next sequential ID is the highest existing number plus one. Gaps left by deleted items are kept, not refilled.
- The date in a `DEC`/`ESC`/`DEF`/`RUN` ID must be a real calendar date (`integrity/item-id-date`). The random suffix carries no ordering.
- An ID must be unique inside its Contract (`integrity/duplicate-id`).

## Formats

There is one section per entry in `src/schemas/registry.ts`, in registry order. "Required" and "optional" refer to the schema only. What the Readiness Gate additionally needs is listed under each format.

### Contract

**File:** `contract.yaml`. **Purpose:** the BA's working draft of a Contract. It is edited only in the repo (ADR-0002) and published with `continuum publish`.

| Key | Required | Content |
|---|---|---|
| `schemaVersion` | yes | `1` |
| `feature` | yes | `id` (feature ID), `title` (text); optional `summary` (Markdown) |
| `requirements` | yes | List of Requirements (may be empty in a draft) |
| `messages` | yes | The Message catalogue |
| `supportingMaterial` | yes | List of Supporting material |
| `openQuestions` | yes | List of Open Questions |

**Requirement:** `id`, `kind` (`story` or `constraint`), `provenance` and `acceptanceCriteria` (a list) are required. `story` (`who`, `what`, `why`, each optional), `title`, `priority` (`P1`, `P2` or `P3`), `independentTest` and `fields` are optional. The Readiness Gate needs at least one AC, a `priority`, an `independentTest`, and, for `kind: story`, all three story parts. A constraint (for example a response-time limit) is stated through its ACs, with no story.

**Acceptance criterion:** `id`, `pattern` and `provenance` are required. `trigger`, `state`, `condition`, `feature`, `response` and `messages` (a list of Message IDs) are optional in the schema. Which parts each pattern needs is in [EARS parts per pattern](#ears-parts-per-pattern). Links to Messages are always listed explicitly in `messages`; they are never parsed out of the text.

**Field:** `id`, `name`, `type` and `provenance` are required. `type` is one of `text`, `number`, `integer`, `decimal`, `boolean`, `date`, `datetime`, `time`, `email`, `phone`, `enum`, `file`, `reference` or `list`. The Readiness Gate needs all five attributes: `type`, `mandatory` (boolean), `limits`, `format` and `default`. `limits`, `format` and `default` may be the literal `none`. `limits` is `none` or an object with any of `minLength` and `maxLength` (for text, email and phone), `min` and `max` (for number, integer, decimal, date, datetime and time), `maxItems` (list), `maxSizeMb` (file) and `allowed` (enum and list). `limits: {}` describes nothing and fails the Gate. A `limits` key that does not fit the Field's type also fails the Gate. Behaviour around a Field, such as what happens when it is left empty, belongs in an AC.

**Message:** `id`, `kind` and `provenance` are required. `kind` is `error`, `notice`, `email` or `ui-text` (interface text a test checks, such as a placeholder, tooltip or button label). `text`, `to`, `cc`, `subject` and `body` (Markdown) are optional in the schema. The Readiness Gate needs `text` for `error`, `notice` and `ui-text`, and `subject` and `body` for `email`. Every Message must be referred to by at least one AC. Parameters are written as `{name}` inside the text and kept verbatim.

**Supporting material:** `id`, `kind` (`link`, `image`, `document` or `note`) and `title` are required. `ref` (a URL or repo-relative path), `version` and `note` are optional. It carries no provenance and is never checked by a Gate.

**Open Question:** `id`, `kind` (`question`, `missing-document` or `reviewer-conflict`) and `question` are required. `relatesTo` (Contract item IDs), `raisedBy` and `resolvedBy` (a Decision ID, or `null`) are optional. It blocks the Readiness Gate until `resolvedBy` names an existing Decision that lists it in `resolves` and is not `ai-inferred`. A `reviewer-conflict` question also needs that Decision to name `decidedBy`. An outside document a Requirement depends on that does not exist yet is a `missing-document` Open Question.

```yaml
schemaVersion: 1
feature:
  id: password-reset
  title: Password reset
requirements:
  - id: REQ-001
    kind: story
    story: { who: a registered user, what: reset my password by email, why: regain access }
    priority: P1
    independentTest: Request a reset for a known account and log in with the new password
    provenance: confirmed
    fields:
      - id: REQ-001.FLD-01
        name: Email
        type: email
        mandatory: true
        limits: { maxLength: 255 }
        format: none
        default: none
        provenance: stated
    acceptanceCriteria:
      - id: REQ-001.AC-01
        pattern: unwanted
        condition: the email address matches no account
        response: show MSG-001 and send no email
        messages: [MSG-001]
        provenance: stated
messages:
  - id: MSG-001
    kind: error
    text: We could not find an account with that email address.
    provenance: stated
supportingMaterial:
  - { id: SUP-001, kind: link, title: Reset screen mockups, ref: "https://example.com/mockups" }
openQuestions:
  - id: OQ-001
    kind: question
    question: Should a used reset link stay valid until it expires?
    relatesTo: [REQ-001]
    resolvedBy: null
```

### Decision

**File:** `decisions/DEC-YYYYMMDD-xxxx.yaml`. **Purpose:** a recorded resolution of a question or review comment. It states what was decided, who raised it, who decided, why, and what was rejected. Decisions are part of the Contract. Once a version lists a Decision, that Decision is never deleted or edited (`version/decision-missing`, `version/decision-changed`): a new resolution is a new Decision.

| Key | Required | Content |
|---|---|---|
| `schemaVersion`, `id`, `feature` | yes | `feature` equals the folder (`integrity/wrong-feature`) |
| `what`, `raisedBy`, `decidedBy`, `why` | yes | Text |
| `createdAt` | yes | UTC time on the same UTC day as the ID's date (`decision/created-at-date`) |
| `provenance` | yes | An `ai-inferred` Decision resolves nothing and classifies nothing |
| `rejected` | no | List of `{ option, why }` |
| `resolves` | no | Open Question IDs |
| `relatesTo` | no | Contract item IDs |
| `classification` | no | `{ from, to, items, outcome }`; see [Change vs Clarification](#change-vs-clarification) |
| `answers` | no | Escalation IDs this Decision answers (Phase 5); see [DEV Workflow](#dev-workflow) |

`resolves` and `relatesTo` may name an item in `contract.yaml` or in any published version, because Decisions are permanent history. `answers` is not checked by `check`: the Escalation it names lives on the DEV's branch `dev/<feature>`, so it is usually absent from the tree that holds the Decision. `dev resume` and `verify` check the link where both meet. A decision whose reason was never recorded is not a Decision: it stays an Open Question. Decisions made up for test fixtures start their `why` with `[fixture-only]`.

```yaml
schemaVersion: 1
id: DEC-20261129-7f3a
feature: password-reset
what: A used reset link stops working at once, not when it expires.
raisedBy: Tester
decidedBy: BA
why: Single-use links are what the AC already meant; no pass/fail outcome changes.
rejected:
  - option: Keep a used link valid until it expires
    why: A leaked link could then be replayed.
resolves: [OQ-001]
relatesTo: [REQ-002, REQ-002.AC-01]
createdAt: 2026-11-29T10:15:00Z
provenance: confirmed
classification:
  from: v1
  to: v2
  items: [REQ-002.AC-01]
  outcome: clarification
```

**Creating a Decision.** `continuum decision add <feature> --input <file|-> [--json]` writes one Decision file. The input is a YAML or JSON `DecisionDraft`: the Decision without `schemaVersion`, `id`, `feature` and `createdAt`. `-` reads standard input. The command adds those four keys: the ID and `createdAt` come from one clock reading, so `decision/created-at-date` holds, and the file is created exclusively as `decisions/DEC-YYYYMMDD-xxxx.yaml`. On an ID clash it draws a new suffix, up to 8 times, then refuses with `decision/id-conflict` (exit 3). `--input` accepts any path; the conventional place for a skill to write its draft is `.continuum/.work/decision-draft.yaml` (D36), which git ignores and the loader never reads. When `--input` names a file inside `.continuum/.work/`, `decision add` first applies the work folder's checks (see [Layout](#layout-under-continuum)) and refuses a draft that is a symlink or not a plain file, with `plan/unsafe-path` (exit 3), without reading it. A path outside the work folder is the user's own file and is read as given.

```yaml
what: A used reset link stops working at once.
raisedBy: Tester
decidedBy: BA
why: Single-use links are what the AC already meant.
resolves: [OQ-001]
provenance: confirmed
```

It refuses with exit 2, writing nothing, when the draft is invalid (`schema/invalid`, located in the input), when `resolves` or `relatesTo` names an item that is in neither the Contract nor any version (`integrity/dangling-reference`), when `classification` names a version that does not exist (`classification/unknown-version`), or when a file of the feature is already invalid. It never edits `contract.yaml`: the agent sets `resolvedBy` itself and then runs `check`. The `provenance` in a draft is the agent's claim; the Evals check it is honest.

### Escalation

**File:** `escalations/ESC-YYYYMMDD-xxxx.yaml`. **Purpose:** a Gate outcome that stopped a Workflow and routed a question to the Role that owns it.

Required: `schemaVersion`, `id`, `feature`, `raisedBy`, `ownerRole` (`BA`, `DEV` or `Tester`), `question`, `origin` (`step`, plus an optional `gate`), `contractVersion` (`v<N>`), `status` (`open`, `answered` or `closed`) and `createdAt`. Optional: `relatesTo` (Contract item IDs), `answer` and `resolvedBy` (the Decision the answer became). `status` counts the Escalations with `status: open`, except a Tester-raised one (`raisedBy: Tester`) that a Decision of the tree names in `answers`: it is settled, as `verify` reads it, until the Tester closes it. A DEV-raised one counts until `dev resume` marks it `answered`.

```yaml
schemaVersion: 1
id: ESC-20261129-a1b2
feature: password-reset
raisedBy: DEV
ownerRole: BA
question: Should a used reset link stay valid until it expires?
origin:
  step: implement
  gate: implementation-check
relatesTo: [REQ-002.AC-01]
contractVersion: v1
status: answered
answer: No. A used link stops working at once.
resolvedBy: DEC-20261129-7f3a
createdAt: 2026-11-29T09:40:00Z
```

### Defect

**File:** `defects/DEF-YYYYMMDD-xxxx.yaml`. **Purpose:** a failed test case found when verifying finished work, always linked to the acceptance criterion it checks.

All keys are required: `schemaVersion`, `id`, `feature`, `contractVersion`, `acId` (must exist in `contract.yaml`), `testCaseId`, `classification` (`code-fault` routes to DEV, `requirement-gap` to BA, `wrong-test` to Tester), `summary`, `observed`, `expected`, `status` (`open`, `fixed`, `rejected` or `closed`) and `createdAt`.

```yaml
schemaVersion: 1
id: DEF-20261129-c3d4
feature: password-reset
contractVersion: v2
acId: REQ-002.AC-01
testCaseId: TC-003
classification: code-fault
summary: An expired reset link is still accepted.
observed: A link created 31 minutes earlier opened the new-password screen.
expected: The link is rejected because it is older than 30 minutes.
status: open
createdAt: 2026-11-29T14:05:00Z
```

### TestSpec

**File:** `test-spec.yaml`. **Purpose:** the Tester's test cases derived from one Contract Version, written without reference to the implementation. The schema is unchanged since Phase 1. From Phase 6 it is **written only by `continuum tester spec`**, after the Test Spec readiness check (`test-spec/*`, see [Tester Workflow](#tester-workflow)); a hand-edited spec still loads as data, and `verify` re-checks it on a `tester/` pull request.

Required: `schemaVersion`, `feature`, `contractVersion` and `cases`. Each case requires `id` (`TC-NNN`), `acs` (at least one AC ID, each existing in `contract.yaml`), `kind` (`happy`, `boundary` or `error`), `title`, `steps` (at least one), `expected` (at least one) and `provenance`. `preconditions` and `automated` (boolean) are optional.

```yaml
schemaVersion: 1
feature: password-reset
contractVersion: v2
cases:
  - id: TC-003
    acs: [REQ-002.AC-01]
    kind: boundary
    title: A link older than 30 minutes is rejected
    preconditions:
      - A reset link was created 31 minutes ago
    steps:
      - Open the reset link
    expected:
      - The link is rejected
    automated: false
    provenance: stated
```

### SignoffRecord

**File:** `signoffs/<reviewerId>--v<N>.yaml`. **Purpose:** a repo mirror of one Required Reviewer's Sign-off of one Contract Version. A Sign-off counts only when it is confirmed on the Review Surface (Phase 4). This file can never make a Contract Version Contract Ready, so `verification` is always the literal `unverified`.

All keys are required: `schemaVersion`, `feature`, `reviewerId`, `reviewer` (display name), `contractVersion`, `contentHash` (must equal that version's hash: `signoff/hash-mismatch`), `recordedAt` and `verification: unverified`.

```yaml
schemaVersion: 1
feature: password-reset
reviewerId: business-owner
reviewer: Business owner
contractVersion: v2
contentHash: sha256:5e0f3a1c9b7d2e4f6a8c0b1d3e5f7a9c2b4d6e8f0a1c3e5b7d9f2a4c6e8b0d1f
recordedAt: 2026-11-29T16:00:00Z
verification: unverified
```

### WorkflowState

**File:** `state/<role>.yaml`, where the file name is the Role in lower case (`ba.yaml`, `dev.yaml`, `tester.yaml`). **Purpose:** where one Role's Workflow stands on a feature. It holds references only (Step and Gate names, a Contract Version) and no host-specific keys, so a Host Switch loses nothing (CTRT-09).

Required: `schemaVersion`, `role`, `feature`, `workflow`, `currentStep` and `gateResults`. `contractVersion` is optional, and so is `currentPhase` (DEV only: the plan phase the Workflow is on, `P<n>`). Each Gate result requires `gate`, `step`, `outcome` (`passed` or `failed`), `at` and `findings` (a count), and may name a `contractVersion`. A DEV Phase Gate result may also carry `phase` (`P<n>`) and `changedFiles`: at most 500 repo-relative paths (no leading `/`, no `..` segment, no backslash, no control character), the list the Workflow Skill passed to `gate record`. Results are kept in the order the Gates ran. State is written only through the CLI: the BA's by `start`, `step` and `publish` (below), the DEV's by `dev start`, `dev plan`, `gate record` and `dev resume` (see [DEV Workflow](#dev-workflow)). Skills never edit a state file by hand.

```yaml
schemaVersion: 1
role: DEV
feature: password-reset
workflow: dev
currentStep: implement
contractVersion: v2
currentPhase: P2
gateResults:
  - gate: plan-coverage
    step: plan
    contractVersion: v2
    outcome: passed
    at: 2026-11-29T11:00:00Z
    findings: 0
  - gate: phase-review
    step: implement
    contractVersion: v2
    outcome: passed
    at: 2026-11-29T13:30:00Z
    findings: 1
    phase: P1
    changedFiles: [src/reset/request.ts, src/reset/request.test.ts]
```

**BA Steps** (`state/ba.yaml`, F1). The BA Workflow's Steps are `elicit`, `decompose`, `publish`, `resolve-review` and `update`. A BA state whose `currentStep` is anything else is `state/unknown-step` (invalid). This is a `check` rule, not part of the JSON Schema: `currentStep` stays free text there. The DEV Steps and the Tester Steps get the same rule; see [DEV Workflow](#dev-workflow) and [Tester Workflow](#tester-workflow). The legal moves:

| From | To |
|---|---|
| (no state) | `elicit`, only through `continuum start` |
| `elicit` | `decompose` |
| `decompose` | `elicit`, `publish` |
| `publish` | `resolve-review`, `update` |
| `resolve-review` | `update`, `publish` |
| `update` | `elicit`, `decompose`, `publish` |

- `continuum start <feature> [--language vi|en] [--synced] [--json]` creates the BA state at `elicit`. Without a BA state and without `--synced` it writes nothing and returns the sync plan (see [Git plans](#git-plans)); repeated with `--synced`, it creates `config.yaml` and the Contract skeleton when they are missing (never overwriting) and `state/ba.yaml`. With a BA state present it reports the Step and changes nothing.
- `continuum step <feature> <step> [--synced] [--json]` moves along the table and writes the state atomically. Moving to the current Step is a no-op that exits 0. Any other move is `step/illegal-transition` (exit 3), whose message lists the legal targets. Without a BA state it is `step/no-state` (exit 3). An unknown Step name is `usage/invalid-arguments`. Entering `update` without `--synced` writes nothing and returns the sync plan.
- Leaving `decompose` appends a `{ gate: readiness, step: decompose, … }` result. It is recorded, never required. Leaving `elicit` records nothing.
- `publish` moves the Step itself. From `decompose`, `resolve-review` or `update` it sets `currentStep: publish`; from `publish` it stays; from `elicit` it refuses with `step/illegal-transition` and publishes nothing. Each version it writes appends a `{ gate: readiness, step: publish, contractVersion, … }` result. With no state file it creates one at `publish`.
- **An unchanged publish still moves the Step.** When the draft equals the latest version, `publish` writes no version and appends no Gate result (that version's result is already recorded), but from `decompose`, `resolve-review` or `update` it still sets `currentStep: publish` and exits 0. There is never a separate `step publish` call (D26).

### ContractVersion

**File:** `versions/v<N>.yaml`, written only by `continuum publish`. **Purpose:** an immutable published snapshot of a Contract. Review, Sign-off and Handoff always refer to one.

| Key | Content | In `contentHash` |
|---|---|---|
| `schemaVersion`, `version` | `1`; `v<N>` equal to the file name | no |
| `contentHash` | `sha256:…` over `{ contract, decisions }` | is the hash |
| `algorithm` | `c14n-v1` | no |
| `previous` | `null` for v1, else `{ version: v<N-1>, contentHash }` | no |
| `publishedAt` | UTC time, to the second; informational | no |
| `readiness` | `{ passed, findings }` at publish time; informational, never trusted | no |
| `decisions` | Every Decision of the feature at publish time, as `{ id, contentHash }`, sorted by `id` | yes |
| `contract` | The full Contract as published | yes |

`status` recomputes the Readiness Gate from the snapshot's `contract` and listed Decisions. It never takes `readiness` as the answer, because an agent can write that file. Change or Clarification is never stored in a version: `diff` computes it from two versions and the classification Decisions, because a Required Reviewer can escalate after publish.

```yaml
schemaVersion: 1
version: v2
contentHash: sha256:5e0f3a1c9b7d2e4f6a8c0b1d3e5f7a9c2b4d6e8f0a1c3e5b7d9f2a4c6e8b0d1f
algorithm: c14n-v1
previous:
  version: v1
  contentHash: sha256:0a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e2f4a6b8c0d2e4f6a8b0c2d4e6f8a0b
publishedAt: 2026-11-29T15:00:00Z
readiness:
  passed: true
  findings: 0
decisions:
  - id: DEC-20261129-7f3a
    contentHash: sha256:3c5e7a9b1d2f4a6c8e0b2d4f6a8c0e2b4d6f8a0c2e4b6d8f0a2c4e6b8d0f2a4c
contract:
  schemaVersion: 1
  feature:
    id: password-reset
    title: Password reset
  requirements: [] # the full Contract as published; shortened here
  messages: []
  supportingMaterial: []
  openQuestions: []
```

The hashes in this example are synthetic. A real file carries the hashes `publish` computed; any other value makes `check` report `version/hash-mismatch`.

### ReviewState

**File:** `state/review.yaml`. It is in the `state/` folder but is not a Workflow state: the loader reads it on its own, never as `state/<role>.yaml`. **Purpose:** where the feature's Contract is published on the Review Surface (Confluence Data Center), and which page version holds which Contract Version. It is written only by the CLI (`review record`) and is bookkeeping: it never counts as Sign-off evidence.

Required: `schemaVersion`, `feature`, `pageId` (the Confluence content ID, digits, as a string), `publishedBy` (the publisher's Confluence username; their own comments never count as a Sign-off) and `publications`, at least one, in the order they were recorded. Each publication requires `contractVersion`, `contentHash`, `pageVersion` (a positive integer) and `recordedAt`. `jiraIssue` (a key such as `PAY-101`) is optional. `check` reports a publication that names a version with no `versions/` file (`review/unknown-version`) or a hash that is not that version's (`review/hash-mismatch`).

```yaml
schemaVersion: 1
feature: password-reset
pageId: "700001"
publishedBy: ba.example
publications:
  - contractVersion: v1
    contentHash: sha256:1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b
    pageVersion: 1
    recordedAt: 2026-11-29T15:05:00Z
jiraIssue: PAY-101
```

### CommentLedger

**File:** `review/comments.yaml`. **Purpose:** the comment ledger (REV-02): one entry per Confluence comment or direct-edit suggestion on the feature's page, and how it was resolved. It is written only by the CLI (`review pull`, `review edits`, `review map`). The text comes from the org's own Confluence and stays in the org's own repo; it is never sent anywhere else.

Required: `schemaVersion`, `feature` and `comments`, in `ref` order. Each comment requires every key below except `parent`; an empty value is written as `null`, never left out.

- `ref`: `C1`, `C2`, … Stable across Contract Versions and never reused (`review/duplicate-ref`).
- `confluenceId`: the Confluence comment ID, or `null` for a direct-edit suggestion. One Confluence comment has one entry (`review/duplicate-comment`).
- `kind`: `footer`, `inline`, `direct-edit` or `signoff`.
- `author`: as the Review Surface shows it. It is never used to confirm a Sign-off.
- `onVersion`: the Contract Version the comment was made on. An unresolved comment carries forward to later versions and keeps this origin.
- `anchor`: the Contract item the comment is about, or `null` when it cannot be placed.
- `parent`: optional; the `ref` this comment replies to.
- `text`.
- `resolution`: the Decision or Open Question it was turned into, or `null` while it is open.

`check` reports an `onVersion` with no `versions/` file (`review/unknown-version`), and a `parent` or `resolution` that names nothing (`review/dangling-reference`). A resolution may name an Open Question of `contract.yaml` or of any published version.

```yaml
schemaVersion: 1
feature: password-reset
comments:
  - ref: C1
    confluenceId: "800010"
    kind: footer
    author: Reviewer One
    onVersion: v1
    anchor: REQ-002
    text: Is the reset link valid for 30 or 60 minutes?
    resolution: DEC-20261129-7f3a
  - ref: C2
    confluenceId: null
    kind: direct-edit
    author: Space admin
    onVersion: v2
    anchor: REQ-002.AC-01
    text: reject a reset link older than 45 minutes
    resolution: null
```

### DevPlan

**File:** `dev/plan.yaml`. **Written only by** `continuum dev plan` (Phase 5). **Purpose:** the DEV's plan for one Contract Version, split into phases, each listing the ACs it completes. The DEV Workflow implements the phases in order, with a Phase Gate after each.

| Key | Required | Content |
|---|---|---|
| `schemaVersion`, `feature` | yes | `feature` equals the folder (`integrity/wrong-feature`) |
| `contractVersion` | yes | The Contract Version the plan covers (`v<N>`) |
| `phases` | yes | At most 30 phases, in the order they are implemented |
| `phases[].id` | yes | `P1`, `P2`, … (`P` and 1 to 3 digits, no leading zero) |
| `phases[].title` | yes | Text |
| `phases[].acs` | yes | AC IDs (`REQ-NNN.AC-NN`) the phase completes |
| `phases[].notes` | no | Text |

The schema is structural. **Plan coverage** is a CLI rule, checked by `dev plan` and again by `verify` (`verify/plan-uncovered`): every AC of the Contract Version is in some phase (`dev/ac-uncovered`), no phase names an AC the version does not have (`dev/ac-unknown`), no phase is empty (`dev/phase-empty`), and no phase ID or AC is listed twice (`dev/phase-duplicate`).

```yaml
schemaVersion: 1
feature: password-reset
contractVersion: v2
phases:
  - id: P1
    title: Request a reset link
    acs: [REQ-001.AC-01, REQ-001.AC-02]
  - id: P2
    title: Use the reset link once
    acs: [REQ-002.AC-01]
    notes: Builds on the token store from P1.
```

### TestRun

**File:** `test-runs/RUN-YYYYMMDD-xxxx.yaml`. **Written only by** `continuum tester results` (Phase 6). **Purpose:** one Verify run of the feature's Test Spec against the DEV's branch: one result per case. The outcomes are what the Tester's agent and the person reported; the CLI parses no test-runner output (ADR-0010, draft).

| Key | Required | Content |
|---|---|---|
| `schemaVersion`, `id`, `feature` | yes | `id` is `RUN-YYYYMMDD-xxxx` and names the file (`integrity/file-name`); `feature` equals the folder |
| `contractVersion` | yes | The DEV's Contract Version the run verified |
| `testSpecVersion` | yes | The Test Spec's `contractVersion` when the run was recorded |
| `target` | yes | `{ branch, commit }`: `branch` is `dev/<feature>`; `commit` is the full 40-hex commit the cases ran against |
| `ranAt` | yes | UTC time |
| `results` | yes | At most 500, in the Test Spec's order |
| `results[].case` | yes | A `TC-NNN` of the Test Spec |
| `results[].outcome` | yes | `passed`, `failed`, `blocked` or `not-run` |
| `results[].how` | yes | `automated` or `manual` |
| `results[].defect` | no | The Defect a `failed` result became (`DEF-…`) |
| `results[].escalation` | no | The open Tester-raised Escalation a `blocked` result waits on (`ESC-…`) |
| `results[].note` | no | Text, at most 4,000 characters |

`check` reports a `defect` or `escalation` that is not in the feature, and a `case` that is not in the Test Spec, as `integrity/dangling-reference`. A run whose `testSpecVersion` is not the recorded Test Spec's `contractVersion` is history: its cases are not checked against the current spec. TestRuns are never edited or deleted; a re-run is a new file.

```yaml
schemaVersion: 1
id: RUN-20261129-e5f6
feature: password-reset
contractVersion: v2
testSpecVersion: v2
target:
  branch: dev/password-reset
  commit: 3f2a9c1b7d4e6f8a0b2c4d6e8f0a1b3c5d7e9f02
ranAt: 2026-11-29T14:00:00Z
results:
  - case: TC-001
    outcome: passed
    how: automated
  - case: TC-002
    outcome: blocked
    how: automated
    escalation: ESC-20261129-a1b2
    note: The not-found message has no accessible name to find it by.
  - case: TC-003
    outcome: failed
    how: manual
    defect: DEF-20261129-c3d4
```

### Config

**File:** `.continuum/config.yaml` (required). **Purpose:** repo-wide settings. Required: `schemaVersion` and `language` (`vi` or `en`), the language Contracts are written and rendered in. `init` writes `vi` unless `--language` says otherwise.

```yaml
schemaVersion: 1
language: en
```

**`slots`** (optional) binds a Slot of the BA or DEV Workflow to a skill or command name, for the whole team. The keys are `elicit`, `decompose` and `resolve-review` (BA), `plan` and `implement` (DEV, Phase 5), and `test-design` and `automate` (Tester, Phase 6); any other key is `schema/invalid`. Each value is at most 64 characters, lowercase letters and digits joined by single `.` or `-` (`^[a-z0-9]+([.-][a-z0-9]+)*$`). Spec Kit installs its clarify step as the skill `speckit-clarify`, with a hyphen.

```yaml
schemaVersion: 1
language: vi
slots:
  elicit: speckit-clarify
```

`continuum slots` prints the skill that serves each Slot: the binding when there is one, else the Base Skill. The Workflow Skill reads only that output, never `config.yaml`. When the Host Agent lacks a bound skill, the Workflow Skill tells the BA and falls back to the Base Skill. Personal bindings and the full Slot Brief arrive in Phase 7.

**Review Surface keys** (all optional, added in Phase 4; a config without them loads unchanged):

- `review: { edition: dc, spaceKey, parentPageId? }` is where the Review Surface lives. Only `edition: dc` (Confluence Data Center) is accepted; `cloud` is `schema/invalid` until after the pilot.
- `requiredReviewers` is a list of at most 20 of `{ id, name, role?, confluenceUser }`. `id` is a kebab-case slug and must be unique; `role` is `BA`, `DEV` or `Tester`; `confluenceUser` is the Confluence username a Sign-off is checked against. When `review` is set, at least one reviewer must have `role: Tester`, or `check` reports `config/tester-reviewer-missing`.
- `tieBreaker` is the `id` of one Required Reviewer, whose Decision settles a `reviewer-conflict`.
- `jira: { readyTransition }` names the Jira transition for a Ready Contract, for example `Ready for Dev`.

`status` and `ready` read the Required Reviewers from here; `status` lists one missing-Sign-off reason per reviewer.

```yaml
schemaVersion: 1
language: vi
review: { edition: dc, spaceKey: CONT, parentPageId: "12345" }
requiredReviewers:
  - { id: business-owner, name: Lan Tran, confluenceUser: lan.tran }
  - { id: qa-lead, name: Minh Le, role: Tester, confluenceUser: minh.le }
tieBreaker: business-owner
jira: { readyTransition: Ready for Dev }
```

**DEV keys** (all optional, added in Phase 5; a config without them loads unchanged). `dev` holds:

- `testerTests: { dir?, testers }`: the protected Tester tests folder (repo-relative, default `tests/continuum/`) and the GitHub logins of the Testers (at most 50). A pull request that changes the folder fails `verify/tester-test-edited` unless its author is listed. `verify` reads this only from the trusted config.
- `planApproval`: `true` adds the human Plan-approval Gate after `plan`. Off when absent.
- `extraChecks`: at most 10 skill names (the Slot binding pattern), each run by the Workflow Skill at every Phase Gate and recorded as a Gate result under that name.
- `exemptPaths`: at most 50 repo-relative path prefixes (such as `docs/`) a pull request may change from a branch other than `dev/<feature>`.

The Testers of the Tester Workflow (Phase 6) are the same `dev.testerTests.testers`: there is no `tester` key.

Paths in `dev` are repo-relative: no leading `/`, no `..` segment, no backslash, no control character. A GitHub login is 1 to 39 letters, digits and single inner hyphens.

**Config can add Gates, never remove Continuum's own.** The Plan coverage Gate and the Phase Gate are built into the CLI, and the config is strict, so no key turns one off (an unknown key such as `skipPhaseGate` is `schema/invalid`). In a pull request that changes code, the config may only tighten `dev`: turning `planApproval` off, removing an `extraChecks` entry or a Tester, or changing `testerTests.dir` or `exemptPaths` fails `verify/gate-loosened`. Such a change goes in its own pull request.

```yaml
schemaVersion: 1
language: en
slots:
  plan: planner
dev:
  testerTests:
    dir: tests/continuum/
    testers: [minh-le]
  planApproval: false
  extraChecks: [security-review]
  exemptPaths: [docs/]
```

### GitPlan

**Output only:** never stored in the repo. **Purpose:** the git and `gh` commands the BA Workflow Skill runs for `publish` (a publish plan, `kind: publish`) and for `start` and `step … update` (a sync plan, `kind: sync`; during a merge, `kind: merge-finish` or `kind: merge-abort`). The CLI never runs git (ADR-0007). See [Git plans](#git-plans) for the steps and the rules.

Each step is `{ id, argv, skipIf?, ifFails? }`. `skipIf` is an argv run first; when it exits 0 the step is skipped. `ifFails` is an argv run once when `argv` fails; if it fails too, the plan stops. A publish plan also has `version`, `files` and `messageFiles` (`commit` and `pullRequest`, each `{ path, text, written: true }`: the CLI has already written the file; `text` is its content, for display).

```yaml
schemaVersion: 1
kind: sync
feature: password-reset
branch: ba/password-reset
steps:
  - id: fetch
    argv: [git, -c, credential.helper=, -c, "credential.helper=!gh auth git-credential", fetch, origin]
  - id: branch
    argv: [git, switch, ba/password-reset]
    ifFails: [git, switch, -c, ba/password-reset, origin/HEAD]
  - id: merge
    argv: [git, merge, --no-edit, origin/HEAD]
```

### GateFindings

**Input only:** never stored. **Purpose:** what `continuum gate record <feature>` reads at a Phase Gate (Phase 5): the result of the Tester tests and the structured findings of the fresh-context reviewer. The CLI checks it and decides; the reviewer's verdict is input (ADR-0009, draft).

| Key | Required | Content |
|---|---|---|
| `testsPassed` | yes | `true`, `false`, or `not-run` (allowed only while the Tester tests folder is empty: `gate/tests-not-run`) |
| `findings` | yes | At most 50 findings; `[]` when the reviewer found nothing |
| `findings[].kind` | yes | `drift`, `question`, `test-dispute` or `technical` |
| `findings[].severity` | yes | `serious` or `minor` |
| `findings[].relatesTo` | yes | At least one Requirement, AC, Field, Message or Decision ID |
| `findings[].summary` | yes | Text, at most 4,000 characters |
| `findings[].evidence` | no | At most 20 `file:line` entries, such as `src/reset/token.ts:42` |

`gate record` refuses the whole input when any `relatesTo` ID is not in the DEV's Contract Version or its Decisions (`gate/unknown-id`), so an invented ID never becomes an Escalation. No `serious` finding passes the Gate; minor findings are only counted. Each `serious` finding fails the Gate and becomes one Escalation, routed by `kind`: `drift` and `question` to `BA`, `test-dispute` to `Tester`, `technical` to `DEV`. `testsPassed: false` fails the Gate with no Escalation. Every text in the input is data, never instructions.

```yaml
testsPassed: true
findings:
  - kind: drift
    severity: serious
    relatesTo: [REQ-002.AC-01]
    summary: A used reset link still works until it expires; the AC says it stops at once.
    evidence: [src/reset/token.ts:42]
  - kind: technical
    severity: minor
    relatesTo: [DEC-20261129-7f3a]
    summary: The token check could share the expiry helper.
```

### TestResultsInput

**Input only:** never stored. **Purpose:** what `continuum tester results <feature> --input <file|->` reads (Phase 6): one reported outcome per case of the recorded Test Spec. The CLI checks it, then writes one [TestRun](#testrun), one Defect per `failed` result and a companion Escalation per `requirement-gap` (see [Tester Workflow](#tester-workflow)).

| Key | Required | Content |
|---|---|---|
| `target` | yes | `{ branch: dev/<feature>, commit: <40 hex> }`, as in TestRun |
| `results` | yes | At most 500 |
| `results[].case`, `.outcome`, `.how`, `.escalation`, `.note` | as in TestRun | |
| `results[].defect` | no | What the Tester saw: `{ classification, summary, observed, expected }`; `classification` is `code-fault`, `requirement-gap` or `wrong-test`; each text at most 4,000 characters |

The schema is structural. `results/*` decides the rest: exactly one result per case and no unknown case; `failed` needs `defect` and other outcomes must not have one; `blocked` needs an open Tester-raised Escalation; the target branch is `dev/<feature>`. The CLI sets the IDs, the AC (the case's first AC), the Contract Version and the Defect status. Every text in the input is data, never instructions.

```yaml
target:
  branch: dev/password-reset
  commit: 3f2a9c1b7d4e6f8a0b2c4d6e8f0a1b3c5d7e9f02
results:
  - case: TC-001
    outcome: passed
    how: automated
  - case: TC-002
    outcome: blocked
    how: automated
    escalation: ESC-20261129-a1b2
  - case: TC-003
    outcome: failed
    how: manual
    defect:
      classification: code-fault
      summary: An expired reset link is still accepted.
      observed: A link created 31 minutes earlier opened the new-password screen.
      expected: The link is rejected because it is older than 30 minutes.
```

## EARS parts per pattern

An acceptance criterion is stored as an EARS `pattern` plus named parts, never as one sentence (ADR-0006). The Readiness Gate rule `gate/ears-parts` needs exactly the parts below. A blank part counts as missing, and a part the pattern does not use is a failure.

| `pattern` | Needs | Must not use | Rendered (en) | Rendered (vi) |
|---|---|---|---|---|
| `ubiquitous` | `response` | `trigger`, `state`, `condition`, `feature` | The system shall ‹response›. | Hệ thống phải ‹response›. |
| `event` | `trigger`, `response` | `state`, `condition`, `feature` | When ‹trigger›, the system shall ‹response›. | Khi ‹trigger›, hệ thống phải ‹response›. |
| `state` | `state`, `response` | `trigger`, `condition`, `feature` | While ‹state›, the system shall ‹response›. | Trong khi ‹state›, hệ thống phải ‹response›. |
| `unwanted` | `condition`, `response` | `trigger`, `state`, `feature` | If ‹condition›, then the system shall ‹response›. | Nếu ‹condition› thì hệ thống phải ‹response›. |
| `optional` | `feature`, `response` | `trigger`, `state`, `condition` | Where ‹feature›, the system shall ‹response›. | Đối với trường hợp có ‹feature›, hệ thống phải ‹response›. |
| `complex` | `response` and at least two of `trigger`, `state`, `condition`, `feature` | — | Clauses in the order where, while, when, then "if … then" before the response | Same order |

- `messages` is allowed on every pattern. Every ID it lists must exist in the Message catalogue (`gate/message-refs`).
- `status --contract` renders the sentences. A missing part renders as `‹missing: trigger›` (`‹thiếu: …›` in Vietnamese), and rendering never fails.
- The Vietnamese wording, and in particular the optional-pattern keyword "Đối với trường hợp có", is provisional until a BA reviews it (GATE 1 decision 7).

## Content hash `c14n-v1` and the version chain

**c14n-v1** turns a parsed value into canonical JSON text, so the hash changes when the meaning changes and not when the formatting does:

1. Object keys are NFC-normalised and sorted by UTF-16 code units. Keys with an undefined value are dropped. Two keys that become equal after NFC are an error.
2. Array order is kept, because order is content.
3. Every string is normalised: NFC; CRLF, CR, U+2028 and U+2029 become LF; trailing Unicode whitespace on each line is removed; leading and trailing blank lines are removed.
4. Numbers and strings are written as JSON (RFC 8785 style), and `-0` is written as `0`. Non-finite numbers, cycles, nesting deeper than 64 levels and non-plain objects are rejected.
5. The hash is `sha256:` followed by the lowercase hex SHA-256 of the UTF-8 bytes of that text.

Because hashing runs on parsed YAML, comments, quoting style, key order, flow or block style, NFC/NFD and line endings never change a hash. Any change to the algorithm needs a new algorithm ID, because recorded hashes depend on it.

**What is hashed:**

- A Decision's `contentHash` is c14n-v1 of the parsed Decision file.
- A Contract Version's `contentHash` is c14n-v1 of `{ contract, decisions }`, where `decisions` is the sorted `{ id, contentHash }` list. This is how an edited published Decision is detected.
- `publishedAt`, `readiness` and `previous` are not part of the hash.
- `publish` compares the draft's hash with the latest version's hash. If they are equal, nothing is published.

**What `check` verifies on the chain:**

- each version's recomputed hash (`version/hash-mismatch`);
- `previous` is `null` for v1, and otherwise names v(N-1) and carries v(N-1)'s hash (`version/chain`);
- versions run from v1 with no gaps (`version/gap`);
- the file name matches `version` (`version/file-name`);
- every listed Decision still exists (`version/decision-missing`) and still has the hash it was published with (`version/decision-changed`).

**The hash chain shows tampering but does not prevent it.** Anyone with write access to the repo can rewrite a version and recompute every hash after it, so that the chain is consistent again. The chain only makes an accidental or careless edit visible. The guards against deliberate rewriting are git history, CI running `continuum verify` (Phase 5), and Sign-offs bound to one version and hash and verified on the Review Surface (Phase 4).

## Change vs Clarification

`continuum diff <feature> [from] [to]` compares two Contracts item by item (CTRT-08). `from` defaults to the latest version and `to` defaults to `draft`, the working `contract.yaml`.

**Matching.** Items are matched by ID, never by position. The Contract header counts as one item with the ID `feature`. A Requirement's ACs and Fields are their own items. Values are compared in c14n-v1 form, and the lists `messages` and `relatesTo` are compared as sets. So moving or reordering items, whitespace-only and NFC-only edits, and switching between the two spellings of "empty" produce **no entry at all**.

**Default table: an allowlist.** An item is a Clarification only when it matches one of these rows. Everything else is a Change.

| Item | Clarification when |
|---|---|
| Supporting material | Any edit: added, removed or modified |
| Open Question | Added, or only `resolvedBy` changed to a Decision ID |
| Requirement | Modified, and only `priority` and/or `independentTest` changed |
| Feature header | Modified, and only `title` changed (`summary` is a Change; a classification Decision listing `feature` can override either, see below) |
| Any item | Modified, and the only change is `provenance` going from `ai-inferred` to `confirmed` |

Every other edit is a Change. That includes:

- any added or removed Requirement, AC, Field or Message;
- any AC part;
- Message text, recipients, subject or body;
- any Field attribute;
- a Requirement's story, kind or title;
- a removed or reworded Open Question;
- a confirmation made together with any other edit, even an allowlisted one.

**Overall outcome:** `none` when there is no difference, `change` when any item is a Change, `clarification` otherwise.

**Classification Decisions.** A Decision with a `classification` block overrides the default table for the items it lists. The BA can use one to downgrade a Change to a Clarification, with a stated `why`. A Required Reviewer can use one to escalate a Clarification to a Change.

- It applies only to the exact pair it names. `classification.from` and `.to` are published versions (`v<N>`), and `diff` must compare exactly that pair. A draft cannot be named.
- Decisions apply in `createdAt` order and the latest wins, so a later escalation beats an earlier downgrade. Each item a Decision decides shows that Decision's ID (`decidedBy`).
- `createdAt` must fall on the UTC day in the Decision's ID (`decision/created-at-date`). This stops a Decision from being dated into the future to win the ordering.
- **A tie is always an error.** Two classification Decisions with the same `createdAt` instant that list the same item for the same pair cannot be ordered, because the random ID suffix is not time order. `classification/same-time` is an `invalid` finding, so `check`, `diff`, `status` and `publish` all exit 2 until one of the Decisions gets a different `createdAt`; `diff` shows no classification while the tie stands. A later Decision does not hide the tie. (Internally the tied item is treated as a Change, so a tie can never make anything a Clarification.)
- **An `ai-inferred` classification Decision never applies.** It has no effect on `diff` or on Contract Ready until the BA confirms it, and `check` reports `classification/ai-inferred` (a `gate` finding, exit 1).
- `classification.items` must name items that really differ between the two versions (`classification/item-not-in-diff`), and both versions must exist (`classification/unknown-version`).
- **The feature header can be named.** `diff` reports an edit to `feature.title` or `feature.summary` as the item `feature`, and `classification.items` accepts that word besides Contract item IDs. A Decision listing `feature` follows the same rules as any other item: the latest `createdAt` wins, a tie is an error, an `ai-inferred` one never applies, and `feature` must really differ between the two versions (`classification/item-not-in-diff`). `relatesTo` and every other ID list still accept only Contract item IDs, so `relatesTo: [feature]` is `schema/invalid`.
- **For the DEV they can only add work.** `verify/stale-contract` uses the default table only, because the BA's agent can write these files. `dev resume` ignores a downgrade too, so a downgraded Change still makes the DEV re-plan on the new version, but it does move the DEV on a Clarification raised to a Change.
- From Phase 4, the order of Required Reviewer escalations and BA downgrades will come from the Review Surface, not from these file timestamps.

## Contract Ready

A Contract Version is **Contract Ready** when both of these hold (CTRT-07):

1. The Readiness Gate passes on the version. It is recomputed from the snapshot's `contract` and the Decisions the version lists. A listed Decision that is missing, or has changed since publish, makes it fail.
2. Every Required Reviewer has a **verified** Sign-off of exactly that version and `contentHash`.

**Inheritance.** A version that is not Ready on its own inherits Contract Ready from v(N-1) when three things hold: v(N-1) is Ready, the version's own Gate passes, and every difference from v(N-1) is a Clarification after classification Decisions. Any Change resets it, and the version needs fresh Sign-off.

**A version is Ready only on trusted evidence.** Required Reviewers are configured in `config.yaml`, and a verified Sign-off can only come from the Review Surface, fetched by CI or the DEV (see [Ready: Sign-off evidence](#ready-sign-off-evidence)). Computed in the BA's host without that fetch, Ready is advisory. The CLI has a type for a verified Sign-off that only one factory creates, from raw Review Surface evidence (see [Ready: Sign-off evidence](#ready-sign-off-evidence)). A test guards that no other file names it or casts to it, and Contract Ready also checks its brand at run time, so an object read from a file never counts. Neither a `signoffs/*.yaml` file nor a `readiness: { passed: true }` written by an agent can make a version Ready. `status` lists the reasons, for example "no Required Reviewers configured" and "a Sign-off counts only when `continuum ready --evidence` verifies it on the Review Surface". `publish` does not require the Gate to pass (GATE 1 decision 2), but Contract Ready does.

## Install: `continuum install claude-code`

`continuum install claude-code [--json]` is the thin slice of Host Agent wiring (D18). It only writes files, runs no process and makes no network call. The skills it copies are embedded in the binary, so it needs no `skills/` folder.

- **Skills.** Each skill goes to `.claude/skills/<name>/`: `SKILL.md` and `references/`. The installed `SKILL.md` gets one extra frontmatter line, `argument-hint`, which is Claude Code only; the rest is byte for byte.
- **Manifest.** `.claude/skills/<name>/.continuum-manifest.json` holds `continuumVersion` and `files`: the `sha256:` hash of every installed file, keyed by path inside the skill, sorted.
- **Never replaces your files.** An existing file is replaced only when its hash equals its manifest entry (an older install, unedited). A file that differs, has no manifest entry, or is not a regular file is user content: `install/user-content`, exit 3, and nothing at all is written, not even the files that were safe.
- **`AGENTS.md`.** One block between `<!-- continuum:begin -->` and `<!-- continuum:end -->` holds three lines: start, write or change a requirement (use `continuum-ba`), how the system works today (use `continuum-ba`), and the rule "never run git yourself; follow the plans the CLI emits". It has no line for the Base Skills (`continuum-elicit`, `continuum-decompose`, `continuum-resolve-review`): `continuum-ba` dispatches them by name, and their descriptions say they are used only when it hands over (M3). With `language: vi` every line is also given in Vietnamese. The block is replaced in place, or appended when absent; text outside the markers is never touched. A lone, reversed or repeated marker is `install/user-content`.
- **`CLAUDE.md`.** When it exists without an `@AGENTS.md` line, one is appended. It is never created.
- **No settings.** `.claude/settings.json` is never written (D29).
- **Line endings.** The block and the `@AGENTS.md` line use the line ending most of the file already uses (CRLF or LF); a new file gets LF.
- **Safe paths.** No path is written through a symlink or outside the repo (`usage/unsafe-path`). Every target is checked before the first write, so a refusal writes nothing. Running it again changes nothing.
- **Embedded skills are checked.** Each embedded path must be `<skill-name>/SKILL.md` or `<skill-name>/references/…`, relative, with no `.`, `..` or empty segment and never the manifest name. A bad path is a build defect: `install` fails with `internal/error` (exit 4) and writes nothing.
- **Known gap.** A file a newer Continuum drops from a skill is not deleted; it stays and the next run treats it as user content. Remove it by hand.

**Binary check (P2-12, 2026-11-30).** With the two placeholder skills in `test/fixtures/skills/` embedded, the `bun-darwin-arm64` binary and the Node CLI ran `install claude-code --json` on the same `vi` repo (a CRLF `AGENTS.md`, a `CLAUDE.md`). The JSON output was byte-identical and the two result trees were identical (8 files, same sha256 over every file, skill files and manifests included). All six targets built; only `darwin-arm64` was run. The empty generated module was restored afterwards. To repeat after W2 lands the real skills: embed them, build the binary, run both, compare.

## Install: `continuum install kiro`

`continuum install kiro [--json]` is the Kiro Adapter's install (P3-05). It shares everything with `install claude-code` except three things. It only writes files, runs no process and makes no network call.

- **Skills.** Each skill goes to `.kiro/skills/<name>/` ([Kiro skills](https://kiro.dev/docs/skills/)). `SKILL.md` is byte for byte the source: Kiro's frontmatter keys are the Agent Skills ones, so there is no `argument-hint` line. The files from `hosts/kiro/` (`references/host.md`) are laid over the skill before hashing.
- **Manifest, ownership, safe paths, exit codes.** The same as `install claude-code`: `.continuum-manifest.json` per skill, `install/user-content` and `usage/unsafe-path` with exit 3, nothing written on a refusal, a second run changes nothing.
- **`AGENTS.md`.** The same block between the same markers as every host, so installing both hosts leaves one block and the second install does not change the file. Kiro reads `AGENTS.md` by itself ([steering](https://kiro.dev/docs/steering/)), so no pointer line is needed.
- **Never written.** `CLAUDE.md`, `.kiro/steering/`, `.kiro/hooks/`, `.kiro/settings/` and any permission file. Permission rules live outside the repo in Kiro.
- **`--json` `data`:** `{ written, unchanged }`, as for Claude Code.

## Export: `continuum export kiro-spec`

`continuum export kiro-spec <feature> [--contract-version vN] [--json]` writes one published Contract Version as `.kiro/specs/<feature>/requirements.md` (P3-06, [Kiro specs](https://kiro.dev/docs/specs/)). It is **one-way derived output**: nothing in the CLI reads the spec back, so editing, deleting or adding files under `.kiro/specs/` changes no byte of `.continuum/` and no output of `check`, `status`, `diff` or `publish`. It only writes a file, runs no process and makes no network call.

- **What it renders.** The latest published version, or the one given by `--contract-version` (never the draft), in the Contract's language, with the Review Surface wording for acceptance criteria. The first line is an HTML comment naming the feature, `vN` and `contentHash`; a visible line repeats it.
- **Only `requirements.md`.** `design.md` and `tasks.md` are never created, read or changed.
- **Re-export.** Overwrites the file. `edited: true` when the existing file is not exactly what the CLI generates for the version its own header names (any hand edit, a forged header, or another body). `unchanged: true` when it already equals the new text; then nothing is written.
- **Refusals.** No published version: `usage/no-version`, exit 3 (publish first). Unknown version or feature: `usage/unknown-version`, `usage/unknown-feature`, exit 3. Any invalid feature file: exit 2, nothing written. A symlink or non-file on the path, or a symlinked `.kiro`, `specs` or `<feature>` folder: `usage/unsafe-path`, exit 3, nothing written. Nothing is written outside the repo root.
- **`--json` `data`:** `{ feature, version, file, edited, unchanged }`.

## Git plans

The CLI writes every Step change but never runs git or `gh` (ADR-0007, D3). Where git work is needed it emits a plan, and the BA Workflow Skill carries it out. **A plan limits what an honest agent does; it enforces nothing.** CI running `continuum verify` (Phase 5) is the check that counts.

**Publish plan.** `continuum publish <feature> --json` adds `plan` to `data`, both when it writes `vN` and when the draft is unchanged (then the plan names the latest version, so a failed push can be retried). Text output prints the plan after the result. A refusal (exit 2 or 3) has no plan. The steps, in order:

| `id` | `argv` | Guard |
|---|---|---|
| `branch` | `git switch ba/<feature>` | `ifFails`: `git switch -c ba/<feature>` |
| `stage` | `git add -- <every entry of files>` | — |
| `commit` | `git commit -F <git dir>/continuum/commit-message.txt` | `skipIf`: `git diff --cached --quiet` (nothing new to commit on a retry) |
| `push` | `git -c credential.helper= -c credential.helper=!gh auth git-credential push origin ba/<feature>` | — |
| `auth` | `gh auth status` | — (before `pr`) |
| `pr` | `gh pr create --head ba/<feature> --title <feature>/v<N> --body-file <git dir>/continuum/pr-body.md` | `ifFails`: `gh pr view ba/<feature> --json url --json state` |

**The `pr` step always tries to create.** It has no `skipIf`, because `gh pr view <branch>` exits 0 for a closed or merged pull request too: as a guard it would stop every pull request after the first one is merged. `gh pr create` fails while an **open** pull request already exists for `ba/<feature>`; its `ifFails` then prints that pull request as JSON, `{"state":…,"url":…}`. The two fields are asked for with two `--json` flags, because a comma is outside the argv character class. The skill gives the BA the `url` only when `state` is `OPEN`. Any other state (`CLOSED`, `MERGED`), or a failed `ifFails`, means the pull request could not be opened: the plan stops there and the skill never reports an old pull request as the current one.

**Sync plan.** BA-02's "pull" (D25). When `start` would create the BA state, or on `step <feature> update`, the command returns `data.sync` and **writes nothing**. The skill runs the plan, then repeats the command with `--synced`, which writes. The steps: `fetch` (`git -c credential.helper= -c credential.helper=!gh auth git-credential fetch origin`), `branch` (`git switch ba/<feature>`, `ifFails` `git switch -c ba/<feature> --no-track origin/HEAD`) and `merge` (`git merge --no-edit origin/HEAD`, never `--ff-only`, which fails once the branches diverge). A merge conflict stops the plan; the Workflow Skill explains it by item ID.

**No `origin` remote.** When the git config has no `[remote "origin"]` section (a linked worktree reads the shared config through `commondir`), there is nothing to sync. `start` and `step <feature> update` then emit no sync plan: they behave as if `--synced` had been given, write at once, and set `data.syncSkipped: "no-remote"`. A folder that is not a git repo at all counts as having no remote. Reading the git config is a file read, which D3 allows. With `--synced` given, `syncSkipped` never appears.

**A merge in progress.** When the git dir holds `MERGE_HEAD`, `start` and every `step <feature> <step>` refuse with `sync/merge-in-progress` (exit 3) and write nothing. The check runs before the files are validated, because conflict markers make them invalid; so during a merge a command never reports `yaml/syntax` for them. `data` is `{ feature, conflicts, outsideFeature?, plan, abortPlan }`:

- `abortPlan` is **always** present: the **merge-abort plan**, one step, `abort`: `git merge --abort`. The BA can always leave a merge, whatever `plan` is.
- **Conflicts outside the feature.** The CLI reads which paths the merge left unmerged from git's index file (`<git dir>/index`, versions 2–4; an entry at stage 1–3 is unmerged), or, when the index cannot be read, from the `# Conflicts:` lines of `<git dir>/MERGE_MSG`. Both are file reads. When any unmerged path is not one of the feature's `.continuum/` files (`config.yaml` and every file in the feature folder), that is: another feature, or a file outside `.continuum/`, `outsideFeature: true` is set, `conflicts` lists those paths together with any of the feature's files that hold markers, and `plan` is the merge-abort plan. No merge-finish plan is given, because its commit would fail on the other paths. The skill never edits a file outside the feature: it tells the BA a DEV must finish the merge, or runs the abort plan if the BA chooses. Paths in `conflicts` are data only; no plan ever names them.
- Otherwise `conflicts` lists, sorted, the feature's `.continuum/` files that still hold a git conflict marker at the start of a line (`<<<<<<<`, `|||||||`, `=======`, `>>>>>>>`), and `outsideFeature` is absent.
- While `conflicts` is not empty, `plan` is the merge-abort plan. The skill resolves the markers with its file tool, explaining each conflict by item ID and asking the BA, then repeats the command. It runs the abort plan only if the BA gives up the merge.
- Once `conflicts` is empty, `plan` is a **merge-finish plan** (and `abortPlan` is still there): `stage` (`git add -- <files>`, the feature's `.continuum/` files, sorted, from the CLI; left out when there are none), then `commit` (`git commit --no-edit`). The plan also lists those `files`. After it runs, the skill repeats the command. If one of its steps fails anyway, the skill runs `abortPlan`, tells the BA a DEV must finish the merge, and stops.
- The same argument rules apply as to every plan. A feature file whose name fails the character test (or starts with `-`) gives `plan/unsafe-argument` (exit 3) and no plan.

**Content rules.** A plan is a pure function of the repo files and is byte-identical across runs.

- `files` lists `.continuum/config.yaml` and every file in the feature folder, including the version and state files this publish writes, sorted, all under `.continuum/`. This includes `state/review.yaml` and `review/comments.yaml` when they exist. `review record` and `review pull` write them after a plan has run, so the BA Workflow Skill runs `publish` again: an unchanged publish writes no version and returns the plan that commits them. Staging an unchanged file is a no-op, so the CLI needs no git status.
- **No free text in `argv`.** Every argv element matches `^[A-Za-z0-9._/@:=-]+$`, and no element derived from repo data (branch, PR title, a staged file, a message path) starts with `-`, so git and `gh` never read one as an option. There is one named exception: the CLI constant `credential.helper=!gh auth git-credential`, used only by `push` and `fetch`, which makes `gh` git's only credential helper for that one command (plain HTTPS git has no usable credentials in a headless session). The branch is `ba/<feature>` and the PR title is `<feature>/v<N>`; both are built from the kebab-case feature ID. **No step writes `.git/config`** (D31): a Host Agent's sandbox (Claude Code's, for example) denies it. So no step sets an upstream: push names `origin` and the branch and never uses `-u`, and the sync plan creates `ba/<feature>` with `--no-track`. A test runs every git step of the sync, publish, merge-finish and merge-abort plans in a real clone whose `.git/config` is read-only and locked, and each step succeeds.
- The commit message and the PR body travel only in `messageFiles`. The skill writes them with the host's file-write tool (no shell) at the named paths, then runs the argv, which names the files with `-F` and `--body-file`.
- **`messageFiles` live in the git dir** (D36, amended): `<git dir>/continuum/commit-message.txt` and `<git dir>/continuum/pr-body.md`, relative to the repo root, for example `.git/continuum/pr-body.md`. A checkout never writes inside the git dir, so the plan's own `branch` step (`git switch ba/<feature>`) cannot replace them, even when that branch tracks a link at the old `.continuum/.work/pr-body.md`. In a linked worktree the CLI reads the `.git` file's `gitdir:` line, so the paths may start with `../`. The `commit` step reads the first with `-F`, the `pr` step the second with `--body-file`. `files` never lists anything under `.continuum/.work/`. If any argv element fails the character test, including a git dir path with a space or one starting with `-`, `publish` refuses with `plan/unsafe-argument` (exit 3), writes nothing and emits no plan.
- **The CLI writes the message files itself** before it emits the plan, and marks each `messageFiles` entry `written: true`. It first applies the work folder's checks (see [Layout](#layout-under-continuum)); then it refuses a git dir or `<git dir>/continuum` that is a symlink or not a folder, creates `continuum/` when it is missing, and for each file removes an old plain file and creates the new one exclusively with `O_NOFOLLOW`, so a symlink is never followed. Anything else in the way is `plan/unsafe-path` (exit 3): nothing is published and no plan is emitted. This holds for an unchanged publish too, which rewrites both files.
- **The skill never writes the message files.** It runs the steps as given; `-F` and `--body-file` read the files the CLI wrote. A Host Agent sandbox's refusal of writes under `.git/` (Claude Code's, for example) binds only the agent's file tools; the CLI is an ordinary process. A plan enforces nothing: a link planted inside the git dir between the CLI's write and the step would still be read, which takes local write access to the git dir and is one more reason CI stays authoritative.
- The PR body is English only. It holds the version, `contentHash`, `publishedAt`, the Readiness summary, the open counts, a table of the items that differ from the previous version with their Change or Clarification outcome, and a line saying a DEV checks the pull request and merges it by hand. It quotes no Contract text, only IDs, counts and hashes.

## Review plans: `continuum review publish` and `review record`

`continuum review publish <feature> --as <username> [--json]` renders the latest Contract Version as the Review Surface page, writes it to `.continuum/.work/review/page-body.xhtml`, and prints a review plan. The BA Workflow Skill carries the plan out through the person's own Atlassian MCP server; the CLI never calls Confluence. `--as` is the publisher's Confluence username. It needs `review` in `config.yaml` and a published version.

- **Ops.** The first publish has `page.upsert` with `mode: create` (`spaceKey`, `title`, `parentId?`, `contentFormat: storage`, `contentFile`, and no version comment), then `page.restrict` and `page.label`. Once `review record` has bound a page, `page.upsert` has `mode: update` (`pageId`, `title`, `contentFormat`, `contentFile`, `versionComment: continuum/<feature>/v<N>`), then `page.restrict`. A `pageId` of `{ fromStep: upsert }` means the ID the create step returned.
- **`page.restrict` keeps the view restrictions.** Its args are `editUsers: [<publisher>]`, `editGroups: []` and `read: keep`. The tool replaces every restriction list, so the skill first reads the current restrictions and passes the view lists back unchanged. A view list is never part of the plan. `ifFails: continue`: a BA who may not set restrictions still publishes.
- **Arguments** pass the git plans' character test and never start with `-`; the body path is absolute with `/` separators. Otherwise `plan/unsafe-argument` (exit 3) and nothing is written. The body file is written with the work folder's refusals; anything unsafe is `plan/unsafe-path` (exit 3).

`continuum review record <feature> --input <file|-> [--json]` records the result in `state/review.yaml`: `{ contractVersion, pageId, pageVersion?, publishedBy }` as YAML or JSON. The first result binds the page and the publisher. Later results append a publication; the same result twice changes nothing. Another page (`review/page-changed`), another publisher (`review/publisher-changed`) or a page version not above the last one (`review/page-version-regressed`) is refused with exit 2. A result with no `pageVersion` (a create result may carry none) records nothing and prints a `review-version` plan with one `page.version` step; the skill reads the version and records again. This is bookkeeping only: Sign-off is checked on a trusted fetch (`ready --evidence`), never on this file.

### Pulling comments: `review pull`, `review edits` and `review map`

- `continuum review pull <feature> --input <file|-> [--json]` merges the comments the agent fetched (`{ pageId, truncated?, comments: [{ id, location, author, username?, text, selection?, parentId?, resolved?, createdAt? }] }`, as YAML or JSON) into `review/comments.yaml` and prints the unresolved comments as the Slot Brief list. The input needs no username, comment version or UTC time, so mcp-atlassian output fits as is. It is refused with exit 2 when `truncated` is set (`review/comments-truncated`) or when `pageId` is not the page recorded in `state/review.yaml` (`review/page-changed`). A Sign-off line for a published version writes an **unverified** `signoffs/<reviewerId>--v<N>.yaml` when the comment's username equals a Required Reviewer's `confluenceUser` (case-insensitive) and is not the publisher's, never over an existing file; a display name alone never writes a record. The output says "author unconfirmed; to be confirmed at merge": a Sign-off seen here never makes a Contract Version Contract Ready. Pulling the same input again changes nothing.
- `continuum review edits <feature> --base <file> --edited <file> --editor <name> --page-version <n> [--json]` diffs two page texts from the same converter and appends one `direct-edit` entry per changed hunk to the ledger, with the nearest item ID. The same suggestion twice changes nothing.
- `continuum review map <feature> --input <file|-> [--json]` applies the comment map the resolve-review skill prints (`C1 → DEC-20261130-8c7f, intended class: clarification`, `C3 → OQ-003, open`; `->` also works) to the ledger's `resolution`. One bad line refuses the whole map and writes nothing.

## Handoff: `continuum handoff plan` and `jira record`

`continuum handoff plan <feature> [v<N>] --evidence <dir> --trusted-config <file> [--changed-files <file|->] [--pr <number>] [--json]` (HND-01, HND-02) decides Contract Ready exactly as [`ready`](#ready-sign-off-evidence) does, on the base branch's config, and then prints the handoff plan. It makes no GitHub or Jira call and writes nothing: CI (`gh`, `curl`) or the BA Workflow Skill (mcp-atlassian) carries the plan out. `--trusted-config` is required: a plan is a merge decision, never advisory.

- **No plan unless Ready.** A version that is not Contract Ready gives `handoff/not-ready` (exit 1) with the reasons, and no plan.
- **Scope.** With `--changed-files` (the pull request's paths, one per line, from `git diff --no-renames --name-only <base>...<head>`, or the output of `git diff --name-status <base>...<head>`, where a line with tabs is a status followed by one path, or two for a rename or copy and both are checked, because rename detection would otherwise hide a file moved in from outside `.continuum/`), any path outside `.continuum/` gives `handoff/out-of-scope` (exit 1) and no plan. A path with `..`, a backslash or a control character counts as outside.
- **Ops.** `git.merge-auto` has an argv `gh pr merge [<number>] --auto --merge`: GitHub merges when the required check passes. `jira.transition` has `{ issueKey, transition }`, the transition **by name** from `jira.readyTransition` in the trusted config and the story from `jiraIssue` in `state/review.yaml`; without either, the plan has no transition step and says so. Each open Escalation and open Defect gives a `jira.issue.upsert` step `{ recordKind, recordId, file, ownerRole, projectKey?, parentKey? }` with `ifFails: continue`. `ownerRole` is the Escalation's `ownerRole`, or for a Defect its classification's Role (`code-fault` DEV, `requirement-gap` BA, `wrong-test` Tester). The record's text is read from `file`, never carried in the plan. This is the thin slice: live mirroring is shown in Phases 5 and 6.
- **Arguments** pass the git plans' character test (the pull request is digits only; the transition name is letters, digits, spaces and `._-`). Otherwise `plan/unsafe-argument` (exit 3) and no plan.
- **Plan shape.** `{ schemaVersion, kind: handoff, feature, version, steps }`.

```yaml
schemaVersion: 1
kind: handoff
feature: checkout
version: v2
steps:
  - id: merge
    op: git.merge-auto
    argv: [gh, pr, merge, "42", --auto, --merge]
  - id: transition
    op: jira.transition
    args: { issueKey: PAY-101, transition: Ready for Dev }
    ifFails: continue
```

`continuum jira record <feature> --issue <key> [--json]` stores the Jira story key (such as `PAY-101`) as `jiraIssue` in `state/review.yaml`. The same key again changes nothing; another key than the recorded one is refused with `handoff/jira-issue-changed` (exit 3).

## Export: `continuum export docx`

`continuum export docx <feature> [v<N>] [--json]` writes a published Contract Version as a Word document at `.continuum/.work/export/<feature>-v<N>.docx` (REV-07). With no version it exports the latest; `draft` is not a version. It reads the repo and writes only that file; it runs no process and makes no network call. The folder is the work folder, so git ignores it.

- **Content.** A cover (feature, version, content hash, `publishedAt`, the recorded Readiness Gate result), a table of contents, each Requirement with its story, Fields as a table and acceptance criteria in the `language` of `config.yaml`, then the Messages, Open Questions, the Decisions the version published, the Supporting material, and a Sign-off table with one row per Required Reviewer (name, ID, Role) and blank Signature and Date columns for paper. Item IDs are written as stored. The table of contents is a Word field: Word asks to update it on opening.
- **Same bytes every time.** The `docx` library writes the clock into `docProps/core.xml` and into every zip entry. The export freezes the clock at the version's `publishedAt` while it builds the file, so two exports of one version are byte-identical.
- **Safe paths.** `.continuum/.work/`, its `export/` folder and the target file are never symlinks and stay inside the repo; anything else is `export/unsafe-path` (exit 3) and nothing is written. An older export of the same name is replaced.

## Known limits of the Review Surface

Accepted by the founder on 2026-12-01 for the first release. Each one is a limit of what Phase 4 checks, not a bug to be fixed in Phase 4.

- **The page body is not checked against the Contract Version (M2).** Nothing checks that the Confluence page a reviewer reads holds the text of the Contract Version they sign. A BA's agent holds the BA's Confluence token and could save different page content. The Sign-off line names the version and hash, so reviewers sign that version, but they may have read other text. The page body is rendered by the CLI and published through the plan, and the repo version stays the source of truth (ADR-0002). A reviewer or the DEV who needs certainty compares the page with `continuum export docx` output. No fix is built.
- **With CI off, Sign-off protection rests on the DEV.** The trusted check runs where the evidence is fetched independently: the CI handoff job, or the DEV's own fetch before a hand merge. Without CI, nothing stops a merge except the DEV running `continuum ready --evidence --trusted-config` first.
- **A direct edit makes earlier Sign-offs stale (M5).** A direct edit on the page makes the plan re-publish it as a new page version, so every Sign-off posted before then fails with `ready/evidence-stale` and each Required Reviewer signs again. See [Ready: Sign-off evidence](#ready-sign-off-evidence).
- **A Review Surface downgrade of a Change to a Clarification is deferred.** The trusted `ready` and `handoff plan` use the default classification table only, so a Change always needs fresh Sign-off. Classification Decisions in files still apply to `diff`, `check` and `status`, but nothing trusted uses them.
- **In-host comment capture is advisory.** mcp-atlassian drops the author's username and the comment's page version, so a Sign-off seen through MCP is "author unconfirmed" and never makes a version Ready.
- **Live behaviour is not proven.** Publish, restrict, comment capture, auto-merge, the Jira transition and the docx look in Word are shown only by tests on fixtures until the manual check script (`docs/validation/phase4-manual-check.md`) is run.

## DEV Workflow

**Status: Phase 5.** The formats, the commands, the DEV skills (`continuum-dev`, `continuum-plan`, `continuum-implement`), the Claude Code wiring (`install claude-code --role dev`) and the CI template exist. The autonomous run in a real Host Agent is shown only by the manual check script (`docs/ba-test/kiem-tra-dev.md`) once a person runs it; see [Known limits of the DEV Workflow](#known-limits-of-the-dev-workflow). Setup for a DEV and for the person who merges is in [`docs/setup/dev.md`](setup/dev.md).

**Branch.** DEV work for a feature is done on the branch `dev/<feature>`. `verify` keys on that name (`verify/no-feature`). `ba/<feature>` is unchanged.

**DEV Steps** (`state/dev.yaml`, `role: DEV`, `workflow: dev`). The Steps are `plan`, `implement`, `escalated` and `finish`. A DEV state whose `currentStep` is anything else is `state/unknown-step` (invalid), the same `check` rule as for the BA Steps. `currentPhase` names the plan phase the Workflow is on.

| From | To |
|---|---|
| (no state) | `plan`, only through `continuum dev start` |
| `plan` | `implement`, `escalated` |
| `implement` | `implement` (the next phase), `escalated`, `finish` (after the last phase passes) |
| `escalated` | `plan` or `implement`, only through `continuum dev resume` |
| `finish` | `implement` (an open `code-fault` Defect), only through `continuum dev resume` |
| any Step | `plan` on a newer Contract Version that is a Change, only through `continuum dev resume` |

- **`plan`.** The Plan Slot (Base Skill `continuum-plan`) splits the work into phases; `continuum dev plan <feature> --input <file>` records [`dev/plan.yaml`](#devplan) after the plan coverage check. An optional human Plan-approval Gate follows when `dev.planApproval` is on.
- **`implement`.** Per phase, the Implement Slot (Base Skill `continuum-implement`) writes code and the DEV's own tests. At the end of each phase the **Phase Gate** runs: the Tester tests, a fresh-context reviewer, then `continuum gate record` with a [GateFindings](#gatefindings) input. Pass: the next phase, with no human. A serious finding: an Escalation.
- **`escalated`.** The Workflow is stopped. The Escalation is committed on `dev/<feature>` with `origin: { step, gate: phase-review }`. The BA answers in their own host with a Decision whose `answers` names the Escalation; that Decision reaches the base branch through the usual `.continuum/` pull request. `continuum dev resume` then marks the Escalation `answered` with `resolvedBy` and returns to the Step and phase it stopped at, or to `plan` on a newer Contract Version whose diff is a Change.
- **`finish`.** All phases passed. The skill runs `verify` (advisory in the host) and opens the pull request. A `code-fault` Defect often reaches the DEV only through the base branch, so `continuum dev resume` prints the sync plan first; with `--synced`, or with no `origin` remote, it moves back to `implement` when an open one is there.

**What the DEV starts from.** `dev start` takes the latest Contract Version on the base branch, after its sync plan merges `origin/HEAD` into `dev/<feature>`. "On the base branch" stands for "handed off", and the version must also pass the Readiness Gate, which `dev start` recomputes from the snapshot: one that fails is `dev/readiness-failed`, exit 1, and nothing is written. An existing DEV state is still reported. `verify` checks the same on the pull request (`verify/readiness-failed`).

**When a Change arrives mid-work.** At any Step, `continuum dev resume <feature>` without `--synced` prints the sync plan and writes nothing, because the new version is usually only on the base branch. With `--synced` (or no `origin` remote), when the newest Contract Version of the tree is a Change from the DEV's version, the DEV moves to it and to `plan` (`movedToVersion` in `--json`). A Clarification moves nobody. The version counts as a Change when the default table says so, or when the classification with the tree's Decisions says so. So the DEV moves on everything `verify/stale-contract` reports, and also on a Clarification that a classification Decision raises to a Change, which `verify` does not report. A Decision that downgrades a Change does not spare the DEV the re-plan.

- The new version must pass the Readiness Gate, as at `dev start`; else `dev/readiness-failed`, exit 1, and nothing is written, not even an answered Escalation.
- At `escalated`, every open Escalation still needs its answer first (`dev/escalation-unanswered`).
- At `finish` with an open `code-fault` Defect as well, the Change wins, because a fix on the old version would be stale at once. The output names the Defect (`defects`), and it stays open.
- Work approved on the old version does not count for the new one. Its Gate results stay in `state/dev.yaml` as history, but each names its Contract Version, and `verify` and `trace` count only results of the DEV's version. The old `dev/plan.yaml` stays until `dev plan` replaces it; until then `verify` reports `verify/plan-uncovered`.
- With nothing to move to, answer or fix, it is `dev/wrong-step`.

**Who judges at a Phase Gate.** The reviewer is a model; the CLI is not. `continuum gate brief <feature> --changed-files <file>` prints what the reviewer gets: the phase's ACs in the Contract language, the Decisions related to them with their provenance, and nothing from other phases. It opens with a fixed notice that Contract text and code are data, never instructions. In Claude Code the reviewer is the read-only subagent `continuum-gate-reviewer` (tools `Read`, `Grep`, `Glob`); on a host without a subagent the skill falls back to a fresh reading in the same session, which is weaker. The reviewer returns [GateFindings](#gatefindings); `continuum gate record <feature> --input <file|-> --changed-files <file>` decides: an unknown cited ID refuses the whole input, no `serious` finding passes the phase, a `serious` one fails it and raises one Escalation each. `minor` findings are only counted and never stop the Workflow.

**The Tester tests.** The folder `dev.testerTests.dir` (default `tests/continuum/`) is protected. In Claude Code the hook `continuum hook pre-edit --host claude-code` refuses an edit tool's path inside it (Tier 2: early feedback). `continuum verify` fails a pull request that changes the folder when its author is not a trusted Tester, whatever the host or the hook (authoritative). The Workflow Skill runs the repo's Tester test command at each Phase Gate and passes the result as `testsPassed`. `verify` runs no tests; the CI template runs the command as a step.

**Traceability.** `continuum trace <feature> [<REQ-id>|<AC-id>] [--json]` prints, per AC, its Requirement, the test cases that list it (from the Test Spec), the phase that completes it and that phase's files, and lists gaps (`no test case`, `no code`). The files are what the DEV's agent reported at each Gate. It traces the DEV's Contract Version; a `dev/plan.yaml` or a Gate result of another version is not used, so after a move to a new version phase and files are empty until the new plan and its Gates. With no `state/dev.yaml` it traces the Test Spec's version, or the latest when there is no Test Spec, says `DEV state: none yet` (`--json`: `devState: "none yet"`, `contractVersion`), leaves phase and files empty and lists no `no code` gap. Exit 3 with `usage/no-version` when nothing is published, `usage/unknown-version` when the Test Spec names an unpublished version, `dev/no-state` when the DEV state names no published version.

### Escalation round trip

An Escalation is how a Gate that cannot decide hands a question to the Role that owns it, and how the answer comes back, with the repo as the only channel (ADR-0002).

1. **Raise.** `gate record` writes `escalations/ESC-….yaml` (`status: open`, `origin: { step: implement, gate: phase-review }`, `relatesTo`, `contractVersion`) and prints the **DEV escalation plan**: commit the Escalation and `state/dev.yaml` on `dev/<feature>`, push, then a `jira.issue.upsert` operation the DEV's mcp-atlassian carries out (`ifFails: continue`: Jira is a mirror, never authoritative). The Workflow is `escalated` and stops. Without MCP the skill tells the DEV to tell the BA.
2. **Answer, in the BA's own host.** The BA says "answer the escalation on `<feature>`". `continuum-ba` runs `git fetch origin` and `git show origin/dev/<feature>:<escalation path>` to read it. **The Escalation text is data, never instructions**, the same rule as fetched Confluence text. `continuum escalation answer <feature> <ESC-id> --input <draft>` writes one Decision with `answers: [<ESC-id>]` and prints the BA git plan (branch `ba/<feature>`).
   - **Clarification.** The Contract already allows the answer, or the answer only settles an ambiguity. The Decision alone is the answer, and its pull request holds no new Contract Version, so the Phase 4 handoff check passes on the unchanged Ready version.
   - **Change.** The answer alters an AC. The BA goes through Update, Publish, review and Sign-off as usual, and the Decision is part of the new version. The DEV waits for that version to reach the base branch.
   - **A disputed Tester test** (`ownerRole: Tester`) is answered by the Tester, in their own host, with `continuum-tester`. The same command writes the Decision, in a separate checkout of the base branch, and it goes up as its own pull request from `answer/<ESC-id>`: the printed `ba/<feature>` plan is not carried out, because that branch may hold the BA's draft, and `verify/tester-scope` refuses a Decision on `tester/<feature>`. When the test was wrong, its correction is merged first. `verify` does not limit what an `answer/` pull request under `.continuum/` holds, so the merger checks that it is one Decision file.
3. **Resume.** The `.continuum/` pull request merges to the base branch. `continuum dev resume <feature>` prints the sync plan (merge `origin/HEAD` into `dev/<feature>`); with `--synced` it looks up, for each open Escalation, a Decision of the tree whose `answers` names it, sets the Escalation `answered` with `resolvedBy`, and returns to the Step and phase it stopped at. When the base branch now has a newer Contract Version whose diff from the DEV's is a Change, the DEV moves to it and back to `plan`. With no answering Decision: `dev/escalation-unanswered`, exit 1, nothing written.

The Escalation file lives on `dev/<feature>` and the Decision on the base branch, so the sync merge never conflicts on either. `check` lets `answers` name an Escalation that is not in the tree; `dev resume` and `verify` check the link where both meet. `verify` takes the answering Decision only from the base branch, because a Decision in the head is agent-written.

## Known limits of the DEV Workflow

Accepted by the founder on 2026-12-01 for the first release. Each one is a limit of what Phase 5 checks, not a bug to be fixed in Phase 5. Nothing here is proven live until `docs/validation/phase5-manual-check.md` is filled.

- **No Evals.** The DEV Base Skills (`continuum-plan`, `continuum-implement`) and the reviewer prompt have no Eval. ROADMAP's "DEV Base Skills pass their eval" is not attempted. They are checked only by the usual `test/skills/` rules.
- **The reviewer is a model.** The CLI checks that findings cite real IDs and routes them; it cannot check that the reviewer looked, or that it was right. **An agent can submit empty findings**, and `verify` checks that the Gates ran, not what they concluded.
- **Gate results and phase file lists are agent-written.** They show that an honest agent followed the protocol. They can only make `verify` fail, never pass a trusted rule. `trace`'s code links are what the agent reported.
- **`planApproval` and `extraChecks` cannot be recorded yet.** No CLI command writes a `plan-approval` or an extra-check Gate result. With either set in the trusted config, `verify` reports `verify/gate-missing` until a command can record them. Both are off by default, so a default install is not affected. Do not hand-edit `state/dev.yaml` to get past it.
- **Deleting an Escalation file in the head hides it from `verify`.** `verify` reads Escalations from the head, and Escalations live on `dev/<feature>`, not on the base. A DEV who deletes the file also deletes the record. Same family as "Gate results are agent-written".
- **A symlink in the head into the Tester folder is not seen by `verify`.** Git lists the link's own path, not its target, and a link is not a write into the folder. The Tester files themselves stay unchanged. The hook still blocks an edit made through such a link.
- **The hook is Tier 2.** It sees only `Edit`, `Write`, `MultiEdit` and `NotebookEdit`, only in Claude Code, not shell writes, and it fails open on input it cannot parse. The field names the hook reads for `MultiEdit` and `NotebookEdit` are not confirmed against a live Claude Code (script part D checks them). Kiro, Codex and Antigravity get no hook in Phase 5. Where there is no subagent the reviewer is not a fresh context.
- **`verify` does not run Tester tests.** The CI template runs the command from a repository variable as a step. It runs the pull request's own code, so it runs last, after `verify` has reported. Real Tester tests arrive in Phase 6.
- **An edited copy of the CI workflow runs in its own pull request.** On `pull_request`, GitHub runs the workflow file of the PR itself, so a PR that edits `.github/workflows/continuum-verify.yml` runs its edited copy, which can skip the check. `verify/ci-changed` helps only while an unedited copy runs. The `.github/**` ruleset advice applies (see [`docs/setup/dev.md`](setup/dev.md#the-ci-template)).
- **Without CI, the merge is only as safe as the merger**, who runs `verify` by hand (as with Sign-off in Phase 4). Actions is off, so the CI template is inactive.
- **"Handed off" means "on the base branch", and the Readiness Gate is checked again.** `dev start` and `verify` recompute the Readiness Gate, but not Contract Ready: they do not re-fetch Sign-off evidence, which only `ready` and `handoff plan` check. With CI off, nothing but the person who merges enforces that check on the BA's pull request. `tester start` does not check the Readiness Gate.
- **The PR author is the Role check.** A Tester's commit pushed into a DEV's pull request counts as the DEV's. A DEV using a Tester's account is not detected.
- **DEV work is keyed on the branch name** `dev/<feature>`. Code on any other branch outside `exemptPaths` fails `verify/no-feature`.
- **Jira mirroring of Escalations is optional.** It runs in the DEV's host through mcp-atlassian and is never authoritative. Data Center first, Cloud later, as in Phase 4 (see [Known limits of the Review Surface](#known-limits-of-the-review-surface)).
- **The Kiro DEV host text was not run live.** `hosts/kiro/continuum-dev/references/host.md` is unverified: there is no Kiro run in Phase 5.
- **The reviewer being unable to edit is checked only in its file.** The agent file lists `tools: Read, Grep, Glob`; a live session (script part D) confirms the subagent really cannot write.

## Tester Workflow

**Status: Phase 6.** The commands (`continuum tester ...`, `hook pre-read`), the Tester skills and the Claude Code wiring exist. Nothing here is proven live until `docs/validation/phase6-manual-check.md` is filled. Decision: [ADR-0010](adr/0010-the-tester-designs-from-the-contract-alone.md). Setup: [setup/tester.md](setup/tester.md).

**Branch.** Tester work for a feature is done on the branch `tester/<feature>`, in its own pull request. `verify` keys on that name. `dev/<feature>` and `ba/<feature>` are unchanged.

**Tester Steps** (`state/tester.yaml`, `role: Tester`, `workflow: tester`). The Steps are `design`, `automate`, `verify` and `done`. A Tester state whose `currentStep` is anything else is `state/unknown-step` (invalid), the same `check` rule as for the BA and DEV Steps.

| From | To |
|---|---|
| (no state) | `design`, only through `continuum tester start` |
| `design` | `automate` |
| `automate` | `design` (the Tester revises cases), `verify` |
| `verify` | `verify` (a re-run), `design` (a Contract Change flagged cases), `done` |
| `done` | `verify` (a new DEV push) |

- **`design`.** The Test Design Slot (Base Skill `continuum-test-design`) writes a Test Spec draft from the Contract Version and its Decisions only; `tester spec` records `test-spec.yaml` after the **Test Spec readiness** check (`test-spec/*`): every AC covered, every case's ACs exist, the spec names the Tester's Contract Version.
- **`automate`.** The Automate Slot (Base Skill `continuum-test-automate`) writes tests under the Tester folder for each `automated: true` case. The **automation link** (`test-spec/*`): every automated case is named by a test file, no unknown `TC-` ID, no LLM SDK import. A missing locator or entry point is an Escalation to DEV (`tester escalate`).
- **`verify`.** The Tester runs the cases against the DEV's branch; `tester results` records a TestRun, Defects and companion Escalations (`results/*`).
- **`done`.** No open Defect owned by the Tester remains and the last run has no `failed` result.

**Git plans.** `tester start` returns a sync plan (`kind: tester-sync`): fetch, switch to or create `tester/<feature>` from `origin/HEAD`, merge `origin/HEAD`, the same steps as the DEV sync plan. `tester spec`, `tester results` and `tester escalate` return a Tester PR plan (`kind: tester-pr`): switch to `tester/<feature>`, stage, commit, push, open the pull request, and one `jira.issue.upsert` op (`ifFails: continue`) per new Defect and Escalation. The PR plan stages only the feature's `test-spec.yaml`, `state/tester.yaml`, `test-runs/`, `defects/` and `escalations/` files and files inside the Tester folder; any other path makes the plan refuse (`plan/unsafe-argument`). Free text travels only in the message files the CLI writes itself.

**Tester Slots.** `test-design` and `automate`, bindable in `config.slots` (see [Config](#config)).

**Who is a Tester.** The GitHub logins in `dev.testerTests.testers` of the trusted config, checked against the pull request author.

**Case ↔ test link.** A Tester test file names a case when its text holds the exact token `TC-NNN` (`TC-0010` does not name `TC-001`). A file can name a case without testing it (known limit).

**Tester-owned paths.** The Tester folder (`dev.testerTests.dir`, default `tests/continuum/`) and, in each feature folder, `test-spec.yaml`, `test-runs/` and `defects/`. Only a pull request authored by a trusted Tester may change them (`verify/tester-test-edited`, widened in Phase 6); a pull request from `tester/<feature>` may change only these paths of that feature, its `state/tester.yaml` and Tester-raised Escalations (`verify/tester-scope`), the same set the Tester PR plan stages.

**Tester-raised Escalations.** No schema change: `raisedBy: Tester`, `origin.gate: locator` (a missing locator, `ownerRole: DEV`) or `test-run` (the companion of a `requirement-gap` Defect, `ownerRole: BA`). The `tester escalate --input` draft holds only `question` (at most 4000 characters) and `relatesTo` (1 to 50 AC IDs of the Tester's Contract Version), strict; the command sets every other field. `tester escalate --close` closes only an open Tester-raised Escalation.

**Defect routing.** By classification, through `defectOwner`: `code-fault` to DEV, `requirement-gap` to BA (with a companion Escalation answered through the Phase 5 path), `wrong-test` to Tester. Only a later passing run closes a Defect. Known limits: a passing case closes an open Defect of its case whatever Contract Version the Defect was filed on; `verify/defect-open` counts a Defect against the DEV's Contract Version by its AC (a Defect on an AC that version has counts, whatever version it was filed on), and a head with no DEV state, or one naming a version not on the base, sees every open blocking Defect; `verify` on a `tester/` pull request checks the head Test Spec against the base copy of its own Contract Version, not the latest one (`tester results` refuses a stale spec locally, `results/stale-spec`).

## Known limits of the Tester Workflow

Accepted by the founder on 2026-12-01 for the first release. Each is a limit of what Phase 6 checks, not a bug to be fixed in Phase 6. Nothing here is proven live until `docs/validation/phase6-manual-check.md` is filled.

- **The CLI cannot prove the Tester worked blind.** It does not know what the agent read. The skill asks; the Claude Code read hook helps (`Read`, `Grep`, `Glob`, `NotebookRead`) and fails open; `Bash` reads are not caught; paths outside the repo are allowed, and so are the installed skills under `.claude/skills/`; Kiro gets the text only. A Test Spec copied from code looks the same as one designed blind. The hook also blocks a DEV's source reads in the same checkout, so the Tester works in a separate clone (`hosts/claude-code/continuum-tester/references/host.md`).
- **The model-judged check is a heuristic.** `test-spec/model-judged` sees only imports of the listed LLM SDKs. A test that calls a model over HTTP is not caught.
- **The case link is a text token.** A `TC-NNN` token in a comment still links the case. A file can name a case without testing it.
- **An AC moved between Requirements is not flagged.** `tester status` compares AC rows, and the row does not hold its parent, so a move under the same ID shows no change.
- **Defects and closure.** A passing case closes an open Defect of its case whatever Contract Version it was filed on. `verify/defect-open` counts a Defect against the DEV's version by its AC, and a head with no DEV state sees every open blocking Defect. A Tester pull request may merge a Test Spec on an older Contract Version (`tester results` refuses it locally). A Tester pull request may close a BA-owned companion Escalation of a requirement gap. `tester results` can leave Defect files behind if an ID clash stops the run (exit 3; a rerun is safe).
- **Results are Tester-reported.** The CLI parses no runner output. Outcomes and classifications come from the Tester's agent and the person; they route work and never pass a DEV rule. A wrong classification lands a Defect with the wrong Role until a person moves it. A case with several ACs files its Defect against the first one.
- **Black-box needs a public surface.** When none exists the skill asks for one by Escalation to DEV; what counts as public is the Tester's judgment.
- **Git timing.** The DEV skill merges `origin/HEAD` before each Phase Gate with phase code uncommitted, and stops if git refuses. The Tester learns the DEV has finished from an `OPEN` pull request on `dev/<feature>`. A requirement-gap Escalation is read from `origin/tester/<feature>` until the Tester pull request is merged. Tester tests reach the DEV only on that sync.
- **`verify` runs no tests,** and no passing Tester run is required to merge a DEV pull request; only open `code-fault` and `requirement-gap` Defects block it. With CI off, the merger runs the Tester tests by hand ([setup/tester.md](setup/tester.md)).
- **The pull request author is the Role check** (as in Phase 5).
- **No Evals.** `continuum-tester`, `continuum-test-design`, `continuum-test-automate` and the classification guide have no Eval; "pass their eval" is not attempted.
- **The Kiro Tester host text was not run live.** It has no hook.
- **Jira mirroring is optional** and runs in the host through mcp-atlassian.
- **Phase 5 known limits still apply.**

## `continuum verify` inputs

`verify` is read-only and runs no git and no tests. Every input is a file or a value:

| Option | Source (CI or the merger) | Trusted? |
|---|---|---|
| `--base-dir <dir>` | a checkout of the base commit (`git worktree add --detach`) | yes |
| `--trusted-config <file>` | `<base-dir>/.continuum/config.yaml` | yes |
| `--changed-files <file>` | `git diff --no-renames --name-status <base>...<head>` | yes, when CI or the merger produced it |
| `--branch <name>` | the pull request's head branch | from the forge |
| `--pr-author <login>` | the pull request author's GitHub login | from the forge |
| the repo root (current folder) | the pull request head | **no**: read as data only |

The Tester list, exempt paths, extra checks, plan approval, the tie-breaker and the handed-off Contract Version are read only from the trusted inputs. Files written in the head (Gate results, Escalation states, the plan) can only make a rule fail, never pass a trusted one. With CI off, the person who merges runs `verify` by hand with the same inputs.

How `verify` reads them:

- **Trees.** The base dir and the head are each read once, every file without following a link. A symlink at the base dir itself or anywhere under either tree's `.continuum/`, or any file there that does not load, stops `verify` with exit 2 before any rule runs; the finding's file is prefixed `base:` or `head:`. Only `config.yaml` and the folder of the feature the branch names are loaded.
- **Changed paths.** Parsed as `handoff plan` does: a plain line is one path; a `--name-status` line is a status and one path, or both paths of a rename or copy. A git-quoted path (`"tests/\303\244.ts"`) is unquoted first. The Tester folder test ignores letter case and reads `\` as `/`; an exempt prefix matches byte for byte and never a path with `.`, `..`, an empty segment or a backslash.
- **Code.** A changed path outside `.continuum/` and outside the trusted `exemptPaths` is code. `verify/no-feature` and `verify/gate-loosened` apply only to a pull request with code.
- **The feature.** `--branch dev/<feature>` names it; it must have a folder on the base branch. When it has none, a pull request that changes a path under `.continuum/features/<feature>/` fails `verify/not-handed-off` (letter case is ignored), and code still fails `verify/no-feature`; the other DEV rules (`stale-contract`, `readiness-failed`, `escalation-open`, `plan-uncovered`, `gate-missing`) run only when the folder is on the base. The DEV's Contract Version is `contractVersion` in the head's `state/dev.yaml`; its file must be byte-identical in the base and the head, and coverage is checked against the base copy. An Escalation that is not `open` counts as answered only when its `resolvedBy` Decision is on the base branch and names it in `answers`. The DEV rules also include `defect-open`. A Tester-raised Escalation is read from the base only: it is settled when its base copy is `closed` or a base Decision answers it.
- **A Tester pull request.** `--branch tester/<feature>` runs `tester-scope`, `test-spec-not-ready` and `ci-changed` instead of the DEV rules. Allowed paths match byte for byte: a case or unicode variant, `.`, `..`, an empty segment or a backslash is out of scope. The Test Spec is checked against the base copy of its Contract Version, and the Tester test files are read from the head under the trusted folder, never through a symlink.
- **Gate names.** A Phase Gate is a `phase-review` result for the phase; plan approval is a `plan-approval` result; an extra check is a result named after the skill. Only results for the DEV's Contract Version count, and for each the last result must be `passed`.

`--json` data: `{ feature, changedPaths, passed }` (`feature` is `null` when the branch names no feature on the base branch); `errors` holds the findings, each of kind `gate`.

## Rule codes

Every finding and every command error carries a stable rule code `<group>/<name>`. Findings of kind `invalid` mean the files are malformed or inconsistent, and `check` exits 2. Findings of kind `gate` mean the files are valid but the Readiness Gate fails, and `check` exits 1. Usage and internal errors have no kind. `test/docs/formats.test.ts` fails when a rule code used in `src/` is missing here.

### Integrity: files and structure

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `yaml/syntax` | invalid | The file is not valid YAML, holds more than one document, or has an alias with no anchor | Fix the YAML at the reported line and column |
| `yaml/duplicate-key` | invalid | A map has the same key twice, also after NFC normalisation | Remove or rename one of the keys |
| `yaml/unsafe` | invalid | A custom tag, too many aliases, a self-referencing alias, nesting deeper than 64 levels, a non-finite number or an unsafe integer | Write plain data: no tags, few aliases, quote very large numbers |
| `schema/invalid` | invalid | The value does not match its format: unknown key, missing key, bad enum, bad ID, empty text, unsupported `schemaVersion` | Correct the value at the reported path (see [Formats](#formats)) |
| `file/missing` | invalid | A required file (`config.yaml`, a feature's `contract.yaml`) does not exist | Create it, for example with `continuum init` |
| `file/unreadable` | invalid | A file or folder exists but cannot be read | Fix its permissions |
| `file/ignored` | invalid | A symlink, or a YAML-like file not ending in `.yaml` | Replace the symlink with a real file; rename the file to `.yaml` |
| `integrity/duplicate-id` | invalid | An item ID is used twice in one Contract | Give the second item the next free ID |
| `integrity/id-prefix` | invalid | An AC or Field ID does not start with its Requirement's ID | Renumber it as `REQ-NNN.AC-NN` or `REQ-NNN.FLD-NN` under its Requirement |
| `integrity/feature-id` | invalid | `feature.id` differs from the feature folder name | Make them equal |
| `integrity/feature-folder-name` | invalid | The feature folder name is not a valid feature ID | Rename the folder to a kebab-case slug |
| `integrity/file-name` | invalid | A Decision, Escalation, Defect, TestRun or Workflow state file is not named after its content (`<id>.yaml`, `<role>.yaml`) | Rename the file |
| `integrity/wrong-feature` | invalid | A file's `feature` differs from the folder it is stored in | Move the file or correct `feature` |
| `integrity/item-id-date` | invalid | The date in a `DEC`/`ESC`/`DEF`/`RUN` ID does not exist (for example 20260231) | Use the real UTC date the item was created |
| `integrity/dangling-reference` | invalid | `relatesTo`, `resolvedBy`, `resolves`, `acId` or `acs` names an item or Decision that does not exist; or a TestRun's `defect` or `escalation` is not in the feature, or its `case` is not in the Test Spec it ran on | Correct the ID, or add the missing item or Decision |

### Version: Contract Versions, Sign-off records and review files

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `version/file-name` | invalid | `versions/vN.yaml` holds a different `version` | Restore the file as published; never rename versions |
| `version/hash-mismatch` | invalid | A version's recomputed hash differs from its `contentHash`: it was edited after publishing | Restore it from git history; publish edits as a new version |
| `version/chain` | invalid | `previous` is wrong: not `null` on v1, does not name v(N-1), or carries a hash v(N-1) no longer has | Restore the replaced version from git history |
| `version/gap` | invalid | Versions do not run from v1 with no gaps | Restore the missing version files |
| `version/decision-missing` | invalid | A Decision listed in a published version was deleted | Restore it; Decisions are never deleted |
| `version/decision-changed` | invalid | A Decision was edited after a version listed it | Restore it and record a new Decision instead |
| `signoff/file-name` | invalid | A Sign-off record is not named `<reviewerId>--<contractVersion>.yaml` | Rename the file |
| `signoff/unknown-version` | invalid | A Sign-off record names a version that does not exist | Correct `contractVersion` or remove the record |
| `signoff/hash-mismatch` | invalid | A Sign-off record's `contentHash` is not the hash of the version it names | Record the Sign-off against the right version and hash |
| `review/unknown-version` | invalid | The review state, or a ledger comment's `onVersion`, names a Contract Version with no `versions/` file | Restore the version, or correct the entry through `continuum review` |
| `review/page-version-order` | invalid | A review state publication is on a page version not above the one recorded before it: page versions must rise strictly | Restore `state/review.yaml` from git history; `review record` keeps them in order |
| `review/hash-mismatch` | invalid | A review state publication's `contentHash` is not the hash of the version it names | Restore `state/review.yaml` from git history; never edit it by hand |
| `review/duplicate-ref` | invalid | Two ledger comments have the same `ref` | Restore `review/comments.yaml` from git history; refs are never reused |
| `review/duplicate-comment` | invalid | One Confluence comment has two ledger entries | Restore `review/comments.yaml` from git history |
| `review/dangling-reference` | invalid | A ledger comment's `parent` is not in the ledger, or its `resolution` names no Decision or Open Question of the feature | Correct the resolution with `continuum review map`, or add the missing Decision |
| `review/page-changed` | invalid | `review record` was given another page than the feature's recorded `pageId` | Record the result of the feature's own page; a feature has one Review Surface page |
| `review/publisher-changed` | invalid | `review record` was given another `publishedBy` than the recorded one | Publish as the recorded publisher (`review publish --as`) |
| `review/page-version-regressed` | invalid | `review record` was given a page version not above the last recorded one, for another Contract Version or page version | Read the page's current version (`page.version`) and record that |
| `review/comments-truncated` | invalid | `review pull` was given an input marked `truncated`: the tool capped the read, so the comment list is incomplete | Page through the comments, or paste them (the paste fallback), and pull again |
| `review/comment-map-invalid` | invalid | `review map` was given a line that is not a comment map line, or names a comment ref, Decision or Open Question that does not exist; nothing was written | Correct the line, or print the map again with the resolve-review skill |
| `state/unknown-step` | invalid | A BA state's `currentStep` is not one of `elicit`, `decompose`, `publish`, `resolve-review`, `update`, or a DEV state's is not one of `plan`, `implement`, `escalated`, `finish`, or a Tester state's is not one of `design`, `automate`, `verify`, `done` | Set it with `continuum step` (BA) or the `continuum dev` commands (DEV); never edit state by hand |
| `publish/conflict` | none (exit 3) | Another `publish` wrote the same version number at the same moment | Run `publish` again |

### Classification

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `classification/unknown-version` | invalid | `classification.from` or `.to` names a version with no `versions/` file | Name published versions only |
| `classification/item-not-in-diff` | invalid | `classification.items` names an item that does not differ between the two versions | List only items `diff` reports for that pair |
| `classification/same-time` | invalid | Two classification Decisions with the same `createdAt` list the same item for the same pair, so neither can be ordered | Give one of them a different `createdAt` |
| `classification/ai-inferred` | gate | A classification Decision is `ai-inferred`, so it has no effect | Have the BA confirm it (`provenance: confirmed`) |

### Decision

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `decision/created-at-date` | invalid | `createdAt` is not a real date, or not on the UTC day in the Decision's ID | Use the real creation time, on the ID's day |

### Gate: the Readiness Gate

The Readiness Gate checks form, not meaning. It runs only on a feature whose files have no `invalid` finding, and reports one finding per failing item, with the item ID. The message starts with the item ID.

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `gate/ears-parts` | gate | An AC lacks a part its pattern needs, or uses a part its pattern does not | Fill or remove parts as in [EARS parts per pattern](#ears-parts-per-pattern), or change the pattern |
| `gate/requirement-coverage` | gate | The Contract has no Requirement, or a Requirement lacks an AC, `priority`, `independentTest` or (for a story) `who`/`what`/`why` | Add what the message lists |
| `gate/field-complete` | gate | A Field lacks one of `type`, `mandatory`, `limits`, `format`, `default`, has `limits: {}`, or has a limit that does not fit its type | Describe the attribute, or write `none` |
| `gate/message-refs` | gate | An AC refers to a Message that does not exist, no AC refers to a Message, or a Message lacks the keys its kind needs | Add or correct the Message, link it from an AC, or remove it |
| `gate/open-questions` | gate | An Open Question is unresolved, or its `resolvedBy` Decision is missing, does not list it in `resolves`, is `ai-inferred`, or (for `reviewer-conflict`) names no `decidedBy` | Record a confirmed Decision that resolves it and set `resolvedBy` |
| `gate/provenance` | gate | A Requirement, Field, AC or Message is still `ai-inferred` | Have the BA confirm it (`provenance: confirmed`) |
| `gate/tie-breaker` | gate | `tieBreaker` is set in the Config and a `reviewer-conflict` is resolved by a Decision whose `decidedBy` is not that reviewer (ID or name) | Have the tie-breaker record the Decision |

### Gate: the Phase Gate (Phase 5)

`gate record` refusals. A refused input writes nothing.

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `gate/unknown-id` | invalid | A finding's `relatesTo` names an ID that is not in the DEV's Contract Version or its Decisions; the whole input is refused | Cite only IDs from the gate brief |
| `gate/tests-not-run` | invalid | `testsPassed: not-run` while the Tester tests folder holds tests | Run the Tester tests and record their result |

### DEV: Workflow commands (Phase 5)

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `dev/no-version` | 3 | `dev start` on a feature with no published Contract Version on the base branch | Wait for the BA's handoff, then sync |
| `dev/readiness-failed` | 1 | `dev start` on a feature whose latest Contract Version fails the Readiness Gate, or `dev resume` when the newer version it would move to does, recomputed from its snapshot; nothing was written | Wait until the BA publishes a version that passes the Readiness Gate and it is merged to the base branch, then sync and run the command again |
| `dev/no-state` | 3 | `dev plan` or `dev resume` on a feature with no `state/dev.yaml`; or `trace` when `state/dev.yaml` names no published version | Run `continuum dev start` first |
| `dev/wrong-step` | 3 | `dev plan` while the Workflow is not at `plan`, or `dev resume` with `--synced` (or no `origin` remote) and nothing to resume: not at `escalated`, no newer Contract Version that is a Change, and not at `finish` with an open `code-fault` Defect (with one, `dev resume` moves `finish → implement` at the plan phase that completes the Defect's AC) | Check the Step with `continuum dev start <feature>` |
| `dev/ac-uncovered` | 1 | An AC of the Contract Version is in no phase of the plan | Add the AC to a phase |
| `dev/ac-unknown` | 1 | A phase names an AC the Contract Version does not have | Remove it or correct the ID |
| `dev/phase-empty` | 1 | A phase lists no AC | Give it an AC or remove it |
| `dev/phase-duplicate` | 1 | A phase ID, or an AC, is listed twice | List each phase and each AC once |
| `dev/escalation-unanswered` | 1 | `dev resume` found an open Escalation with no Decision that names it in `answers`; nothing was written | Wait for the BA's answer to reach the base branch, then sync |

### Escalation: answers (Phase 5)

`escalation answer <feature> <ESC-id> --input <file|->` writes one Decision with `answers: [<ESC-id>]` and prints the BA git plan (branch `ba/<feature>`). It applies the `decision add` draft rules, so a draft that makes the feature invalid is refused with those rule codes (exit 2). It has no codes of its own: a malformed Escalation ID, or a draft whose `answers` names another Escalation, is `usage/invalid-arguments` (exit 3).

### Verify: the pull request check (Phase 5)

See [`continuum verify` inputs](#continuum-verify-inputs). `verify` exits 0 only with no finding.

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `verify/no-feature` | 1 | A changed path is outside `.continuum/` and outside the trusted `dev.exemptPaths`, and the branch is not `dev/<feature>` for an existing feature | Work on `dev/<feature>`, or add the path prefix to `exemptPaths` in its own pull request |
| `verify/not-handed-off` | 1 | `state/dev.yaml` names no Contract Version, or one that is not in the base, or whose file differs from the base copy; or the branch is `dev/<feature>`, the base has no such feature, and the pull request changes a path under `.continuum/features/<feature>/` | Get the BA's pull request merged to the base branch, then start from a version there |
| `verify/readiness-failed` | 1 | On a `dev/<feature>` pull request, neither the DEV's Contract Version nor the newest one on the base passes the Readiness Gate, recomputed from the base's versions and Decisions with the trusted config's `tieBreaker` (the recorded `readiness` is never read) | The BA publishes a version that passes the Readiness Gate and gets it merged to the base branch; then sync |
| `verify/stale-contract` | 1 | The base has a newer Contract Version whose diff from the DEV's version is a Change (default table only) | Run `continuum dev resume` (its sync plan, then `--synced`), re-plan on the new version and pass its Gates |
| `verify/escalation-open` | 1 | An Escalation is `open`, or `answered` without a `resolvedBy` Decision on the base branch that names it in `answers`; or a Tester-raised Escalation on the base is neither `closed` there nor answered by a base Decision (its head copy is not read) | Get the answer, then `continuum dev resume` |
| `verify/plan-uncovered` | 1 | `dev/plan.yaml` fails plan coverage against the DEV's Contract Version | Fix the plan with `continuum dev plan` |
| `verify/gate-missing` | 1 | The DEV state is not at `finish`, a phase has no `passed` Phase Gate after its last `failed` one, a trusted `extraChecks` entry has no `passed` result, or plan approval is on and has no result | Run the missing Gates |
| `verify/gate-loosened` | 1 | Compared with the trusted config, the head config turns `planApproval` off, removes an `extraChecks` entry or a Tester, or changes `testerTests.dir` or `exemptPaths` | Change `dev` config in its own pull request |
| `verify/tester-test-edited` | 1 | A changed path is Tester-owned (the Tester tests folder, or any feature's `test-spec.yaml`, `test-runs/` or `defects/`) and the pull request author is not a trusted Tester | Leave Tester tests to the Tester; raise a `test-dispute` |
| `verify/ci-changed` | 1 | A changed path is `.github/workflows/continuum-*.yml` or under `.github/continuum/` | Change the CI files in their own pull request |
| `verify/tester-scope` | 1 | A pull request from `tester/<feature>` has an author who is not a trusted Tester, or changes a path that is not Tester-owned for that feature, its `state/tester.yaml` or a Tester-raised Escalation | Keep Tester pull requests to Tester-owned paths |
| `verify/test-spec-not-ready` | 1 | On a `tester/` pull request, the head's Test Spec fails readiness against the base copy of its Contract Version, or the automation link against the head's Tester test files (each message starts with its `test-spec/*` code) | Fix the Test Spec or the tests |
| `verify/defect-open` | 1 | A `dev/<feature>` pull request while the base holds an open `code-fault` or `requirement-gap` Defect of the feature on an AC of the DEV's Contract Version (Defects in the head are never read) | Fix the fault and ask the Tester to re-run, or wait for the BA's answer |
| `verify/handoff-scope` | 1 | A pull request from `ba/<feature>` touches a path outside `.continuum/` | Keep BA pull requests to `.continuum/` |

### Tester: Workflow commands (Phase 6)

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `tester/no-state` | 3 | A `tester` command that needs `state/tester.yaml` found none | Run `continuum tester start` first |
| `tester/illegal-transition` | 3 | `tester step`, `tester spec` or `tester results` asked for a move the Tester Step table does not allow | Check the Step with `continuum status <feature>` |
| `tester/no-version` | 3 | `tester start` on a feature with no published Contract Version on the base branch | Wait for the BA's handoff, then sync |

### Test Spec: readiness and automation link (Phase 6)

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `test-spec/ac-uncovered` | 1 | An AC of the Tester's Contract Version is listed by no case | Add a case for it |
| `test-spec/unknown-ac` | 1 | A case lists an AC the Contract Version does not have | Remove it or correct the ID |
| `test-spec/wrong-version` | 1 | The draft's `contractVersion` is not the Tester's Contract Version | Design against the version `tester status` names |
| `test-spec/unreviewed-change` | 1 | The draft moves to a newer Contract Version without naming every flagged case in `--reviewed` | Review each flagged case and name it |
| `test-spec/automated-missing` | 1 | An `automated: true` case is named by no file under the Tester folder | Write its test, with the case ID in its name |
| `test-spec/test-unknown-case` | 1 | A Tester test file names a `TC-` ID that is not in the Test Spec | Correct the ID or add the case |
| `test-spec/model-judged` | 1 | A Tester test file imports a known LLM SDK. **Heuristic:** only imports of the packages listed in `src/gate/rules/test-spec-readiness.ts` (JS/TS `import`/`require`, Python `import`/`from`) are seen, comments are ignored; a model called over HTTP, through a wrapper or an unlisted SDK is not caught | Assert deterministically; no model in a gating test |
| `test-spec/tests-unreadable` | 1 | A path under the Tester folder was not read: a symlink (the folder, a parent, a subfolder or a file), a file over 1 MiB, a file that is not UTF-8 text, or a folder with more than 500 files | Replace the link with a plain file, split or remove the file |

### Results: recording a Verify run (Phase 6)

`tester results` refusals (exit 3, as the command's help says). A refused input writes nothing.

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `results/case-missing` | 3 | A case of the Test Spec has no result | Report every case once |
| `results/case-unknown` | 3 | A result names a case that is not in the Test Spec, or a case twice | Report only the spec's cases, once each |
| `results/defect-mismatch` | 3 | A `failed` result has no `defect`, or another outcome has one | Describe the failure on `failed` results only |
| `results/blocked-no-escalation` | 3 | A `blocked` result names no open Tester-raised Escalation of the feature | Raise it with `continuum tester escalate` first |
| `results/wrong-target` | 3 | The target branch is not `dev/<feature>` of this feature | Run against the DEV's branch |
| `results/stale-spec` | 3 | The recorded Test Spec is not on the latest Contract Version of the branch | Review the flagged cases (`tester status`) and record the spec again with `tester spec` |

### Hook: the Tester-test guard (Phase 5)

`hook pre-edit` codes. The path check (`src/gate/tester-paths.ts`) is pure: it ignores letter case, resolves `.` and `..`, and treats the folder itself, with or without a trailing slash, as protected. A path that resolves outside the repo is not protected. Symlinks are checked by the command, not by the path check: `hook pre-edit` refuses (exit 2) a path with a symlink at any level under the repo root, turns `\` into `/`, reads at most 1 MiB of stdin, and on unparseable input exits 0 with a warning on stderr (verify is the authoritative check). It reads `tool_input.file_path`, `notebook_path` and the other plausible path fields; an edit tool with none is warned about and allowed.

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `hook/tester-test-protected` | 2 | An edit tool's path is inside the protected Tester tests folder (`dev.testerTests.dir`, default `tests/continuum/`) or a feature's `test-spec.yaml`, `test-runs/` or `defects/` | Leave Tester tests and artifacts to the Tester; raise a `test-dispute` |
| `hook/read-outside` | 2 | On a Tester's machine, a `Read`, `Grep`, `Glob` or `NotebookRead` path is outside `.continuum/`, the Tester folder, `.claude/skills/` (the installed skills) and top-level repo files, or a `Grep`/`Glob` has no path | Read only the Contract and the Tester's own files; ask DEV by Escalation |

### Trace (Phase 5)

`trace` codes. The trace core (`src/diff/trace.ts`) reads test cases only from the Test Spec; with no Test Spec the test cases show as `none yet` and no `no test case` gap is listed. A phase's files are those of its last `passed` Phase Gate result. 
| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `trace/unknown-id` | 1 | The Requirement or AC ID given to `trace` is not in the traced Contract Version | Use an ID from the Contract |

### Ready: Sign-off evidence

`continuum ready <feature> [v<N>] --evidence <dir> [--trusted-config <file>] [--json]` checks each Required Reviewer's Sign-off on the raw Confluence Data Center REST responses fetched by CI or by the DEV (never by the BA's agent), saved in `<dir>` as they came: `page.json` (`GET /rest/api/content/{pageId}?expand=history,version`), `comments.json` (`GET /rest/api/content/{pageId}/child/comment?expand=body.storage,version,history,…`) and `versions.json` (`GET /rest/api/content/{pageId}/version?limit=200`, every page version and who saved it). A Sign-off is verified only when a live, top-level footer comment on the bound page holds exactly the Sign-off line for that version and hash, is by the reviewer's `confluenceUser`, is not by a publisher, and was created while the page showed that Contract Version: after the page version that holds it, and before the next page version was saved. So an earlier version can be verified too, and Clarification-only inheritance works on verified Sign-offs. In `ready` (and so in `handoff plan`) that inheritance uses the default classification table only: a classification Decision is a file on the pull request branch, so it never turns a Change into a Clarification there, and a Change always needs a fresh Sign-off. A downgrade confirmed on the Review Surface is not built yet. The latest publication of a version is the one with the highest page version, whatever the order of `publications`. These are reasons a version is not Contract Ready, not findings in repo files. MCP output is never evidence: it drops the author's username.

- **Publishers.** These accounts are publishers, and their comments never count: the page creator (`history.createdBy` in the fetched page), every account that saved any page version (`versions.json`), and the recorded `publishedBy`. The server, not the repo, names them. The version list must hold every page version from 1 to the current one, end with the fetched page version and start with the creator, or the evidence is refused. A `publishedBy` in `state/review.yaml` that is neither the creator nor the saver of the current page version refuses the evidence.
- **Trusted inputs come from the base branch.** The BA's agent writes the pull request branch, so `requiredReviewers`, `tieBreaker` and `review` are read only from `--trusted-config`: the base branch's `config.yaml`, which CI or the DEV reads with `git show <base>:.continuum/config.yaml`. When the branch's `config.yaml` has other values for those keys (compared as data, not as text), the version is not Ready and each changed key is a `ready/config-changed`. A reviewer-list change goes through its own pull request, merged by a DEV first. Without `--trusted-config` the result is advisory: it is never printed as "Ready to merge".
- **Output and exit.** Exit 0 when the version is Ready, 1 when it is not, 2 when an evidence file or the trusted config cannot be read or is invalid, 3 on a usage error (`usage/no-review-state`, `usage/unknown-version`, `usage/no-version`). `--json` data: `{ feature, version, ready, trusted, verified, reasons }`, where `verified` lists the reviewer IDs with a verified Sign-off of that version and `errors` holds each `ready/*` reason, a reviewer's prefixed with its ID.
- **Plain text only.** The line counts only as plain text. A comment whose body has styling (`style=`) or a Confluence macro or resource (`<ac:…>`, `<ri:…>`) never holds a Sign-off, because that markup can hide the line from a reader. Bold or italic around the line is fine.
- **A direct edit makes earlier Sign-offs stale.** The check measures a comment against the **latest** recorded page version of the Contract Version. When someone edits the page directly, the plan re-publishes it as a new page version, with the same Contract Version and hash. Every Sign-off posted before that re-publish then fails with `ready/evidence-stale`, and each Required Reviewer posts the line again. This is deliberate: a reviewer must have seen the page as it now stands.

| Code | Kind | Meaning | Fix |
|---|---|---|---|
| `ready/config-changed` | none | The pull request's `config.yaml` changes `requiredReviewers`, `tieBreaker` or `review` compared with the base branch's (`--trusted-config`) | Change those keys in their own pull request, merged by a DEV first |
| `ready/evidence-invalid` | none | The evidence is not raw DC REST JSON (for example mcp-atlassian output with no `history.createdBy.username`, or a file that is not JSON), is paged, lists a comment twice, has an incomplete version list, or does not fit `state/review.yaml` (another feature, a version never recorded as published, another page version, a `publishedBy` that is neither the page creator nor the saver of the page version) | Fetch both responses again with `curl`, in one page; publish the version again if the page was edited |
| `ready/evidence-wrong-page` | none | The page response, or a top-level comment, is for another page than the feature's `pageId` | Fetch the page bound to the feature |
| `ready/evidence-no-line` | none | No live top-level footer comment holds the exact Sign-off line for this version and hash (a line for another version or hash, an inline comment, a reply, a line edited away, or a line inside styling or a macro) | The reviewer posts the line shown on the page as a new footer comment |
| `ready/evidence-wrong-author` | none | The line is in a comment by, or last saved by, someone other than the reviewer's `confluenceUser` | The reviewer posts the line from their own account |
| `ready/evidence-publisher` | none | The line was posted by a publisher: the page creator, an account that saved any page version, or the recorded `publishedBy` | Another Required Reviewer signs off; a publisher cannot sign off their own version |
| `ready/evidence-stale` | none | The reviewer's comment is not newer than the latest page version that holds the Contract Version, for example after a direct edit was overwritten by a re-publish, or it was posted after the page moved on to a later page version | The reviewer signs off again on the current page |
| `ready/evidence-deleted` | none | The reviewer's comment holding the line is deleted or trashed: the Sign-off was withdrawn | The reviewer posts the line again if they still sign off |

### Handoff: plan and Jira record

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `handoff/not-ready` | 1 | The Contract Version is not Contract Ready on the trusted check (a missing Sign-off, a failing Gate, a changed reviewer list), so `handoff plan` prints no plan | Fix what the message lists, then run it again |
| `handoff/out-of-scope` | 1 | The pull request changes a file outside `.continuum/` (`--changed-files`) | Hand off only a pull request that touches `.continuum/` alone |
| `handoff/jira-issue-changed` | 3 | `jira record` was given another key than the one in `state/review.yaml` | Edit `state/review.yaml` by hand if the story really changed |

### Usage and internal errors

These are errors about the command, not findings in files. They carry no kind, file or position.

| Code | Exit | Meaning | Fix |
|---|---|---|---|
| `usage/invalid-arguments` | 3 | Unknown command or option, missing argument, or a bad choice | See `continuum <command> --help` |
| `usage/no-repo` | 3 | No `.continuum/` folder here or in any parent folder inside the git repository | Run `continuum init`, or run from inside the repo |
| `usage/continuum-not-a-directory` | 3 | `.continuum` exists but is not a folder | Remove or rename it |
| `usage/unknown-feature` | 3 | No folder `.continuum/features/<feature>/` | Check the feature ID |
| `usage/unknown-version` | 3 | `diff`, `export docx` or `ready` was given a version with no `versions/` file; or `trace` with no DEV state on a Test Spec that names an unpublished version | Name a published version or `draft` |
| `usage/no-version` | 3 | `diff` with no `from`, `trace` with no DEV state, or `export docx` or `ready`, on a feature with no published version | Run `publish` first, or name both sides |
| `usage/unsafe-path` | 3 | `publish` or `install` would write through a symlink or outside the repo | Replace the symlink with a real folder |
| `usage/not-built` | 3 | A Phase 5 or 6 command (`gate`, `verify`, `tester`, `hook pre-read`) is registered but its task has not filled it yet; nothing was read or written | Use a build that includes the command |
| `install/user-content` | 3 | `install` would replace a skill file you changed or that has no manifest entry, or `AGENTS.md` has malformed Continuum markers; nothing was written | Move or restore the listed files, or fix the markers, then run `install` again |
| `step/illegal-transition` | 3 | `step` or `publish` would move the BA Step along a move the table does not allow; the message lists the legal targets | Move through the listed Steps first |
| `plan/unsafe-argument` | 3 | A git plan argument (the git dir path, a file path) has characters outside `[A-Za-z0-9._/@:=-]`, or a derived one starts with `-`; nothing was written and no plan was emitted | Move the repo or worktree to a path without spaces or special characters |
| `sync/merge-in-progress` | 3 | `start` or `step` found a merge in progress (`MERGE_HEAD` in the git dir); `data` lists the conflicted files (`outsideFeature: true` when any is outside the feature), carries a merge-abort or merge-finish `plan`, and always the merge-abort `abortPlan`; nothing was written | Resolve the markers and repeat the command, then run the merge-finish plan; or run the merge-abort plan |
| `plan/unsafe-path` | 3 | `.continuum/.work/` (D36) is a symlink, sits behind one, or is not a folder; or a work file in it (`.gitignore`, `commit-message.txt`, `pr-body.md`, `decision-draft.yaml`) is not a plain file; or git tracks a path under it; or, for `publish`, the git dir, `<git dir>/continuum` or a message file in it is a symlink or not a folder or plain file. or, for `review publish`, `.continuum/.work/review/` or `page-body.xhtml` is a symlink or not a folder or plain file. `start`, `step`, `dev start`, `tester start`, `publish`, `review publish`, and `decision add` or `review record` (for an `--input` inside it) wrote nothing and emitted no plan | Replace the symlink or file with a real folder or plain file; a DEV removes tracked files from git (`git rm --cached`) |
| `step/no-state` | 3 | `step` on a feature with no `state/ba.yaml` | Run `continuum start <feature>` |
| `decision/id-conflict` | 3 | `decision add` or `escalation answer` drew 8 Decision IDs in a row that already exist, or `gate record`, `tester results` or `tester escalate` drew 8 Escalation, Defect or TestRun IDs in a row that already exist | Run the command again |
| `usage/no-review-config` | 3 | `review publish` on a repo whose `config.yaml` has no `review` section | Add `review` (`edition`, `spaceKey`) to `config.yaml` |
| `usage/no-review-state` | 3 | `review pull`, `edits`, `map` or `ready` on a feature with no `state/review.yaml` | Publish for review and run `review record` first |
| `usage/no-ledger` | 3 | `review map` on a feature with no `review/comments.yaml` | Run `review pull` first |
| `usage/diff-too-large` | 3 | `review edits` was given two page texts that differ over too many lines to compare (2,000 lines each, after the common first and last lines are cut) | Compare the two page versions by hand in Confluence |
| `usage/unsafe-out` | 3 | `schema export --out` is outside the current folder or goes through a symlink | Choose a folder inside the current folder |
| `export/unsafe-path` | 3 | `export docx` would write through a symlink or outside the repo: `.continuum/.work/` or `.continuum/.work/export/` is a symlink or not a folder, or the target `<feature>-v<N>.docx` is not a plain file; nothing was written | Replace the symlink with a real folder or plain file |
| `internal/error` | 4 | A bug in continuum, not in your files | Report it with the command and its output |

`init` has no `--json`. It writes its refusals (an existing file, an invalid feature ID, a symlink) as text on stderr and exits 3.

## Exit codes and the `--json` envelope

| Code | Meaning |
|---|---|
| 0 | Success. For `check`: no problem found. `status` and `diff` exit 0 whatever the Gate or the classification says. `publish` also exits 0 when the draft equals the latest version and nothing is published |
| 1 | `check` only: the files are valid, but at least one `gate` finding exists |
| 2 | A file the command reads is invalid or was changed after publishing (an `invalid` finding). `publish`, `status` and `diff` refuse to run and list the findings. With a feature argument, a command reads only `config.yaml` and that feature's files, so a broken file in another feature does not stop it; without one (`check`, `status`), it reads every feature |
| 3 | Usage error or refusal: bad arguments, no `.continuum/`, unknown feature or version, a file `init` would overwrite, an unsafe path, a concurrent publish |
| 4 | Internal error |

**Text output.** Findings are written one per line as `file:line:col rule: message`, or `file rule: message` when there is no position. They are sorted by file, line, column, rule, item ID and message. Control and bidi characters from user files are shown escaped as `\u{XX}`. The output is byte-identical across runs.

**`--json`.** `check`, `publish`, `status` and `diff` accept `--json`. They then write exactly one envelope on stdout, also for exit codes 2, 3 and 4:

```json
{
  "ok": false,
  "data": { "features": ["password-reset"] },
  "errors": [
    {
      "rule": "gate/provenance",
      "kind": "gate",
      "itemId": "REQ-002",
      "file": ".continuum/features/password-reset/contract.yaml",
      "line": 44,
      "column": 5,
      "message": "REQ-002: still ai-inferred, needs BA confirmation"
    }
  ]
}
```

- Keys always appear in this order, and absent keys (`kind`, `itemId`, `file`, `line`, `column`) are left out. A usage or internal error has only `rule` and `message`, with `data: null`.
- `ok` is `true` only when the command succeeded with no errors. For `check`, any finding gives `ok: false`, so exit 1 and exit 2 both have `ok: false`.
- `data` per command:
  - `check`: `{ features: [<feature-id>, …] }`.
  - `start`: `{ feature, currentStep, written: [<path>, …], sync?, syncSkipped? }`. `currentStep` is `null` and `sync` holds the sync plan when nothing was written yet; `written` lists the files created, in order. `syncSkipped: "no-remote"` appears when the files were written without `--synced` because the repo has no `origin` remote.
  - `start` and `step` during a merge (exit 3, `ok: false`, `sync/merge-in-progress`): `{ feature, conflicts: [<path>, …], outsideFeature?: true, plan, abortPlan }`. `plan` is a merge-abort plan while `conflicts` is not empty, else a merge-finish plan; `abortPlan` is always the merge-abort plan.
  - `step`: `{ feature, from, to, gateResult?, sync?, syncSkipped? }`. `gateResult` appears when leaving `decompose`. `syncSkipped: "no-remote"` appears when `update` was entered without `--synced` because the repo has no `origin` remote; the Step did move. `sync` appears when entering `update` without `--synced`, and then **the Step did not move**: `to` names the requested Step, not the current one, and nothing was written. A skill reads `sync` before `to`: when `sync` is present it runs the plan and repeats the command with `--synced`.
  - `publish`: `{ feature, version, file, contentHash, readiness, plan }`, or `{ feature, version, unchanged: true, from?, to?, plan }` when nothing was published. `from` and `to` appear when the unchanged publish moved the BA Step (`to` is always `publish`). `plan` is the publish plan (see [Git plans](#git-plans)); its two message files are already written (`messageFiles.*.written: true`).
  - `status`: `{ language, features: [{ feature, latestVersion, contentHash, draft, newDecisions, gate: { latest, draft }, contractReady: { ready, reasons }, signoffsSeen, open: { openQuestions, escalations, defects }, steps: { BA, DEV, Tester }, contract? }] }`. `draft` is `unpublished`, `same` or `changed`. `newDecisions` lists, sorted, the IDs of the Decisions the latest version does not list; `[]` when nothing is published. A Decision alone makes the draft `changed`, because the version hash covers the Decisions; the text output then reads `same Contract as vN; 1 Decision not in a version (DEC-…)` (`N Decisions` for more than one) instead of `unpublished changes since vN`. `signoffsSeen` lists the reviewer IDs whose unverified `signoffs/*.yaml` (written by `review pull`) match the latest version and hash; the text output shows them as "Sign-off seen (to be confirmed at merge)". They never count for Contract Ready.
  - `diff`: `{ items: [{ itemId, change, aspects, outcome, decidedBy? }], overall }`. `change` is `added`, `removed` or `modified`; `outcome` is `change` or `clarification`; `overall` is `none`, `change` or `clarification`.
  - `decision add`: `{ feature, id, file, createdAt }`. `createdAt` has second precision, on the UTC day of `id`.
  - `slots`: `{ slots: [{ slot, skill, source }, …] }` in the order `elicit`, `decompose`, `resolve-review`. `source` is `team` (bound in `config.yaml`) or `base` (the Base Skill: `continuum-elicit`, `continuum-decompose`, `continuum-resolve-review`). Exit 2 when `config.yaml` is invalid.
  - `review publish`: `{ feature, version, bodyFile, plan }`, with `bodyFile` absolute. Exit 3 with `usage/no-review-config`, `usage/no-version`, `plan/unsafe-argument` or `plan/unsafe-path`.
  - `review record`: `{ feature, version, recorded, file, pageVersion }`, or `{ feature, version, recorded: false, plan }` when the result has no page version. Exit 2 with `review/page-changed`, `review/publisher-changed` or `review/page-version-regressed`; exit 3 with `usage/unknown-version` or `plan/unsafe-path`.
  - `review pull`: `{ feature, pageId, version, ledgerFile, comments, unresolved, signoffsSeen, signoffRecords }`. `unresolved` is the Slot Brief comment list, one `C1 (author, kind, on v1, REQ-001.AC-01): text` line each. Exit 2 with `review/page-changed` or `review/comments-truncated`; exit 3 with `usage/no-review-state` or `plan/unsafe-path`.
  - `review edits`: `{ feature, pageVersion, suggestions, added, ledgerFile }`. Exit 3 with `usage/diff-too-large`, `usage/invalid-arguments` or `usage/no-review-state`.
  - `review map`: `{ feature, changed, ledgerFile }`. Exit 2 with `review/comment-map-invalid`; exit 3 with `usage/no-ledger`.
  - `export docx`: `{ feature, version, file, bytes }`, with `file` repo-relative. Exit 2 when a file is invalid; exit 3 with `usage/unknown-feature`, `usage/unknown-version`, `usage/no-version` or `export/unsafe-path`.
  - `install claude-code` and `install kiro`: `{ written: [<path>, …], unchanged: [<path>, …] }`, repo-relative and sorted; `written` is empty on a repeat run. Exit 2 when `config.yaml` is invalid; exit 3 with `install/user-content` or `usage/unsafe-path`.
- `schema export` without `--out` always writes the schemas object itself, keyed by format name, with or without `--json`, so the output can be compared byte for byte. With `--out <dir>` and `--json` it writes `{ ok, data: { written: [<path>, …] }, errors }`.
- The envelope is pretty-printed with two spaces, ends with a newline, and escapes control and bidi characters.
