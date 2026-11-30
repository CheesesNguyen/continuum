# Phase 1 Plan: Protocol & CLI Core

**Status:** Approved at GATE 1 on 2026-11-29 (ecc `orch-pipeline`, size tier: large)
**Created:** 2026-11-29 by the `planner` agent; open questions at the end
**Requirements:** CTRT-01 … CTRT-11, CLI-01 · **Success criteria:** ROADMAP Phase 1, SC1–SC6
**Read with:** GLOSSARY.md, ADR-0005, ADR-0006

## Overview

Phase 1 builds the protocol formats as Zod 4 schemas (Contract, Decision, Escalation, Defect, Test Spec, Sign-off record, Workflow state, config) and a deterministic `continuum` CLI with `init`, `check`, `publish`, `status`, `diff` and `schema export`. Two real-document fixtures validate the schemas before any Workflow code depends on them. Tasks are thin vertical slices; each ends with a running test, and from Wave 3 most add a runnable CLI behaviour.

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Tasks in one wave can run in parallel unless a dependency is listed.

## Assumptions

- **Layout** — everything for a feature in one folder `.continuum/features/<feature-id>/`: `contract.yaml`, `versions/v<N>.yaml`, `decisions/DEC-<id>.yaml`, `escalations/ESC-<id>.yaml`, `defects/DEF-<id>.yaml`, `signoffs/<…>.yaml`, `test-spec.yaml` (schema only in Phase 1), `state/<role>.yaml`.
- **IDs:** feature = directory name (kebab-case, equals `feature.id`). Inside a Contract, sequential: `REQ-001`, `REQ-001.AC-02`, `REQ-001.FLD-03`, `MSG-012`, `OQ-004`, `SUP-002`. Decisions, Escalations, Defects: `DEC-YYYYMMDD-xxxx` (date + 4 random hex digits, time-sortable; duplicates caught by `check`).
- **Unresolved reviewer conflict** = Open Question with `kind: reviewer-conflict`, resolved only by a Decision naming `decidedBy`.
- **Provenance** per item (`stated | ai-inferred | confirmed`); if any part of a Requirement (e.g. its priority) was inferred, the whole Requirement is `ai-inferred` until confirmed.
- **Draft schema vs Gate:** the schema accepts an incomplete draft (EARS parts and Field attributes optional, non-empty when present); the Readiness Gate enforces completeness with item IDs.
- **Field "none"** is written as the literal `none`; a missing key means not yet described.
- **AC → Message links** are an explicit `messages: [MSG-003]` list, never parsed from text.
- **One package** (`src/` with lint-enforced boundaries); split into packages when skills and Adapters arrive in Phase 2.
- **CLI output:** diagnostics in English with stable rule codes; rendered ACs in the language from `config.yaml`.

## `src/` layout and boundaries

```
src/
  schemas/   Zod only: common, ears, field, message, contract, contract-version, decision,
             escalation, defect, test-spec, signoff, workflow-state, config, registry
  ids/       sequential-id parse/format/next; time-sortable id factory (injected clock + random)
  io/        yaml (safe parse/serialize), locate (Zod path -> line:col), layout, repo, atomic-write
  version/   canonical, hash, publish (pure), integrity
  gate/      report, integrity (dup IDs, prefixes, dangling refs), readiness,
             rules/{ears-parts, requirement-coverage, field-complete, message-refs, open-questions, provenance}
  diff/      diff (by ID), classify (default table), overrides (classification Decisions)
  ready/     contract-ready (pure; branded VerifiedSignoff type)
  render/    ears (vi/en), contract (text for status)
  cli/       main, context (cwd, clock, stdout), output (text + --json), exit-codes,
             commands/{init, check, publish, status, diff, schema-export}
test/        unit tests; fixtures/{synthetic, contracts}/
```

