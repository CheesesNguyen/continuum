# Acceptance criteria as EARS parts

An acceptance criterion is stored as a `pattern` plus named parts, never as one sentence. The
Readiness Gate rule `gate/ears-parts` needs exactly the parts the pattern uses: a missing or blank
part fails, and so does a part the pattern does not use.

## The patterns and their parts

| Pattern | Use when the source says | Needs | Must not use | Rendered |
| --- | --- | --- | --- | --- |
| `ubiquitous` | something always holds | `response` | `trigger`, `state`, `condition`, `feature` | The system shall ‹response›. |
| `event` | an action, then a result | `trigger`, `response` | `state`, `condition`, `feature` | When ‹trigger›, the system shall ‹response›. |
| `state` | while a situation lasts, something holds | `state`, `response` | `trigger`, `condition`, `feature` | While ‹state›, the system shall ‹response›. |
| `unwanted` | if something is missing, wrong or fails | `condition`, `response` | `trigger`, `state`, `feature` | If ‹condition›, then the system shall ‹response›. |
| `optional` | only where an option or capability exists | `feature`, `response` | `trigger`, `state`, `condition` | Where ‹feature›, the system shall ‹response›. |
| `complex` | two or more of trigger, situation, condition, option | `response` and at least two of `trigger`, `state`, `condition`, `feature` | nothing | Where, while, when, then if … then, before the response |

- Parts hold phrases, not sentences. The CLI adds "When", "While", "If … then", "Where" and "the
  system shall" when it renders, in the Contract language. Never repeat those keywords inside a
  part.
- `messages` may appear on any pattern. List the ID of every Message the behaviour shows; Message
  links are never read from the text.
- A scope or role qualifier ("for a user who has no booking yet") is a `state` part. If it also
  needs a trigger, use `complex`. Never invent a key for scope or role.

## One condition, one behaviour

- A sentence with several clauses becomes one acceptance criterion per clause.
- "Hover shows the hint, click copies the value" is two acceptance criteria.
- A new acceptance criterion goes at the end of its Requirement's list, so existing IDs never
  change.
- Behaviour hidden in a field table ("shown when…", "refused above…", "selected by default") is
  lifted into acceptance criteria. The Field keeps only its five data attributes.
- A rule repeated for several inputs is stated once per Requirement, so a Defect can name one
  input. A free-standing rule block ("allowed characters") becomes `ubiquitous` acceptance
  criteria in the Requirement that owns the input, one per data type.
- Behaviour stated with no trigger ("each row has a checkbox") joins the acceptance criterion of
  the event that shows it; with no such event, use `state` or `ubiquitous`.
- Example values inside a rule (a sample room code) stay in the text as examples.
- Drafting notes ("no limit given", "the document has two texts") never go into a part. They go
  into the Open Question that tracks the gap.

## The other half of a symmetric rule

When the source gives only one half ("the Book button is shown when the room is free"), you may add
the other half ("the Book button is hidden when the room is taken") as its own acceptance
criterion, marked `ai-inferred`. Never mark it `stated`.

## Examples (meeting-room booking app)

```yaml
acceptanceCriteria:
  - id: REQ-002.AC-01
    pattern: event
    trigger: the user selects a free time slot and confirms the booking
    response: save the booking and show MSG-003
    messages: [MSG-003]
    provenance: stated
  - id: REQ-002.AC-02
    pattern: unwanted
    condition: the selected slot overlaps an existing booking of the same room
    response: refuse the booking and show MSG-004
    messages: [MSG-004]
    provenance: stated
  - id: REQ-002.AC-03
    pattern: state
    state: the user has no confirmed booking yet
    response: show the empty-list text MSG-005 on the My bookings page
    messages: [MSG-005]
    provenance: stated
  - id: REQ-002.AC-04
    pattern: optional
    feature: the room has a video screen
    response: show the screen icon next to the room name
    provenance: stated
  - id: REQ-002.AC-05
    pattern: complex
    state: the booking starts in less than 15 minutes
    trigger: the organiser cancels it
    response: release the room at once and notify every invitee by MSG-006
    messages: [MSG-006]
    provenance: ai-inferred
  - id: REQ-002.AC-06
    pattern: ubiquitous
    response: show booking times in the room's local time zone
    provenance: stated
```

Common mistakes the Gate reports as `gate/ears-parts`:

- an `event` with a `condition` instead of a `trigger`;
- an `unwanted` with no `condition`, because the failure was folded into `response`;
- a `complex` with only one of `trigger`, `state`, `condition`, `feature`; use the single-clause
  pattern instead;
- a blank part (`trigger: ""` or whitespace) left as a placeholder.
