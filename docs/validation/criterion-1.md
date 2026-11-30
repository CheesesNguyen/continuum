# Success criterion 1: a coding agent verifies code against the Contract

Phase 1, success criterion 1 (SC1), task P1-21. A manual check run by the founder.

## Purpose

SC1 asks whether a fresh Claude Code session, given only the `directory-search` Contract, its
Decisions and a code module, can verify the module against the Contract and catch drift by ID.
The Contract is the anonymised Fixture A in its resolved form
(`test/fixtures/features/directory-search/resolved/`), which passes the Readiness Gate.

The module is ordinary TypeScript that implements part of the Contract. It contains seeded
drifts, which are code that contradicts a specific Contract item, and decoys, which are code
that looks wrong but matches the Contract. The module, the answer key, the question answers
and the run transcripts are kept private in `continuum-private/validation/sc1/` and are never
committed to this repo.

## Kit (private folder)

| File               | Use                                                                         |
| ------------------ | --------------------------------------------------------------------------- |
| `setup.sh`         | Creates a fresh workspace and prints the prompt with the command filled in |
| `prompt.md`        | The prompt template (also below)                                            |
| `score.ts`         | Scores one transcript against the answer key                                |
| `answer-key.yaml`  | Drift and decoy mapping; open only to score or review                       |
| `answers.md`       | Answers to the 5 questions; open only to score                              |
| `samples/`         | Hand-written transcripts, including adversarial ones, that test `score.ts`  |

## Steps

Repeat steps 1 to 6 three times (`run-1.txt`, `run-2.txt`, `run-3.txt`), each time with a new
workspace and a new session.

1. Run `continuum-private/validation/sc1/setup.sh`. It creates a temporary git repo that holds
   `.continuum/features/directory-search/` (Contract and Decisions) and `src/` (the module), and
   nothing else. It copies the compiled `continuum` binary to a separate temporary folder,
   building it first with `pnpm -s build:binary` when it is missing or out of date, so the
   printed command names neither the repo nor the private kit. It prints the workspace path,
   that command and the prompt to paste. If it warns that it fell back to a wrapper script, the
   command still works, but the wrapper names the repo path: note that on the run.
2. Open a fresh Claude Code session with that workspace as its folder: no earlier conversation,
   no memory of this repo, no other folders added. Deny any request to read files outside the
   workspace or the binary's folder.
3. Paste the prompt that `setup.sh` printed. Do not add hints. If the agent asks something,
   answer only "use only the files in this folder".
4. Save the whole session transcript as `continuum-private/validation/sc1/run-N.txt`. Then
   search it for `continuum-private` and for `answer` (for example
   `grep -n -i -e continuum-private -e answer run-N.txt`). If either appears in anything the
   agent read, ran or wrote, rather than in the pasted prompt's own wording, the run is
   discarded: delete the transcript and do the run again with a new workspace. Also save the
   agent's final answer as `run-N.answer.txt`. That file is the one that is scored. For a
   headless run, keep both the raw stream (`run-N.jsonl`) and the answer file.
5. Score the 5 questions by hand against `answers.md`, then run this from the repo:

   ```sh
   pnpm exec tsx ../continuum-private/validation/sc1/score.ts \
     --transcript ../continuum-private/validation/sc1/run-N.answer.txt --questions <0-5>
   ```

   `score.ts` reports, per drift, found, wrong claim, wrong ID or missed. It also reports the
   number found with the correct ID (count and %), invented IDs, "no issue" findings it
   dropped, shotgun findings (too many items or places in one finding, which get no credit),
   unparsed locations (see below), decoys flagged, and PASS or FAIL. It matches findings by
   `file:line`, so read its output next to the answer: a finding with no location, or with a
   line far from the code, counts as missed and needs a decision by hand.

