# From review comment to Decision

Detailed rules for steps 3, 4 and 6 of `continuum-resolve-review`. The keys are listed in
[decision-format.md](decision-format.md). The examples use an
invented meeting-room booking app, feature `room-booking`, reviewed at `v1`.

## The Decision draft

Write the draft with the file-write tool to `.continuum/.work/decision-draft.yaml`, a scratch
folder that is never committed. Reuse that one path for every draft, overwriting the
last one. Never put a draft anywhere else under `.continuum/`: the CLI reads every `.yaml` file there. Never
paste the BA's words into a command line. Then run
`continuum decision add <feature> --input .continuum/.work/decision-draft.yaml --json`. The command adds `schemaVersion`, `id`,
`feature` and `createdAt` itself; never write those four keys into the draft.

| Key          | What to put in it                                                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `what`       | What was decided, as one plain sentence a reviewer can check against the Contract. Name the value or behaviour, not "comment C2 was resolved".         |
| `raisedBy`   | The comment's author or role, as the BA gave it.                                                                                                       |
| `decidedBy`  | Who decided, as the BA says: the BA, the business owner, a Required Reviewer. Never yourself.                                                         |
| `why`        | The BA's reason, in their words where possible. No reason means no Decision: make it an Open Question instead.                                         |
| `rejected`   | Each option the BA turned down, as `{ option, why }`. Leave it out when none was named; never make up options.                                         |
| `relatesTo`  | The item IDs the comment is anchored on, plus every item you add or edit for it. Only Contract item IDs, never `feature`.                              |
| `resolves`   | The Open Question IDs this Decision settles, if any.                                                                                                   |
| `provenance` | `stated` when the BA said the decision in their words; `confirmed` when the BA agreed to a wording you proposed. Never `ai-inferred` for a settled one. |

If `decision add` exits 2, read the error's `rule` and fix the draft. `integrity/dangling-reference`
means an ID in `relatesTo` or `resolves` does not exist: add the item to `contract.yaml` first, or
correct the ID. Nothing is written on exit 2, so retry with the fixed draft.

## Editing the Contract

- Make the edit the Decision describes, and nothing more. An edit no comment asked for belongs to
  an Update, not to Resolve Review.
- Keep item IDs. A changed AC keeps its ID; a new AC gets the next free ID in its Requirement
  (`REQ-NNN.AC-NN`). Never reuse a deleted ID.
- Provenance of an edited item: `stated` when the BA gave the content, `ai-inferred` when you
  wrote it from the BA's decision, `confirmed` only after the BA agreed to your wording.
- Never set provenance from `ai-inferred` to `confirmed` as a side effect of another edit. If the
  BA confirms an item while answering a comment, that is part of the same Decision.
- Every Message a new or changed AC refers to must exist in `messages` and be listed in that AC's
  `messages`.

## When a comment is not settled

Signs that the comment is not settled:

- the BA says "not decided", "we don't know yet", "waiting on" someone or something;
- the BA's answer covers only part of the comment;
- the BA gives a decision but no reason, and cannot give one when asked.

For a partial answer, record the settled part as a Decision for that comment, and add an Open
Question for the rest that names the same comment in its `raisedBy`. This is the only case where
one comment leads to both: the Decision covers what was decided, the Open Question what was not.

The Open Question:

```yaml
- id: OQ-003
  kind: question
  question: Can a booking repeat every week, and if so, for how many weeks at most?
  relatesTo: [REQ-001]
  raisedBy: Office manager (review comment C3 on v1)
  resolvedBy: null
```

## Worked example: one comment, start to finish

The reviewed version is `v1`. It has this AC:

```yaml
- id: REQ-001.AC-01
  pattern: unwanted
  condition: the booking is longer than 4 hours
  response: refuse the booking and show MSG-001
  messages: [MSG-001]
  provenance: stated
```

**Comment C1** (Facilities manager, anchored on REQ-001.AC-01): "When a long booking is refused,
is the slot kept for the employee or left free?"

