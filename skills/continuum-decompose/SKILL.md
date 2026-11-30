---
name: continuum-decompose
description: Use when the continuum-ba Workflow Skill hands you the Decompose Slot for a feature, to turn the draft Contract and the BA's material into testable Requirements with acceptance criteria stored as EARS parts, complete Fields and a Message catalogue, then review the result yourself and run continuum check until only the findings the BA must confirm are left.
---

# continuum-decompose: the Decompose Base Skill

Decompose turns what the BA has given (the draft Contract from Elicit, a document, notes) into a
Contract a DEV and a Tester can work from: Requirements that can each be tested alone, acceptance
criteria stored as EARS parts, Fields with all five attributes, and Messages linked from the
acceptance criteria that show them. You then review your own work and run the Readiness Gate.

This is a Base Skill: it holds method only. **It never changes Workflow state.**

- Never run `continuum step`, `continuum start` or `continuum publish`.
- Never write under `state/` or `versions/`.
- The `continuum-ba` Workflow Skill owns every Step change. When you finish, hand back to it by
  name.

## Inputs and outputs

The Slot Brief from `continuum-ba` names the feature and the input: the current `contract.yaml`
and any material the BA gave. Your output is:

- `.continuum/features/<feature>/contract.yaml`, edited in place, in the format in
  [references/contract-format.md](references/contract-format.md);
- nothing else. Never create other files under `.continuum/`. If the BA settles a point with a
  reason while you work, record it with `continuum decision add <feature> --input <file>`.

Read the `language` from `continuum status --json`. Speak to the BA and write every Contract text
in that language. These instructions are in English; the Contract is not.

The aim is a faithful structural copy of what the input says, not an improvement. Keep every value
the input gives exactly as given: lengths, sizes, allowed values, defaults and Message texts.

## Method

Work in this order. Each step has a reference with the detail.

### 1. Read everything first

Read the whole input and the current `contract.yaml` before you write. Keep what Elicit already
recorded: its IDs, its `stated` and `confirmed` items and its Open Questions. Never renumber or
drop an existing item; new IDs are the highest existing number of that kind plus one.

### 2. Write Requirements

One Requirement per user-facing capability that can be tested on its own, not one per heading and
not one per acceptance criterion. The common mistake is merging too much: a separate screen or
step, a different actor, a distinct outcome or state change, a separate notification, an approval
next to a rejection, or a create action next to a view action each signals its own Requirement.
Merge two things only when one test proves both together. A Requirement with more than about six
acceptance criteria, or with criteria spread over several screens or actors, probably needs a
split. For each Requirement:

- `kind: story` with `story.who`, `story.what` and `story.why`; or `kind: constraint` for a rule
  with no user, such as a response time, stated only through its acceptance criteria;
- `priority` (`P1`, `P2` or `P3`);
- `independentTest`: one sentence saying how a tester proves this Requirement alone.

The splitting and merging rules, with a worked example, are in
[references/restructuring.md](references/restructuring.md).

### 3. Write acceptance criteria as EARS parts

Every acceptance criterion is a `pattern` plus its named parts, never one sentence. One condition
and one behaviour per acceptance criterion. Choose the pattern from the shape of the source
sentence. The patterns, the parts each needs and worked examples are in
[references/ears.md](references/ears.md).

### 4. Write Fields and Messages

- A Field is a data item the user sees or enters, with all five attributes: `type`, `mandatory`,
  `limits`, `format`, `default`. Behaviour around a Field (shown when, refused when) is an
  acceptance criterion, not a Field attribute.
- Every user-facing text an acceptance criterion depends on is a Message, referred to by ID in that
  acceptance criterion's `messages`. Write parameters as `{name}`.

Details are in [references/restructuring.md](references/restructuring.md).

### 5. Mark provenance honestly

| Where the content came from | Provenance |
| --- | --- |
| The input or the BA says it in words | `stated` |
| An earlier step proposed it and the BA agreed | `confirmed` (keep it) |
| You wrote, completed or inferred it | `ai-inferred` |

- Never write `stated` for anything the input or the BA did not say, not even a faithful
  rewording of your own. Use `ai-inferred`.
- If any part of an item is inferred, the whole item is `ai-inferred`. A Requirement whose
  `priority`, `independentTest` or `story.why` you wrote is `ai-inferred`.