Import rules (ESLint `no-restricted-imports` per directory): `schemas/` imports only `zod` and other schemas; `ids/ version/ gate/ diff/ ready/ render/` are pure (no `node:fs`, `yaml`, `commander`, `io/`, `cli/`); `io/` never imports `gate/ diff/ cli/`; nothing imports `bun`, the `Bun` global, `fetch`, `node:http(s)` or `node:net`. No host-specific code.

Illustrative Contract shape (generic, not from the fixtures):

```yaml
schemaVersion: 1
feature: { id: password-reset, title: Password reset, summary: | ... }
requirements:
  - id: REQ-001
    kind: story                      # story | constraint
    story: { who: a registered user, what: reset my password by email, why: regain access }
    priority: P1                     # P1 | P2 | P3
    independentTest: Request a reset for a known account and log in with the new password
    provenance: confirmed
    fields:
      - { id: REQ-001.FLD-01, name: Email, type: text, mandatory: true,
          limits: { maxLength: 255 }, format: email address, default: none, provenance: stated }
    acceptanceCriteria:
      - { id: REQ-001.AC-01, pattern: unwanted, condition: the email matches no account,
          response: show MSG-001 and send no email, messages: [MSG-001], provenance: stated }
messages:
  - { id: MSG-001, kind: error, text: "...", provenance: stated }   # email adds to, cc, subject, body
supportingMaterial: [ { id: SUP-001, kind: link, title: Mockups, ref: "..." } ]
openQuestions: [ { id: OQ-001, kind: question, question: "...", relatesTo: [REQ-001], resolvedBy: null } ]
```

## Tasks

### Wave 0 — Foundation

**P1-01 Scaffold, tooling, CI, binary smoke** (M) — CLI-01
- `package.json` (ESM, node ≥ 22, zod `~4.6`, yaml, commander; dev: vitest 3, coverage-v8, eslint 9, prettier 3, typescript, tsx, ajv), strict `tsconfig.json` (`noUncheckedIndexedAccess`), flat `eslint.config.js` with boundary rules, `vitest.config.ts` (80% thresholds), `src/cli/main.ts` (version only), `scripts/build-binaries.ts`, `.github/workflows/ci.yml`.
- Tests first: `--version` prints the package version, exit 0; runtime `dependencies` equal an allowlist (guards against an LLM SDK).
- CI: lint, typecheck, test + coverage on Node 22; `bun build --compile` matrix (linux/darwin x64+arm64, windows x64; arm64 if Bun supports it); native-runner smoke, extended by later tasks.

### Wave 1 — Primitives (parallel)

**P1-02 Common primitives and ID scheme** (S) — CTRT-01, CTRT-04
- ID regexes per kind (AC/Field IDs carry their Requirement prefix); `nextSequentialId` = max + 1, gaps kept; deterministic `PREFIX-YYYYMMDD-xxxx` factory (injected clock + random); `schemaVersion` check.

**P1-03 YAML I/O with located errors** (M) — CTRT-01
- YAML 1.2 core schema, unique keys, low `maxAliasCount`, no custom tags. Errors as `file:line:col path: message`; Zod path → node line (or parent when key missing). Stable serialisation; atomic write.

**P1-04 Canonicalisation and content hash** (S) — CTRT-03
- `c14n-v1`: recursive key sort, array order kept; strings NFC, CRLF → LF, trailing whitespace stripped, outer blank lines trimmed; RFC 8785-style JSON; `sha256` via `node:crypto`.
- Tests: hash stable across key order, YAML style, comments, NFC/NFD, CRLF, trailing spaces; changes on any meaning change; golden hash.

### Wave 2 — Schema-first (P1-05 and P1-06 co-evolve; P1-07 once P1-05 has a draft)

**P1-05 Contract schema v1** (M) — CTRT-01, 02, 04, 11
- Strict objects; no transforms/refinements (cross-field rules live in `gate/`). AC: `pattern` enum + optional `trigger`, `state`, `condition`, `feature`, `response`, `messages[]`. Message kinds `error | notice | email`. Open Question kinds `question | missing-document | reviewer-conflict`.
- Tests: minimal valid parses; unknown key, bad enum, empty string, bad ID rejected; incomplete draft parses.

