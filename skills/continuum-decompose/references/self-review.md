# Self-review and the Gate

Review the whole Contract before `continuum check`. The Gate checks form; this review checks what
the Gate cannot. Go through each list, fix what you can from the input, and turn what you cannot
settle into an Open Question.

## Split check

For every Requirement, ask: could a tester fail one half of it and pass the other half? If yes,
split it along that line, giving the new Requirement the next free ID and moving its acceptance
criteria, Fields and Message links with it.

- Look hardest at a Requirement with more than about six acceptance criteria, or with acceptance
  criteria on several screens or for several actors.
- An approval and a rejection, a create and a view, an action and the notification it sends are
  usually separate Requirements.
- Then check the other way: no Requirement holds just one acceptance criterion that is really a
  case of a neighbour's capability (an empty-input case, a too-long case). Merge those back into
  the capability they test.
- Count the capabilities in the input (screens, actors, outcomes, notifications) and compare with
  your Requirement count. Far fewer Requirements than capabilities means you merged too much.

## Ambiguity

- Every acceptance criterion has one observable outcome a tester can pass or fail. Words like
  "quickly", "appropriate", "user-friendly", "etc." or "and so on" with no number or list are
  ambiguous. Use the input's number if it gives one; otherwise raise an Open Question.
- Each `response` says what the system does, not what the user should do.
- A pronoun or "it" in a part points to one clear thing.
- Every Field name matches the name the user sees.

## Duplication

- No two acceptance criteria express the same rule. Keep one and drop the other.
- No two Requirements share most of their acceptance criteria. Merge them or move the shared rule
  to the Requirement that owns the input.
- No two Messages have exactly the same text. Texts that differ only in wording stay separate, with
  an Open Question.

## Conflict

- No two acceptance criteria give different outcomes for the same situation.
- No acceptance criterion contradicts a Field attribute (for example a criterion that refuses 80
  characters while the Field allows 100).
- No value differs from the input. Compare every length, size, allowed value, default and Message
  text against the input word for word.
- A conflict inside the input itself is kept as the input states it and raised as an Open Question.

## Coverage gaps

- Every capability in the input has a Requirement; every Requirement has at least one acceptance
  criterion.
- Every Field, limit and Message text in the input is in the Contract.
- Every Message is listed in at least one acceptance criterion's `messages`, and every ID listed
  there exists.
- Every unwanted case the input names (empty, too long, taken, not allowed) has an `unwanted`
  acceptance criterion.
- Every gap is an Open Question with `relatesTo`, never a silently missing key.

## Provenance

- Nothing is `stated` that the input or the BA did not say.
- Every item that holds any proposal of yours is `ai-inferred`, including Requirements whose
  `priority`, `independentTest` or `why` you wrote.
- On a `stated` or `confirmed` Field, `none` appears only where the input or the BA says not
  applicable.
- A `none` you proposed sits on an `ai-inferred` Field, and an Open Question names that Field and
  that attribute in `relatesTo` and in its text.
- Every proposed value, `none` included, has its Open Question; no proposal hides in a `stated`
  item.

## Fixing `continuum check` findings

Run `continuum check <feature> --json`. Fix in this order: `invalid` findings first (exit 2), then
Gate findings (exit 1).

| Rule | Fix |
| --- | --- |
| `schema/invalid` | Correct the key or value at the path: an unknown key, a bad ID, a bad enum value, empty text |
| `yaml/syntax`, `yaml/duplicate-key` | Fix the YAML at the reported line |
| `integrity/duplicate-id` | Give the second item the next free ID |
| `integrity/id-prefix` | Number the acceptance criterion or Field under its own Requirement |
| `integrity/dangling-reference` | Correct the ID in `relatesTo`, or add the missing item |
| `gate/ears-parts` | Fill the missing part, remove the part the pattern does not use, or change the pattern (see `ears.md`) |
| `gate/requirement-coverage` | Add the missing acceptance criterion, `priority`, `independentTest` or story part, as a proposal marked `ai-inferred`, with an Open Question when the input is silent |
| `gate/field-complete` | Add the missing attribute: the input's value (or the input's "not applicable" as `none`) as `stated`, or a proposal, `none` included, on an `ai-inferred` Field with its Open Question; fix `limits: {}` or a limit that does not fit the type |
| `gate/message-refs` | Add the missing Message, link an unused Message from the acceptance criterion that shows it, or add the missing `text`, `subject` or `body` |
| `gate/provenance` | Leave it. The BA confirms these items with `continuum-ba` |
| `gate/open-questions` | Leave it. Only a confirmed Decision resolves an Open Question |

Never quiet a finding by changing provenance, writing a `none` with no Open Question or deleting the item the finding
names. Repeat the check until only `gate/provenance` and `gate/open-questions` remain, or it exits
0.
