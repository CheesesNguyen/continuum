# The Contract format, in short

This is what you need to write `contract.yaml` and Decision drafts that `continuum check` accepts.
For the exact machine shape of every format, run `continuum schema export`; it prints JSON Schema
and works in any repo.

## General rules

- YAML, one document per file, `schemaVersion: 1` at the top.
- Unknown keys are refused (`schema/invalid`). Write only the keys listed here.
- Text values must hold at least one visible character. Never leave a key with an empty string;
  leave the key out instead.
- Provenance is one of `stated` (a person said it), `ai-inferred` (you wrote it, not yet agreed)
  or `confirmed` (you proposed it and the BA agreed). If any part of an item is inferred, the
  whole item is `ai-inferred`.

## Top level of `contract.yaml`

All six keys are required. The four lists may be empty (`[]`) but never missing.

```yaml
schemaVersion: 1
feature:
  id: room-booking # equals the feature folder name
  title: Book a meeting room
  summary: Employees book free meeting rooms by the half hour. # optional
requirements: []
messages: []
supportingMaterial: []
openQuestions: []
```

## IDs

| Item | Pattern | Example |
| --- | --- | --- |
| Requirement | `REQ-NNN` | `REQ-003` |
| Acceptance criterion | `<requirement>.AC-NN` | `REQ-003.AC-02` |
| Field | `<requirement>.FLD-NN` | `REQ-003.FLD-01` |
| Message | `MSG-NNN` | `MSG-007` |
| Open Question | `OQ-NNN` | `OQ-002` |
| Supporting material | `SUP-NNN` | `SUP-001` |

Numbers are zero-padded. A new ID is the highest existing number of its kind plus one; gaps are
never refilled and IDs are never reused. Acceptance criterion and Field IDs start with the ID of
the Requirement that holds them.

## Requirement

| Key | Required | Content |
| --- | --- | --- |
| `id`, `kind`, `provenance` | yes | `kind` is `story` or `constraint` |
| `acceptanceCriteria` | yes | list; the Gate needs at least one |
| `title` | no | short name |
| `story` | no | `who`, `what`, `why`; the Gate needs all three for a `story` |
| `priority` | no | `P1`, `P2` or `P3`; the Gate needs it |
| `independentTest` | no | how to test this Requirement alone; the Gate needs it |
| `fields` | no | list of Fields |

## Acceptance criterion

`id`, `pattern` and `provenance` are required. The parts are `trigger`, `state`, `condition`,
`feature` and `response`; which ones a pattern needs is in [ears.md](ears.md). `messages` lists
the IDs of the Messages the behaviour shows; it is allowed on every pattern.

## Field

`id`, `name`, `type` and `provenance` are required by the schema. The Gate needs all five
attributes:

| Attribute | Values |
| --- | --- |
| `type` | `text`, `number`, `integer`, `decimal`, `boolean`, `date`, `datetime`, `time`, `email`, `phone`, `enum`, `file`, `reference`, `list` |
| `mandatory` | `true` or `false` |
| `limits` | `none`, or an object (below) |
| `format` | `none`, or a text such as `HH:MM` |
| `default` | `none`, or a text, number or boolean |

Limit keys must fit the type, and `limits: {}` fails the Gate:

| Key | Types |
| --- | --- |
| `minLength`, `maxLength` | `text`, `email`, `phone` |
| `min`, `max` | `number`, `integer`, `decimal`, `date`, `datetime`, `time` |
| `maxItems` | `list` |
| `maxSizeMb` | `file` |
| `allowed` | `enum`, `list` (a list of the values users see) |

A missing key means "not described yet". The literal `none` means "there is nothing to describe".

## Message

`id`, `kind` and `provenance` are required. `kind` is one of:

| Kind | Use | The Gate needs |
| --- | --- | --- |
| `error` | an error shown to the user | `text` |
| `notice` | a confirmation or information | `text` |
| `ui-text` | fixed interface text a test checks: placeholder, hint, button label | `text` |
| `email` | an email the system sends | `subject` and `body`; `to` and `cc` are optional |

Every Message must be listed in at least one acceptance criterion's `messages`. Parameters are
written `{name}` and kept as written.

## Supporting material

`id`, `kind` (`link`, `image`, `document` or `note`) and `title` are required; `ref`, `version`
and `note` are optional. It carries no provenance and the Gate never checks it, so nothing that
must hold true may live only there.

## Open Question

| Key | Required | Content |
| --- | --- | --- |
| `id`, `kind`, `question` | yes | `kind` is `question`, `missing-document` or `reviewer-conflict` |
| `relatesTo` | no | the IDs of the items it concerns |
| `raisedBy` | no | who raised it |
| `resolvedBy` | no | a Decision ID, or `null` while open |

An Open Question blocks the Gate until `resolvedBy` names a Decision that lists it in `resolves`
and is not `ai-inferred`. A `reviewer-conflict` also needs that Decision to name `decidedBy`.
Decompose leaves every Open Question it raises at `resolvedBy: null`.

## Decision

A Decision is one file, written only by `continuum decision add <feature> --input <file>`. Never
write the Decision file yourself. The draft holds:

| Key | Required | Content |
| --- | --- | --- |
| `what`, `raisedBy`, `decidedBy`, `why` | yes | text; no reason means no Decision, so it stays an Open Question |
| `provenance` | yes | `ai-inferred` Decisions resolve nothing |
| `resolves` | no | the Open Question IDs it closes |
| `relatesTo` | no | Contract item IDs |
| `rejected` | no | list of `{ option, why }` |

The command adds the ID, the feature and the time. It never edits `contract.yaml`: after it runs,
set the Open Question's `resolvedBy` to the new ID yourself.