**P1-06 Fixture A: directory-search, end-to-end, anonymised** (L) — SC1, SC2, CTRT-02, 11
- `test/fixtures/features/directory-search/as-found/` (faithful, real gaps, must fail the Gate), `resolved/` + fixture-only Decisions (must pass), `expected-gate.yaml` (oracle for P1-21).
- `scripts/check-anonymised.ts` reads a denylist from continuum-private via env var; run before every fixture commit, never in CI.
- Private mapping (continuum-private only): every source AC row / field row → Contract ID, Supporting material, Open Question or dropped (reason). Restructuring rules recorded as Phase 2 input.

**P1-07 Fixture B: series-rules slice, two versions + draft oracle** (M) — SC6, CTRT-08
- `test/fixtures/features/room-booking-series/v1.contract.yaml` (earlier revision), `v2.contract.yaml` (later revision), `expected-classification.yaml` (`confirmedBy`, `confirmedOn`, `status: draft|confirmed`), downgrade Decisions.
- Send the draft oracle to the BA in Wave 2 — longest lead time in the phase.

### Wave 3 — First CLI slice and remaining schemas (parallel)

**P1-08 `init` and structural `check`** (M) — CTRT-01, CLI-01
- `init [--language vi|en] [--feature <id>]` (never overwrites); `check [feature]` reports YAML/schema errors with locations and integrity errors (duplicate IDs, prefixes, `feature.id` ≠ directory, file name ≠ ID).
- Exit codes 0 OK · 1 Gate failures · 2 invalid/corrupted files · 3 usage · 4 internal error. `--json` always yields the envelope `{ok, data, errors}`, also on usage and internal errors. Byte-identical output across runs.

**P1-09 EARS rendering vi/en** (S) — CTRT-02
- en: The system shall / When / While / If … then / Where; vi: Hệ thống phải / Khi / Trong khi / Nếu … thì / Đối với trường hợp có … (BA to review wording). Complex = where, while, when/if, then response. Missing parts render `‹missing: trigger›`, never throw.

**P1-10 Decision schema** (S) — CTRT-05, CTRT-08
- `id`, `feature`, `what`, `raisedBy`, `decidedBy`, `why`, `rejected[{option, why}]`, `resolves[OQ-…]`, `relatesTo[]`, `createdAt`, `provenance`; optional classification block `{from, to, items[], outcome}` (non-empty `why` for `clarification`). Wired into `check`.

**P1-11 Remaining protocol schemas** (M) — CTRT-07, 09, 10
- Escalation, Defect, Test Spec, Sign-off record (`verification: unverified` — mirror only), Workflow state (references only, no host keys), Contract Version wrapper (N, hash, algorithm, previous, publishedAt, readiness summary, contract). One valid + one invalid fixture each; wired into `check`.

### Wave 4 — Readiness Gate and publish

**P1-12 Gate: form rules** (M) — CTRT-02, 06, 11
- `ears-parts` (required parts per pattern; unused part = failure; whitespace = missing; complex = response + ≥ 2 of trigger/state/condition/feature), `requirement-coverage` (≥ 1 AC; story needs who/what/why; priority + independent test), `field-complete` (all five attributes, `none` allowed). Table-driven tests asserting `{rule, itemId, reason, line}` in document order.

**P1-13 Gate: reference and provenance rules** (M) — CTRT-04, 06, 11
- `message-refs` (exists + used), `open-questions` (unresolved fails; dangling `resolvedBy` fails; `reviewer-conflict` needs `decidedBy`), `provenance` (any `ai-inferred` fails). Supporting material asserted unchecked; `missing-document` blocks the Gate.

