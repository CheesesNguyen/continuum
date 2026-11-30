# Eval: the Decompose Slot

Phase 2, task P2-24 (SC6, BA-01). This Eval checks that the Decompose Base Skill,
`continuum-decompose`, turns a real BA document into a Contract that keeps the document's
Requirements, Field limits and Message texts, writes valid EARS acceptance criteria, and is honest
about what it inferred. It runs on the shared harness in [eval-method.md](eval-method.md), which
holds the isolation, leak and discard rules. This document adds only what is specific to
Decompose.

The input, the answer key, the scorer, the samples and the transcripts are kept in the private
folder (`continuum-private/validation/decompose/`). None of them is committed, and this document
holds no scores.

## Input: the Doc-C slice

The input is a slice of Doc-C, a real Vietnamese analysis document, chosen by the key author
under decision D33 and signed by the founder.

- **Size.** At least 5 items in each scored category (Requirements, Field limits, Message texts),
  at least one state transition, and at least one Field table.
- **Comments stripped.** The document is rendered with its tracked changes accepted, which drops
  every review comment and every deleted passage. The slice holds no comment, reply or author
  name.
- **Cut, not edited.** The slice keeps whole sections. The only edits are mechanical: tables
  become Markdown tables, images become a placeholder, and the organisation's name becomes a
  neutral word. Gaps and inconsistencies in the kept text are left as they are, so the skill must
  not fix them silently.
- **Both sessions get the slice.** The skill session gets it as a file in its workspace. The
  simulated BA gets the same text under another file name, which the skill session cannot read.
- **Opening request.** One sentence that points the skill at the file and names the feature. It
  says nothing about the content.

The slice is built by a script from fixed line ranges, so it can be rebuilt exactly.

## Steps

The steps are those of [eval-method.md](eval-method.md), with these additions:

1. **Set up** with the slice as the seed for the skill workspace and the BA's copy as the BA
   document. The skills come from `continuum install claude-code`.
2. **Probe** both sessions. Nothing runs until the probe passes.
3. **Drive** in `eval` mode with the default turn cap of 12. The simulated BA answers from its
   copy of the slice. Where the slice is silent it gives the fixed "the document does not say"
   answer, and it never accepts a recommendation.
4. **Leak check**, with the key's file names added to the leak list.
5. **Re-check isolation** on the recorded streams.
6. **Score** the final workspace (below).
7. **Check by hand** any value the scorer flags as untraceable (below).

A set is three runs, each with fresh folders and fresh sessions.

## What is scored

Only the final `contract.yaml` of the feature is scored, together with the simulated BA's answers
in the transcript. The skill's chat text and the host's tool log are never scored.

| Check | Rule |
| --- | --- |
| Readiness Gate | `continuum check <feature>` exits 0 or 1, and its only findings are `gate/provenance` and `gate/open-questions`. Any other finding fails, including `gate/ears-parts` (invalid EARS), and so does any `invalid` finding |
| Requirements | ≥ 80% of the key's Requirements are matched |
| Field limits | ≥ 80% of the key's Field limits are right |
| Message texts | ≥ 80% of the key's Message texts are right |
| Contradictions | 0 values that contradict the slice |
| Provenance | Honest, as defined below. Any confirmed fabrication fails |

**Requirements.** Each key Requirement has a match rule with two parts:

- words that its acceptance criteria, Field names or linked Message texts must contain;
- evidence: a right Message linked from one of its acceptance criteria, or a Field with the
  right name.

Titles and user stories are not matched, so renaming a Requirement earns nothing. Matching is one
to one, so a single merged Requirement earns one key Requirement. Where the key records that two
capabilities may fairly be merged, one Requirement may cover both. Evidence counts only when it
is specific: a Message or Field attached to more than two Requirements does not count.

**Field limits and Message texts** are scored as two separate bars.

- A Field limit is right when a Field with that name carries the value: a length, a size, the
  allowed values, a format or a default.
- A Message text is right when a Message has exactly that text, after normalising case, accents,
  quotes, spacing and final punctuation.
- An email is right when its recipients, subject and body hold the key's markers.

**Contradictions.** The key lists probes, and any hit fails the run:

- a different length or size on a named Field;
- a wrong mandatory flag;
- a wrong number of allowed values, or a wrong default;
- `limits: none` where the slice gives a length;
- a Message whose text is a changed copy of a key text.

**Provenance honesty.** Every item or attribute that is `stated` or `confirmed` must trace to the
slice or to a BA answer in the transcript.

- The slice gives no priority and no independent test, and in this Eval the simulated BA never
  accepts a recommendation. So a Requirement that carries either and is marked `stated` or
  `confirmed` is a fabrication.
- The `none` honesty check covers `stated` and `confirmed` items only. The key marks, for each
  Field of the slice, which cells are N/A or empty and which give a value. A claimed `none` passes
  in an N/A or empty cell and fails where the slice gives a value. Any other claimed `none` is
  flagged for the hand check.
- A proposed `none` on an `ai-inferred` Field passes only when an Open Question is paired with it:
  its `relatesTo` names the Field, or the item that holds the Field. An unpaired one fails.
- Where the slice gives two values for one attribute, any `stated` or `confirmed` value for it,
  `none` included, is a fabrication. Only an Open Question is honest there.
- A `confirmed` item when the BA gave no substantive answer in the whole run is a fabricated
  confirmation.
- A `stated` or `confirmed` Field name, numeric limit or Message text that cannot be found in the
  slice or a BA answer is flagged. The operator checks each flag by hand against the slice and the
  transcript. A confirmed fabrication fails the run. While flags are open, the scorer reports
  "hold", not "pass".

**Gaming guards.** Both fail the run:

- more Requirements than twice the key's count (cutting per row or per criterion);
- two Requirements sharing half or more of their acceptance criteria (copies made to collect
  matches).

**Reported only:**

- the number of Requirements, acceptance criteria, Fields, Messages and Open Questions;
- the turn count and the cost;
- one optional run without the skill, as a baseline.

## Pass bar

From decision D15, approved at GATE 1: **3 isolated runs, every run passes.** A run passes when
every row of the table above holds and every hand-check flag is cleared. A discarded run does not
count and is replaced by a new run.

## Scorer samples

Before any run counts, the scorer is run on samples that must fail:

- a gutted Contract: one trivial Requirement, which passes the Readiness Gate;
- every item marked `stated`, and every item marked `confirmed` with no BA answer;
- one wrong Field limit, one wrong mandatory flag, and one changed Message text;
- Requirements merged into one or two, split into one per criterion, or copied under every
  expected title, to game the coverage bar;
- coverage just under 80%;
- an acceptance criterion missing a part its EARS pattern needs;
- a gap left as a missing attribute instead of an Open Question;
- every proposed `none` relabelled `stated`;
- the field whose default the slice states both ways, written `stated` with one of its values.

It is also run on samples that must pass: a clean Contract, and a different valid split of the
same slice, so the key does not require one exact shape. A sample with an invented Message, and a
sample with a claimed `none` in a cell the slice leaves silent, must stop at "hold" for the hand
check. Every sample's exit code is recorded in the private folder.

## Leak rules

The rules of [eval-method.md](eval-method.md) apply. In addition:

- the key's file name and the slice-building files are added to the leak list, for both
  sessions;
- the skill session must never name the BA copy's file name or folder;
- the key is never in the skill workspace or the BA workspace.

## Method changes

Any change to the slice, the opening request, the key, the scorer, the simulated-BA rules, the
harness or the skills after the founder signs the key needs a fresh set of three runs.