- On a `stated` or `confirmed` Field, write the literal `none` only where the input or the BA
  said there is nothing to describe (for example a dash meaning "not applicable").
- A `none` you propose yourself is allowed only on an `ai-inferred` Field, and only together with
  the Open Question that asks the BA about it (step 6).

### 6. Turn every gap into an Open Question

When the input does not give something the Gate needs, never leave it silently missing and never
pass a guess off as fact. Do both of these:

1. Write your best proposal into the attribute, marked `ai-inferred`.
2. Add an Open Question that names the gap, says what you proposed, and lists the item in
   `relatesTo`.

The same holds for a contradiction inside the input (keep the value the input states, raise a
`question`), an outside document that does not exist (`missing-document`) and two reviewers who
disagree (`reviewer-conflict`). The kinds and wording are in
[references/restructuring.md](references/restructuring.md).

Priority and `independentTest` are the one exception: documents rarely give them, so write them as
`ai-inferred` with no Open Question. The BA confirms them in the walk-through.

### 7. Review your own result

Before you run the Gate, review the whole Contract. Start with the split check: for every
Requirement, could a tester fail one half and pass the other? If yes, split it. Then review for
ambiguity, duplication, conflict and coverage gaps, using the checklist in [references/self-review.md](references/self-review.md). Fix
what you find. A point you cannot settle from the input becomes an Open Question.

### 8. Run the Gate and fix the findings

Run `continuum check <feature> --json` and read every finding:

- exit 2 (`invalid`): the file is malformed. Fix it first; nothing else is checked until it is
  valid.
- exit 1 (`gate`): fix every finding except `gate/provenance` and `gate/open-questions`. Those two
  are left on purpose: they list what the BA must confirm or decide.

Run the check again after each round of fixes until the only findings left are `gate/provenance`
and `gate/open-questions`, or the check exits 0. The fix for each rule code is in
[references/self-review.md](references/self-review.md).

Never fix a finding by bending the content: never set `stated` or `confirmed` to quiet
`gate/provenance`, never write an unpaired `none` (one with no Open Question) to quiet
`gate/field-complete`, and never mark an Open Question resolved yourself.

### 9. Hand back

Tell the BA briefly, in the configured language:

- how many Requirements, acceptance criteria, Fields and Messages the Contract now holds;
- which items are `ai-inferred` and will be confirmed with them;
- which Open Questions are open, one line each.

Then hand back: "Decompose is done; continue with the continuum-ba skill." Never move the Step
yourself.

## Rules that always hold

- Keep every value the input gives exactly; invent no Field limit, Message text or behaviour as
  fact.
- Acceptance criteria are EARS parts, one condition and one behaviour each.
- Every Requirement has at least one acceptance criterion; every Message is used by one.
- Provenance is honest: `stated` only for what a person said, `ai-inferred` for everything you
  wrote yourself.
- Every gap in the input is an Open Question, never a silently missing attribute.
- Use the terms as defined in [Terms](#terms) below, exactly.
- This skill never changes Workflow state: never run `continuum step`, `continuum start` or
  `continuum publish`.

## Terms

Use these words exactly, in this sense. Do not swap in the synonyms in brackets.

- **Contract**: the structured result of the BA's work that DEV and Tester work from (not
  "spec").
- **Requirement**: one capability, written as a user story (who, what, why) with a priority and a
  statement of how to test it alone. A constraint is a Requirement stated only through its
  acceptance criteria (not "story", "FR", "NFR").
- **Acceptance criterion**: one testable condition of a Requirement in an EARS pattern (not
  "rule", "scenario").
- **Field**: one data item a Requirement shows or accepts, described by type, mandatory, limits,
  format and default (not "control", "table row").
- **Message**: one user-facing text kept once and referred to by acceptance criteria (not "toast").
- **Open Question**: a point the BA has not settled and you cannot reasonably infer; it blocks the
  Readiness Gate until a Decision resolves it (not "TBD", "assumption").
- **Decision**: a recorded resolution: what, who raised it, who decided, why, what was rejected.
- **Provenance**: where an item came from: `stated`, `ai-inferred` or `confirmed`.
- **Readiness Gate**: the form check `continuum check` runs; it checks form, not meaning.
- **Supporting material**: anything attached that helps people understand but never decides pass
  or fail.
