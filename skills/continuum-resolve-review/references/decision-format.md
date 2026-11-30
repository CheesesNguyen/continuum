# Decision and Open Question format

The keys this skill writes, in short. For the exact machine shape, run `continuum schema export`;
it prints every format as JSON Schema. `continuum check <feature> --json` and
`continuum decision add` report any key that is wrong.

## Decision draft

You write only the draft. `continuum decision add <feature> --input <file> --json` adds
`schemaVersion`, `id`, `feature` and `createdAt`, and writes
`.continuum/features/<feature>/decisions/DEC-YYYYMMDD-xxxx.yaml`. Never write those four keys
yourself, and never write a Decision file by hand.

| Key              | Required | Content                                                                    |
| ---------------- | -------- | -------------------------------------------------------------------------- |
| `what`           | yes      | What was decided, as text                                                  |
| `raisedBy`       | yes      | Who raised the point: for a review comment, its author or role             |
| `decidedBy`      | yes      | Who decided, as the BA says                                                |
| `why`            | yes      | The reason. No reason, no Decision: the point stays an Open Question       |
| `provenance`     | yes      | `stated`, `confirmed` or `ai-inferred`                                     |
| `rejected`       | no       | A list of `{ option, why }`: options turned down, and why                  |
| `resolves`       | no       | Open Question IDs (`OQ-NNN`) this Decision closes                          |
| `relatesTo`      | no       | Contract item IDs (`REQ-NNN`, `REQ-NNN.AC-NN`, `REQ-NNN.FLD-NN`, `MSG-NNN`) |
| `classification` | no       | `{ from, to, items, outcome }`; see below                                  |

- An `ai-inferred` Decision resolves nothing and classifies nothing.
- Every ID in `resolves` and `relatesTo` must exist in `contract.yaml` or in a published version.
- Once a version lists a Decision, it is never edited or deleted. A new resolution is a new
  Decision.

### `classification`

- `from` and `to`: two published versions (`v<N>`), never the draft. `continuum diff` applies the
  Decision only when it compares exactly that pair.
- `items`: the items it decides. Each must differ between the two versions. Besides item IDs, the
  word `feature` names an edit to the feature title or summary.
- `outcome`: `change` or `clarification`.
- When several classification Decisions list the same item for the same pair, the latest
  `createdAt` wins.

## Open Question

An entry in the `openQuestions` list of `contract.yaml`. You edit it in place.

| Key          | Required | Content                                                             |
| ------------ | -------- | ------------------------------------------------------------------- |
| `id`         | yes      | `OQ-NNN`: the highest existing number plus one; never reuse one     |
| `kind`       | yes      | `question`, `missing-document` or `reviewer-conflict`               |
| `question`   | yes      | The open point as a full question                                   |
| `relatesTo`  | no       | Contract item IDs it is about                                       |
| `raisedBy`   | no       | Who raised it                                                       |
| `resolvedBy` | no       | The ID of the Decision that closes it, or `null` while it is open   |

Use `missing-document` when the point waits on a document that does not exist yet, and
`reviewer-conflict` when two reviewers disagree.

**Closing an Open Question takes both sides.** The Decision lists the question in `resolves`, and
the question's `resolvedBy` names that Decision. The Readiness Gate clears the question only when
both hold and the Decision is not `ai-inferred`. A `reviewer-conflict` question also needs the
Decision to name who decided, in `decidedBy`.
