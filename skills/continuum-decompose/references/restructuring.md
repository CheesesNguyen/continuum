# Restructuring input into a Contract

These are the rules for turning a BA's material (a document written for people, notes, an Elicit
draft) into a Contract. The aim is a faithful structural copy, not an improvement: every value the
input gives is kept as given, and every gap the input has stays visible. The key names are in
[contract-format.md](contract-format.md).

## Requirements

- One Requirement per capability that can be tested on its own, not per heading. A "Find a room"
  section with a capacity filter and a floor filter, each with its own inputs and checks, is two
  Requirements.
- The same widget or navigation described in several places is one Requirement.
- A rule with no user ("the room list loads within two seconds") is `kind: constraint`, stated only
  through its acceptance criteria, with no `story`.
- A capability the introduction promises but no section specifies is still a Requirement. Never
  invent its acceptance criteria as fact (see Gaps).
- Existing behaviour restated for context stays only as far as the changed screens show it. An
  earlier document it depends on that does not exist is a `missing-document` Open Question.
- Drop global chrome: header, top menu, footer, shell navigation.
- Every Requirement gets a `priority` and an `independentTest`. When the input gives neither, write
  both and mark the Requirement `ai-inferred`.
- A `story.why` the input states once is `stated` for that Requirement only. For the others, write
  a proposed `why`, mark the Requirement `ai-inferred` and raise an Open Question (see Gaps).

## Fields

- A Field is a data item the user sees or enters. A button or a section title is not a Field: the
  button's behaviour is an acceptance criterion, and the title is layout.
- Split a composite row ("room name and floor") into one Field per data item.
- Use the limit key that fits the type (see [contract-format.md](contract-format.md)). A page
  number is an `integer` with `min`; a page size or a "shown when" is an acceptance criterion, not
  a Field attribute.
- A dash in a limits, format or default column is `none`, marked as the input's, only where the
  cell clearly means "not applicable".
- When the input gives a value that contradicts another place in the input (40 characters in the
  table, 60 in a note), keep the value the main text states and raise an Open Question quoting
  both.

Two Fields from this invented input row:

```text
| Field               | Type    | Required | Limits     | Format | Default |
| Meeting title       | Text    | Yes      | 80 chars   | –      | –       |
| Number of attendees | Number  | Yes      | 1 to 20    |        |         |
```

```yaml
fields:
  - id: REQ-002.FLD-01 # every value is in the row; the dashes mean "not applicable"
    name: Meeting title
    type: text
    mandatory: true
    limits: { maxLength: 80 }
    format: none
    default: none
    provenance: stated
  - id: REQ-002.FLD-02 # type, mandatory and limits are in the row
    name: Number of attendees
    type: integer
    mandatory: true
    limits: { min: 1, max: 20 }
    format: none # proposal: the row leaves Format empty; asked in OQ-003
    default: 1 # proposal: the row leaves Default empty; asked in OQ-003
    provenance: ai-inferred
```

FLD-01 is `stated` because the row gives every attribute, the dashes included. FLD-02's row leaves
format and default empty, so those two are proposals: the whole Field is `ai-inferred`, and OQ-003
(under Gaps) asks the BA for both.

## Messages

- Every inline user-facing text (error, notice, placeholder, empty state, dialog title, email) is
  one Message, referred to by ID from the acceptance criteria that show it.
- `ui-text` is fixed interface text a test checks (a placeholder, a hint, a button label the
  behaviour depends on). A caption no test checks stays in the acceptance criterion text. Real
  notifications are `notice`.
- Keep texts exactly as the input writes them, parameters as `{name}`.
- De-duplicate by exact text only. Two texts that differ in wording stay two Messages, and an Open
  Question asks which one holds.
- An email needs `subject` and `body`. Never write "see the design" as content.

```yaml
messages:
  - id: MSG-004
    kind: error
    text: This room is already booked for {start}–{end}.
    provenance: stated
```

## Gaps: proposal plus Open Question

A gap is never a silently missing key. Write a proposal marked `ai-inferred`, so the Gate's form
checks pass and the BA sees what you suggest, and add an Open Question, so the gap stays visible
until the BA decides. The Readiness Gate then reports only `gate/provenance` (what the BA must
confirm) and `gate/open-questions` (what the BA must decide).

This replaces the "as found" habit of leaving a missing attribute missing: that habit fits a test
fixture that records a document's state, not the output of this Slot.

| Gap in the input | What you write | Open Question |
| --- | --- | --- |
| A Field attribute not given | your proposed value, `none` included; Field `ai-inferred` | `question`, naming the Field and the attribute |
| `story.why` not given | your proposed `why`; Requirement `ai-inferred` | `question` |
| A capability promised, never specified | one proposed acceptance criterion, `ai-inferred` | `question`: the input gives no criteria |
| A Message text or email body not given | proposed text; Message `ai-inferred` | `question` |
| A Message no behaviour shows | link it from the acceptance criterion where it most likely appears; that criterion `ai-inferred` | `question`: where is this text shown |
| Two values for the same thing | the value the input's main text states, as written | `question`, quoting both values |
| An outside document that does not exist | nothing invented | `missing-document` |
| A reviewer disagrees with the text | the text as written | `reviewer-conflict` |
| Priority, `independentTest` | your proposal; Requirement `ai-inferred` | none; the BA confirms them in the walk-through |

A proposed `none` is allowed only on an `ai-inferred` Field, and only with its Open Question. A
`none` on a `stated` or `confirmed` Field must come from the input or the BA.

```yaml
openQuestions:
  - id: OQ-003
    kind: question
    question: >-
      The field table gives no format and no default for the number of attendees. I proposed no
      format and a default of 1. Are both right?
    relatesTo: [REQ-002.FLD-02]
    resolvedBy: null
```

- Write the question so the BA can answer it without knowing Continuum. Put the item ID only in
  `relatesTo`.
- One gap repeated on several items is one Open Question whose `relatesTo` lists them all.
- A contradiction no reviewer raised is still an Open Question; say it was found while
  restructuring.
- Keep the Open Question `resolvedBy: null`. Only a confirmed Decision resolves it, in
  `continuum-ba`.

## Review comments

- An unanswered comment becomes an Open Question: `reviewer-conflict` when the text and a reviewer
  (or two reviewers) disagree, `missing-document` when it points to an outside document that does
  not exist, `question` otherwise.
- The same comment on several inputs is one Open Question that relates to every affected item.
- A comment answered in the input becomes a Decision only when the input records who decided and
  why, and only through `continuum decision add`. With no reason written down it stays an Open
  Question.
- A reply that only points elsewhere ("it is in the design file") is not an answer: the question
  stays open.
- Drop a comment addressed to a person ("please update the mockup") that carries no Contract
  content.

## Supporting material and what to drop

- Mockups, diagrams, design links and glossaries go to `supportingMaterial`. Nothing that must hold
  true lives only there.
- A process table that describes existing behaviour and is not a rule is a `note`.
- Drop the cover page, effort table, sign-off page, change history and table of contents.
- Replace example personal data (names, phone numbers, emails) with obviously fake values.