**P1-14 `publish` and version immutability** (M) — CTRT-03, CLI-01, SC3
- `versions/v<N+1>.yaml` via atomic write with hash, algorithm, previous, `publishedAt`, Gate summary and `decisions: [{id, contentHash}]`; the version hash is computed over `{ contract, decisions }`; versions are written `"v<N>"` everywhere; refuses when unchanged. `check` also widens Decision `resolves`/`relatesTo` to the union of IDs in `contract.yaml` and every published version. Publishing does **not** require the Gate to pass (the result is recorded); every content edit — Change or Clarification — is a new version. `check` verifies recomputed hash, previous chain, no gaps, N = file name, referenced Decisions exist.

### Wave 5 — Status, state, export, diff (parallel)

**P1-15 `status` and Contract Ready** (M) — CTRT-03, 07, SC3
- Pure `isContractReady(version, readiness, VerifiedSignoff[], requiredReviewers)`; `VerifiedSignoff` is branded and cannot be created in Phase 1, so a repo record can never make a Contract Ready. A version whose differences from a Ready predecessor are all Clarifications (after classification Decisions) inherits Ready; any Change resets it. `status [--contract] [--json]`: latest version, unpublished draft changes, Gate result, Ready + reasons, open counts, current Step per Role, rendered ACs.

**P1-16 Workflow state and round-trip** (M) — CTRT-09, CLI-01, SC4
- `publish` appends the Gate result to `state/ba.yaml`; `check` stays read-only. Round-trip property test; SC4 end-to-end with `HOME`/`XDG_*`/`TMPDIR` wiped between runs in a fresh child process, asserting HOME stays empty; repeated on the binary in CI.

**P1-17 `schema export` and validator parity** (M) — CTRT-10, SC5
- `z.toJSONSchema(…, { target: "draft-2020-12" })` with `$id`/`title`, deterministic order. Every file compiles in `ajv/dist/2020` (test-only); valid fixtures pass both Zod and ajv, invalid fail both; Gate-only failures pass ajv. Binary vs Node byte comparison.

**P1-18 `diff` and default classification** (M) — CTRT-08
- `diff <feature> [from] [to] [--json]` (default latest vs draft) by ID: added / removed / modified + aspects. Clarification allowlist: priority, independentTest, Supporting material, Open Question add/resolve, `ai-inferred → confirmed` with no text change, feature title, order-only moves. Everything else is Change. Whitespace/NFC-only edits produce no entries.

### Wave 6 — Overrides and success-criteria proofs

