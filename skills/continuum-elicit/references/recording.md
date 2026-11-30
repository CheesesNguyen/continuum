# Recording answers

Every answer is in the repo before the next question. You write in two places only:
`.continuum/features/<feature>/contract.yaml`, which you edit directly, and Decision files, which
only `continuum decision add` writes. The formats are summarised in
[contract-format.md](contract-format.md).

This skill never changes Workflow state: never run `continuum step`, `continuum start` or
`continuum publish`, and never write under `state/` or `versions/`.

## Provenance

| What happened | Provenance of the items the answer covers |
| --- | --- |
| The request, the BA's material or the BA said it in words | `stated` |
| You proposed it and the BA agreed ("yes", "ok", "as you suggest") | `confirmed` |
| You wrote it and the BA has not agreed yet | `ai-inferred` |

- If any part of an item is still your own inference, the whole item stays `ai-inferred`, even when
  the BA answered another part of it.
- Never write `stated` for your own wording, even a small rewording that you think is faithful. Use
  `ai-inferred`.
- The literal `none` for a Field attribute says there is nothing to describe. On a `stated` or
  `confirmed` Field, write it only when the BA or the input said so.
- You may propose `none` yourself only on an `ai-inferred` Field, and only together with an Open
  Question that asks the BA to confirm it and lists the Field in `relatesTo` (see "When the point is
  not known"). Otherwise leave the key out.

## Editing the Contract

- New IDs: the highest existing number of that kind plus one (`REQ-003`, `REQ-003.AC-02`,
  `MSG-004`, `OQ-002`). Never reuse or renumber an ID.
- Replace a statement the answer makes obsolete; never leave two contradicting versions.
- Acceptance criteria are stored as EARS parts, one condition and one behaviour each. See the
  EARS table in [contract-format.md](contract-format.md).
- A Message an acceptance criterion shows is listed in that criterion's `messages`.
- After the edit, run `continuum check <feature> --json`. Exit 1 with Gate findings is normal for a
  draft. Exit 2 means you broke the file: fix it before going on.

## When to write a Decision

Write a Decision when the answer settles a point **and** has a reason:

- the BA chose one option over another;
- the answer sets a value the input did not give (a limit, a default, a format);
- the answer closes an Open Question. The draft then lists it in `resolves`.

When the BA gives a value with no reason, write it in the Contract as `stated` and write no
Decision. A Decision without a reason is not a Decision.

Steps:

1. Write the draft with the file-write tool to `.continuum/.work/decision-draft.yaml` (the scratch folder where the CLI also keeps
   its message files; it is never committed). Reuse this one path for every draft, overwriting the
   last one. Never put a draft anywhere else under `.continuum/`: the CLI reads every `.yaml` there. Never paste the BA's words into a command line.
2. Run `continuum decision add <feature> --input .continuum/.work/decision-draft.yaml --json`. It adds the ID, `createdAt`,
   `feature` and `schemaVersion`, and writes `decisions/DEC-YYYYMMDD-xxxx.yaml`.
3. On exit 2, read the error's `rule` and fix the draft: `schema/invalid` (a key or value is wrong),
   `integrity/dangling-reference` (an ID in `resolves` or `relatesTo` does not exist yet; add the
   item to `contract.yaml` first). Exit 3 with `decision/id-conflict`: run it again.
4. `decision add` never edits `contract.yaml`. If the Decision closes an Open Question, its draft
   must list that question in `resolves`, and you then set the question's `resolvedBy` to the new
   Decision ID yourself. Both are needed: the Gate clears an Open Question only when its
   `resolvedBy` Decision lists it in `resolves`. Then run `continuum check <feature> --json`.

Draft shape (invented example):

```yaml
what: A single booking lasts at most 4 hours.
raisedBy: Elicit
decidedBy: BA
why: Rooms must rotate during the working day.
rejected:
  - option: No upper limit
    why: One team could hold a room all day.
resolves: [OQ-001]
relatesTo: [REQ-002]
provenance: confirmed
```

Here the answer also closes `OQ-001` ("How long may a booking last?"), so after `decision add`
prints the new ID, set `resolvedBy` on `OQ-001` in `contract.yaml` to that ID. Leave `resolves` out
when the Decision closes no Open Question.

- `provenance` follows the table above: `confirmed` when the BA accepted your recommendation and
  reason, `stated` when the BA gave the answer and the reason in their own words. Never
  `ai-inferred`: an `ai-inferred` Decision resolves nothing.
- `decidedBy` is the BA as they introduced themselves, or `BA`. `raisedBy` is `Elicit` unless a
  named person raised the point.
- `rejected` lists your recommendation when the BA chose otherwise, and any option you offered that
  was not taken.

## When the point is not known

When the BA says the point is not known, not decided yet, or not in their material, add an Open
Question to `contract.yaml`:

```yaml
openQuestions:
  - id: OQ-002
    kind: question
    question: Who may cancel a booking made by someone else?
    relatesTo: [REQ-004]
    raisedBy: Elicit
    resolvedBy: null
```

- `kind` is `missing-document` when the gap is an outside document that does not exist yet, and
  `question` otherwise. (`reviewer-conflict` belongs to Resolve Review.)
- Leave the affected item as it was: missing keys stay missing, inferred parts stay `ai-inferred`.
  Never write your recommendation into the Contract as if it were the answer.
- The one exception is a proposed `none`. When you believe a Field attribute has nothing to
  describe but nobody said so, you may write `none` on an `ai-inferred` Field and raise this Open
  Question with the Field in `relatesTo`:

```yaml
openQuestions:
  - id: OQ-003
    kind: question
    question: Does the meeting title have no fixed format, so any text is accepted?
    relatesTo: [REQ-001.FLD-02]
    raisedBy: Elicit
    resolvedBy: null
```

- When the BA later agrees, the Field becomes `confirmed` and the question is closed by a Decision
  as above. When the BA gives a format, replace the `none` with it.
- Write the question in the configured language, as a full question someone else can answer later.