**Ask.** "What was decided about C1, and why? My reading is that the comment asks whether a
refused booking holds the slot. Would any test that passed on v1 now fail, or the other way
round?"

**BA answers.** "Left free, nothing is saved. That's what refusing already meant; we just never
wrote it down. No test changes. We did think about holding the slot for 10 minutes, but nobody
asked for it."

**Draft** (written to `.continuum/.work/decision-draft.yaml`):

```yaml
what: When a booking longer than 4 hours is refused, nothing is saved and the slot stays free for others.
raisedBy: Facilities manager (review comment C1 on v1)
decidedBy: BA
why: Refusing a booking already meant saving nothing; the wording only makes it explicit.
rejected:
  - option: Hold the slot for the employee for 10 minutes so they can rebook a shorter one
    why: Nobody asked for it; it would add a new rule.
relatesTo: [REQ-001.AC-01]
provenance: stated
```

Run `continuum decision add room-booking --input .continuum/.work/decision-draft.yaml --json`. It returns the new ID, for
example `DEC-20261130-8c7f`.

**Edit** `contract.yaml`:

```yaml
response: refuse the booking, save nothing, keep the slot free and show MSG-001
```

Run `continuum check room-booking --json`, then go on to C2. C1's line in the comment map is
`C1 → DEC-20261130-8c7f, intended class: clarification`.

**After publish.** `continuum-ba` publishes `v2` and hands the Slot back, with the comment map in
the Slot Brief. Run
`continuum diff room-booking v1 v2 --json`. The entry for the AC reads:

```json
{
  "itemId": "REQ-001.AC-01",
  "change": "modified",
  "aspects": ["response"],
  "outcome": "change"
}
```

The default table calls any AC edit a Change, but the BA called C1 a Clarification. Tell the BA:
"The new wording of REQ-001.AC-01 counts as a Change by default, which would need fresh Sign-off.
You said no test result moves, so I propose recording it as a Clarification. Do you agree?"

The BA agrees. **Classification draft** (written to the same path, replacing the first):

```yaml
what: The rewording of REQ-001.AC-01 from v1 to v2 is a Clarification.
raisedBy: Facilities manager (review comment C1 on v1)
decidedBy: BA
why: A refused booking already saved nothing in v1, so every test gives the same result on v2.
relatesTo: [REQ-001.AC-01]
provenance: confirmed
classification:
  from: v1
  to: v2
  items: [REQ-001.AC-01]
  outcome: clarification
```

Run `continuum decision add room-booking --input .continuum/.work/decision-draft.yaml --json`, then run the diff
again. The item now shows `"outcome": "clarification"` and `"decidedBy"` with the new Decision's
ID.

## Classification Decisions

- Write one only where the comment's intended class differs from the default class, and only after
  the BA has answered.
- `from` is the reviewed version and `to` the new one. Both must be published; a draft cannot be
  named.
- `items` lists only items that differ in that diff and belong to this comment. A comment's items
  never go into another comment's classification Decision.
- One classification Decision per comment, separate from the comment's first Decision: the first
  records what was decided, the second records its class for this pair of versions.
- `provenance: confirmed` when the BA agreed with your proposed class; `stated` when the BA named
  the class unprompted. An `ai-inferred` one never applies.
- A Change can be downgraded to a Clarification only with a stated reason that no pass/fail
  outcome moves. If the BA is unsure, keep the default.

## Common mistakes

| Mistake                                                        | Do instead                                                                  |
| -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| One Decision for "C2 and C4, both about room capacity"         | Two Decisions, both relating to the same items                              |
| Writing your own reading of a comment as the decision          | Ask the BA; if they cannot settle it, an Open Question                      |
| Recording the Decision but leaving `contract.yaml` unchanged   | Edit the Contract to match; a Change with no edit fails the diff            |
| Writing "Change" or "Clarification" in `what` and stopping     | The class comes from `diff`; correct it only with a classification Decision |
| Running the publish yourself to get the new version            | Hand back to `continuum-ba`, which publishes                                |
| Answering a comment the BA could not answer, to close the Gate | Leave the Open Question open; the Gate failing on it is the honest result   |