**P1-19 Classification Decisions** (S) — CTRT-08
- `diff` applies matching Decisions ordered by `createdAt` (latest wins, so a Required Reviewer's later `outcome: change` overrides a BA downgrade; two classification Decisions with the same `createdAt` for one item are an error — the random ID suffix is not time order); each entry shows its Decision. Rules `classification/unknown-version` (`from`/`to` file missing) and `classification/item-not-in-diff` replace the dangling-reference check on `classification.items`.
- Phase 4: the order of Required Reviewer escalations and BA downgrades must come from the Review Surface, not from file timestamps.

**P1-20 SC6 oracle test** (S) — CTRT-08, SC6
- Runs `diff` on Fixture B with its Decisions and compares to `expected-classification.yaml`. Skipped with reason until `status: confirmed`; fails if confirmed without `confirmedBy`. Mismatches are a bug or a reason to revise the default table — founder decides.

**P1-21 SC1 and SC2 on Fixture A** (M) — CTRT-06, SC1, SC2
- Automated SC2: `as-found` exits 1 with exactly `expected-gate.yaml`; `resolved` exits 0.
- Manual SC1 (`docs/validation/criterion-1.md`): a ~150-line module implementing part of Fixture A with 6–8 seeded drifts (privately mapped to IDs); a fresh Claude Code session gets only `status --contract`, `contract.yaml`, Decisions and the module, verifies it citing IDs, and answers 5 factual questions; 3 runs, results kept private. Pass bar: ≥ 80% of seeded drifts found with the correct ID, no invented IDs, 5/5 questions correct, plus a founder/BA fidelity review of the private mapping.

### Wave 7 — Close-out

**P1-22 Phase close** (S)
- Coverage ≥ 80% and boundary-lint audit; `--help` for every command; `docs/formats.md` (field reference, Gate rule codes, hash chain shows tampering but does not prevent it); update REQUIREMENTS traceability and STATE; record restructuring rules for Phase 2.

## Testing strategy

Unit tests (TDD) for schemas, IDs, canonicalisation, each Gate rule, diff/classify, render, Contract Ready. Integration: in-process `run(argv, ctx)` against temp repos with an injected clock, byte-identical output asserted. E2E: SC4 child-process test; binary smoke on native runners (`--version`, `init`, `check` on Fixture A, `schema export` byte comparison). Oracles: `expected-gate.yaml` (SC2), `expected-classification.yaml` (SC6, skipped until confirmed).

## Risks

- BA confirmation of the Fixture B oracle is the critical path — send in Wave 2.
- Schema churn while building fixtures — P1-05/P1-06 in one wave; formats are v1-draft until Phase 2.
- Formatting-only edits creating versions — canonicalisation tests.
- Hash chain detects but does not prevent tampering — git history and CI `verify` (Phase 5) are the guard.
- Zod `toJSONSchema` cannot express refinements — schemas stay structural; parity test.
- Bun vs Node divergence — Bun APIs banned by lint; byte comparison in CI.
- Confidential content in fixtures — denylist script + private mapping; raw sources never in this repo.
- Unsigned binaries blocked on bank machines — release work, Phase 7 (HOST-05).

## Scope flagged, not added

Included but borderline: `--json` on every command; `init --feature`. Deferred: `decision add` command (Phase 2 Resolve Review), committed JSON Schemas with drift check, package split, retired-ID tracking, Test Spec readiness rules (Phase 6), Required Reviewers in config (Phase 4), signing/installers, link checking of Supporting material, separate states entity.

## Coverage

| Item | Tasks |
|---|---|
| SC1 coding agent verifies against restructured directory-search | P1-06, P1-09, P1-21 |
| SC2 sample passes, failing Contract rejected per item | P1-08, P1-12, P1-13, P1-21 |
| SC3 immutable version; edit → new not-Ready version | P1-04, P1-14, P1-15 |
| SC4 state round-trips through repo files only | P1-11, P1-16 |
| SC5 JSON Schema usable by an external validator | P1-17 |
| SC6 v1→v2 classification matches BA answer | P1-07, P1-18, P1-19, P1-20 |
| CTRT-01 | P1-02, P1-03, P1-05, P1-08 |
| CTRT-02 | P1-05, P1-06, P1-09, P1-12 |
| CTRT-03 | P1-04, P1-14, P1-15 |
| CTRT-04 | P1-02, P1-05, P1-11, P1-13 |
| CTRT-05 | P1-10 |
| CTRT-06 | P1-12, P1-13, P1-21 |
| CTRT-07 | P1-11, P1-15 (Sign-off verification in Phase 4) |
| CTRT-08 | P1-07, P1-10, P1-18, P1-19, P1-20 |
| CTRT-09 | P1-11, P1-16 |
| CTRT-10 | P1-11, P1-17 |
| CTRT-11 | P1-05, P1-06, P1-12, P1-13 |
| CLI-01 | P1-01, P1-08, P1-14, P1-15, P1-16, P1-18 |

## Decisions at GATE 1 (2026-11-29)

1. **Clarification storage:** every content edit publishes a new Contract Version; a version whose differences are all Clarifications keeps Contract Ready without fresh Sign-off (Required Reviewers notified; any of them can escalate to a Change). GLOSSARY, CTRT-07, CTRT-08 updated.
2. **`publish` does not require the Readiness Gate to pass**; the result is recorded in the snapshot. Contract Ready still requires a pass.
3. **Layout:** one folder per feature, `.continuum/features/<feature-id>/` (including `signoffs/` and `test-spec.yaml`).
4. **Item IDs:** `DEC-YYYYMMDD-xxxx` (ADR-0006), no ULID dependency.
5. **Repo stays private**; anonymised fixtures committed after the denylist check, re-reviewed before any publication. Formats may break compatibility until the end of Phase 2.
6. **SC1 pass bar:** as in P1-21.
7. **Vietnamese optional-pattern keyword:** "Đối với trường hợp có …", BA reviews during P1-09.

## Close-out (P1-22, 2026-11-30)

### What shipped compared with the plan

| Planned | Shipped | Notes |
|---|---|---|
| Wave 0–2: scaffold, primitives, schemas, two fixtures (P1-01..P1-07, P1-10) | Yes | `50757a4`, `6d969fe`, `68735f5`, `62e99ab` |
| Wave 3: `init`, structural `check`, EARS rendering, remaining schemas (P1-08, P1-09, P1-11) | Yes | `a52c5f3`, `08f5b8b`, `5f36a4e` |
| Wave 4: Readiness Gate rules, `publish`, version immutability (P1-12..P1-14) | Yes | `c0dd566`, `c8fa024` |
| Wave 5–6: `status` and Contract Ready, Workflow state, `schema export`, `diff`, classification Decisions, SC6 test (P1-15..P1-20) | Yes | `509fe39` (P1-19 and P1-20 moved forward from Wave 6 into Wave 5) |
| P1-21 SC1 and SC2 on Fixture A | Yes | Automated SC2 shipped with P1-12/P1-13 (53 expected findings as-found, 0 resolved). Manual SC1 passed 2026-11-30 (see Open follow-ups). Done |
| P1-22 close-out | This section | Audit, `--help` for every command (`test/cli/help.test.ts`), `docs/formats.md` with a test that fails on an undocumented rule code or an invalid example, traceability in REQUIREMENTS.md, STATE.md, ROADMAP.md |

Success criteria: SC1, SC2, SC3, SC4 and SC5 are done; SC6 is partial (`diff` matches all 30 rows of the draft oracle, and the outcome assertion is skipped until a BA confirms it). Restructuring rules for Phase 2 are recorded separately in `docs/restructuring-rules.md`.

**Audit at close-out:** 67 test files and 1,683 tests pass with 1 skipped (the SC6 outcome check). Coverage is 99.79% statements, 97.1% branches and 100% functions, against an 80% threshold. Per directory (statements / branches): cli 100 / 96.7, cli/commands 99.0 / 96.0, diff 99.7 / 94.8, gate 100 / 98.5, gate/rules 100 / 99.3, ids 100 / 97.4, io 99.9 / 95.4, ready, render, schemas and version 100 / 100. The boundary lint test passes (18 tests). No `src/` file is over 400 lines (the largest, `src/gate/integrity.ts`, has 383). No function is over 50 lines. `registerCommands` in `src/cli/main.ts` grew to 93 lines with the new help strings, so it was split into one `register<Command>` function per command; the largest function in `main.ts` is now 30 lines (`buildProgram`), and help output is byte-identical. `src/` has no `console.`, `TODO` or `FIXME`; the only `console.` calls are in `scripts/build-binaries.ts`, where they are its output.

**CI has never run.** A private remote exists (`github.com/CheesesNguyen/continuum`, `master` pushed at `6665c2f`), but GitHub Actions is disabled on it by the founder's choice, so `.github/workflows/ci.yml` has never executed: the six-target binary matrix, the binary-vs-Node `schema export` comparison and SC4 on the binary are unverified in CI. The evidence for this close-out is local: the Node test suite, and one run of the three CI smoke steps (`--version`, `schema export` byte comparison with `cmp`, SC4 with `CONTINUUM_BIN`) on a local `bun-darwin-arm64` binary (Bun 1.3.11, 2026-11-30), all passing.

### Deviations and their reasons

1. **An unchanged `publish` exits 0.** The plan said `publish` "refuses when unchanged". It now writes `nothing to publish: draft equals vN` (JSON: `unchanged: true`) and exits 0. Re-running publish is idempotent, and an agent should not treat "nothing to do" as a failure. Nothing is written, not even a state entry.
2. **An `ai-inferred` classification Decision is ignored.** P1-19 applied every matching Decision. A Decision whose `provenance` is `ai-inferred` now never applies to `diff` or Contract Ready, and `check` reports it as `classification/ai-inferred` (kind `gate`). An agent must not be able to downgrade a Change to a Clarification by itself.
3. **The `createdAt` date rule.** Classification Decisions are ordered by `createdAt`, so `decision/created-at-date` (kind `invalid`) requires `createdAt` to be a real instant on the UTC day in the Decision's ID. Without it, an impossible date, or one far in the future, could reorder downgrades and escalations.
4. **A tie is always an error.** The plan already made two classification Decisions with the same `createdAt` for one item an error. The fix made the rule hold everywhere: the tied item counts as a Change with no `decidedBy`, `check` reports `classification/same-time` on every tied Decision, and a later Decision does not hide the tie.
5. **Smaller changes:** `publish` checks that `state/` is writable before it writes `vN`; `status` recomputes the Gate and never trusts the stored `readiness`; Decision references may name items from any published version; the version hash covers `{ contract, decisions }`; Message kind `ui-text` was added; Field limits must fit the Field type; an empty Contract fails the Gate. See STATE.md for the full table.

### Open follow-ups

- **CI:** enable Actions on the private remote (deferred by the founder) and get a green CI matrix (lint, typecheck, coverage, all six binary targets, the binary-vs-Node comparison, SC4 on the binary). Until then only the local Node suite and the local `bun-darwin-arm64` binary are verified.
- **Phase 2 format question: the feature header in classification Decisions.** `diff` reports a header edit as the item `feature`, but `classification.items` accepts only Contract item IDs, so a title or summary edit keeps its default outcome (title-only Clarification, summary Change) and no Decision can reclassify it. This does not match the CTRT-08 wording (the BA may downgrade, any Required Reviewer may escalate). Decide in Phase 2 whether `items` should accept `feature`.
- **SC1 manual check (P1-21): passed 2026-11-30.** Three isolated, fresh Claude Code sessions (Sonnet) each got only a Contract, its Decisions and a code module. In every run, the agent found 8/8 seeded drifts by their exact Contract IDs, invented no IDs, flagged no decoys and answered 5/5 Contract questions correctly. The founder signed the fidelity review of the answer key. Two earlier rounds did not count: the prompt and scorer were fixed after the first, and in the second one run used shorthand IDs, which the criterion forbids. An operator agent ran the sessions through an isolated headless session (the founder's decision). The scoring rules changed; see `docs/validation/criterion-1.md`, "How a run is scored" and "Method note (2026-11-30)".
- **SC6 oracle:** a BA confirms `expected-classification.yaml`. Then the skipped assertion runs, and any mismatch is either a bug or a reason to revise the default table (founder decides).
- **Vietnamese labels:** BA review of the EARS wording, including the optional-pattern keyword (GATE 1 decision 7).
- **Phase 4:** Required Reviewers in config, Sign-off verification on the Review Surface, and ordering of escalations and downgrades from the Review Surface instead of file timestamps.
- **Phase 5:** `continuum verify` in CI as the real guard against a rewritten hash chain; pausing in-flight builds on a Change.
- **Phase 6:** Test Spec readiness rules.
- **Deferred, as planned:** `decision add` command, committed JSON Schemas with a drift check, package split, tracking of retired IDs, link checking of Supporting material, signing and installers.
- **Code health:** resolved in P1-22. `registerCommands` in `src/cli/main.ts` was split into one `register<Command>` function per command; the largest function in `main.ts` is now 30 lines.
