# Contract format, in short

What you need to write a valid `contract.yaml` and a valid Decision draft. For the exact shape of
every format, run `continuum schema export`; it prints each one as JSON Schema. `continuum check`
names the rule behind every problem it finds.

## General rules

- YAML, one document per file. Unknown keys are invalid. Every text must have a visible character.
- Booleans are `true` and `false` (never `yes` or `no`). Dates stay strings.
- **Provenance** is one of `stated` (a person said it in words), `ai-inferred` (you wrote it and the
  BA has not agreed yet) or `confirmed` (you wrote it and the BA agreed). If any part of an item is
  inferred, the whole item is `ai-inferred`.
- **IDs:** `REQ-001`; acceptance criteria `REQ-001.AC-01`; Fields `REQ-001.FLD-01`; Messages
  `MSG-001`; Open Questions `OQ-001`; Supporting material `SUP-001`. The next ID is the highest
  existing number plus one; gaps are never refilled. Decision IDs come from the CLI only.

## `contract.yaml`

Top-level keys, all required: `schemaVersion: 1`, `feature`, `requirements`, `messages`,
`supportingMaterial` and `openQuestions`. The four lists may be empty (`[]`) but never missing.

```yaml
schemaVersion: 1
feature:
  id: room-booking # equals the folder name; never change it
  title: Meeting-room booking # in the configured language
  summary: Employees book meeting rooms by the hour. # optional
requirements: []
messages: []
supportingMaterial: []
openQuestions: []
```

### Requirement

- Required: `id`, `kind` (`story` or `constraint`), `provenance`, `acceptanceCriteria` (a list).
- Optional: `title`, `story` (`who`, `what`, `why`), `priority` (`P1`, `P2` or `P3`),
  `independentTest` (how to test it alone), `fields`.
- The Readiness Gate (the check a Contract must pass before it is ready) also wants at least one
  acceptance criterion, a `priority`, an `independentTest`, and for a `story` all of `who`, `what`
  and `why`. A `constraint` (a response time, an opening-hours rule) has no story; it is stated only
  through its acceptance criteria.

### Acceptance criterion (EARS parts)

Stored as a `pattern` plus named parts, never as one sentence. Required: `id`, `pattern`,
`provenance`. `messages` (Message IDs the criterion shows) is allowed on every pattern.

| `pattern` | Needs exactly | Reads as |
| --- | --- | --- |
| `ubiquitous` | `response` | The system shall ‹response›. |
| `event` | `trigger`, `response` | When ‹trigger›, the system shall ‹response›. |
| `state` | `state`, `response` | While ‹state›, the system shall ‹response›. |
| `unwanted` | `condition`, `response` | If ‹condition›, then the system shall ‹response›. |
| `optional` | `feature`, `response` | Where ‹feature›, the system shall ‹response›. |
| `complex` | `response` and two or more of `trigger`, `state`, `condition`, `feature` | Clauses in the order where, while, when, if. |

A part the pattern does not list is an error, and so is a blank part. One condition and one
behaviour per criterion.

### Field

A data item the user sees or enters. A button or a heading is not a Field.

- Required: `id`, `name`, `type`, `provenance`.
- `type` is one of `text`, `number`, `integer`, `decimal`, `boolean`, `date`, `datetime`, `time`,
  `email`, `phone`, `enum`, `file`, `reference`, `list`.
- The Gate wants all five attributes: `type`, `mandatory` (`true` or `false`), `limits`, `format`,
  `default`.
- `limits` is `none` or an object with keys that fit the type: `minLength` and `maxLength` (text,
  email, phone); `min` and `max` (number, integer, decimal, date, datetime, time); `maxItems`
  (list); `maxSizeMb` (file); `allowed` (enum, list). `limits: {}` fails.
- `limits`, `format` and `default` may be the literal `none`, meaning there is nothing to describe.
  A missing key means not described yet. See [recording.md](recording.md) for when you may write
  `none`.

### Message

- Required: `id`, `kind`, `provenance`. `kind` is `error`, `notice`, `email` or `ui-text` (fixed
  interface text a test checks, such as a placeholder or a button label).
- `error`, `notice` and `ui-text` need `text`. `email` needs `subject` and `body` (Markdown);
  `to` and `cc` are optional.
- Every Message must be listed in the `messages` of at least one acceptance criterion, and every ID
  listed there must exist. Parameters are written `{name}`.

### Supporting material

Mockups, links and background. Required: `id`, `kind` (`link`, `image`, `document`, `note`),
`title`; optional `ref`, `version`, `note`. No provenance, never checked by the Gate, so nothing
that must hold true may live only here.

### Open Question

A point the BA could not settle and you could not reasonably infer.

- Required: `id`, `kind`, `question`. `kind` is `question`, `missing-document` (an outside document
  a Requirement depends on does not exist yet) or `reviewer-conflict`.
- Optional: `relatesTo` (Contract item IDs), `raisedBy`, `resolvedBy` (a Decision ID, or `null`).
- It blocks the Gate until `resolvedBy` names a Decision that lists this question in its
  `resolves` and is not `ai-inferred`.

## Decision draft

A Decision records how a point was settled. You write only the draft; `continuum decision add`
adds `schemaVersion`, `id`, `feature` and `createdAt` and writes the file.

- Required: `what`, `raisedBy`, `decidedBy`, `why`, `provenance`.
- Optional: `rejected` (a list of `{ option, why }`), `resolves` (Open Question IDs this Decision
  closes), `relatesTo` (Contract item IDs).
- Every ID in `resolves` and `relatesTo` must already exist in `contract.yaml` or a published
  version.
- An `ai-inferred` Decision resolves nothing. A decision with no reason is not a Decision; it stays
  an Open Question.
- Once published, a Decision is never edited. A new resolution is a new Decision.