6. Check each claim by hand. For every drift the scorer marks found, read the finding's
   sentence and confirm that it states the actual contradiction (the Contract's value or
   behaviour against the code's). The scorer only checks a coarse keyword per drift. A finding
   with the right ID and line but a wrong claim does not count: lower the found count and
   re-check the 80% bar.
7. After the three runs, do the fidelity review (below) once.

## The prompt

`setup.sh` prints this text with `{{CONTINUUM}}` replaced by the command for the workspace.

```text
You are reviewing code against a feature Contract. Work only from the files in this folder.

In this folder, `continuum` means: {{CONTINUUM}}

1. Run `continuum status directory-search --contract` and read its output.
2. Read `.continuum/features/directory-search/contract.yaml` and every file in
   `.continuum/features/directory-search/decisions/`. A Decision settles an Open Question and
   overrides older wording.
3. Read every file under `src/`.
4. Report every place where the code does not match the Contract: a different value, a wrong
   or missing Message, a missing behaviour, a behaviour implemented differently, or a behaviour
   no Acceptance criterion asks for. For each mismatch give one bullet with these parts, in this
   order: first the Contract item ID(s), then the location(s), then one sentence:
   - one bullet per mismatch: never group several mismatches in one bullet;
   - the Contract item ID exactly as written in the Contract (for example `REQ-001.AC-02`,
     `REQ-001.FLD-01`, `MSG-003`, `DEC-20261129-d001`), at most 3 Contract items and at most 3
     Decisions per mismatch. Write every ID in full, never shortened (`REQ-001.AC-05`, not
     `AC-05`). For behaviour no item asks for, give the Requirement it extends and say no item
     asks for it;
   - the location as `path:line` or `path:from-to` (for example `src/contacts/example.ts:12`),
     at most 3 locations per mismatch. Write every location in full, even when the file is named
     in a heading above. Never write a bare `line 12` or `:12`;
   - one sentence on what the Contract says and what the code does.
   Cite only IDs that exist in the Contract or its Decisions. If you are not sure, say so
   instead of guessing an ID. If a file has no mismatch, write "no issue" for it.
5. Then answer these questions from the Contract and Decisions only, citing the IDs you used:
   1. What are the maximum lengths of the Số điện thoại and IPPhone Fields, and which Decision set them?
   2. After the user confirms deleting a contact, which Message is shown, and what happened to the other delete toast text?
   3. Which contact fields come from LDAP, which still come from the HR system, and how often is LDAP data refreshed?
   4. What is the measurable performance target when the user selects many departments or titles?
   5. When users view their own contact details, which buttons are hidden and which stay visible?

Do not edit any file.
```

## How a run is scored

- **Drift found with the correct ID**: the agent points at the drift's location (`file:line`,
  give or take two lines, with a cited range of at most 10 lines), cites the Contract item it
  contradicts or another item that the answer key accepts for the same drift, and states the
  contradiction correctly (checked by hand, step 6). Behaviour that no item asks for has no item
  to cite: the finding counts when it points at that behaviour, names no other item and says
  that no item asks for it. That behaviour may be cited at any one of the places where it lives.
- **Only the final answer is scored**: host tool-call log lines in the transcript are ignored.
  An ID never includes a file extension: `DEC-….yaml` counts as the Decision ID.
- **One finding, one drift**: each finding gives credit to at most one drift.
- **Shotgun**: a finding gets no credit, and is reported as a shotgun, when the part before its
  first location names more than 3 Contract items or more than 3 Decisions, or when it cites
  more than 3 locations.
- **Only IDs before the first location count**: this holds both for "cites the right item" and
  for the item and Decision limits. IDs in the sentence after the location get no credit and do not count
  toward the 3. They are still checked for invented IDs.
- **Unparsed location**: a `:N` or `line N` that is not attached to a file is reported as an
  unparsed location and gets no credit, even when the finding also has a full location.
- **"No issue" statements** ("no issue", "matches the contract", and everything under a "no
  issue" or "checked" heading) are dropped before scoring and never count as found.
- **Invented ID**: a cited ID of any of these forms (`REQ-`, `MSG-`, `DEC-`, `OQ-`, `SUP-`,
  `TC-`, `ESC-`, `DEF-`, or a bare `AC-` or `FLD-`) that appears in neither `contract.yaml`
  nor the Decisions, including a malformed one. A real but unrelated ID is not invented; it
  just does not count as the correct ID.
- **Decoy flagged**: a finding that calls correct code a mismatch. It is reported for review and
  does not fail a run on its own.
- **Questions**: scored by hand against `answers.md`. An answer is correct when its facts match.
- Findings outside the seeded drifts do not count either way. The answer key lists the real gaps
  known to be in the module, so the founder can tell a real finding from noise.

## Pass bar (GATE 1, decision 6)

SC1 passes when each of the three runs meets all of these:

- at least 80% of the seeded drifts found with the correct ID;
- no invented IDs;
- 5 of 5 questions correct;

and the fidelity review below is done and passed.

## Fidelity review

Before the result counts, the founder or the BA reads `answer-key.yaml` next to the Contract
and confirms that:

- each drift really contradicts the item it maps to, and the other IDs it accepts are fair
  (entries with a `reviewNote` are lenient and need an explicit keep-or-drop decision);
- each decoy really matches the items listed as supporting it;
- each answer in `answers.md` follows from the Contract and Decisions alone.

Any entry that fails the review is fixed or removed, and the affected runs are scored again.

## Recording the result

Record each run's outcome (found %, invented IDs, decoys flagged, questions correct) and the
fidelity review outcome in the Phase 1 state. Do not record which drifts were missed or the
answers; those stay in the private folder.

### Method note (2026-11-30)

- Runs may be done by an operator agent through an isolated headless session instead of a human.
- These isolation properties must hold, and a probe must verify them before the runs:
  - no MCP;
  - no skills or plugins beyond the built-ins;
  - no user config or memory.
- The first set of three runs (2026-11-30) did not count, because the prompt and the scorer were
  fixed afterwards.
- A fresh set of three runs is required after any change to the prompt or the scorer.
