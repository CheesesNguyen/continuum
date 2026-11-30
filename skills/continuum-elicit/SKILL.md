---
name: continuum-elicit
description: Use when the continuum-ba Workflow Skill hands you the Elicit Slot for a feature, to turn a BA's starting request into a provisional Contract and then close its biggest gaps by asking the BA at most five questions, one at a time, each with a recommended answer and its reason, recording every answer in the repo as soon as it is given.
---

# continuum-elicit: the Elicit Base Skill

Elicit turns a starting request into a draft Contract. You write the draft first, then ask the BA
only what the draft cannot settle on its own, and you write each answer into the repo the moment
it arrives.

This is a Base Skill: it holds method only. **It never changes Workflow state.**

- Never run `continuum step`, `continuum start` or `continuum publish`.
- Never write under `state/` or `versions/`.
- The `continuum-ba` Workflow Skill owns every Step change. When you finish, hand back to it by
  name.

## Inputs and outputs

The Slot Brief from `continuum-ba` names the feature, the starting request and any material the BA
gave. Your output is:

- `.continuum/features/<feature>/contract.yaml`, edited in place, in the format summarised in
  [references/contract-format.md](references/contract-format.md);
- zero or more Decisions, each written by `continuum decision add <feature> --input <file>`;
- nothing else. Never create other files under `.continuum/`.

Read the `language` from `continuum status --json`. Speak to the BA and write every Contract text
in that language. These instructions are in English; the Contract is not.

## Method

### 1. Draft first

Before the first question, write a provisional Contract into `contract.yaml`:

- Set `feature.title`, and `feature.summary` when the request gives enough, in the configured
  language. The skeleton's title is only the feature ID. A title you word yourself does not need a
  question; `feature` has no provenance.
- Split the request into Requirements, one per independently testable capability, not one per
  heading or paragraph. A capability the request promises but never describes is a Requirement
  with no acceptance criteria, so the Gate shows the gap. A rule with no user behind it ("results
  appear within two seconds") is a `constraint` Requirement.
- Fill in what the request or the BA's material says. Mark it `stated`.
- Fill in what you can reasonably infer (a priority, an independent test, the obvious other half of
  a symmetric rule, an EARS pattern). Mark it `ai-inferred`. If any part of an item is inferred,
  the whole item is `ai-inferred`.
- Leave out what you cannot infer. A missing key is honest; the Readiness Gate will report it, and
  that report is your question list.

Then run `continuum check <feature> --json`. Exit 1 (Gate findings only) is expected for a draft.
Exit 2 means the file is invalid: fix the schema problem before you ask anything.

### 2. Choose the questions

Build a candidate list from two sources: the Gate findings, and the coverage scan in
[references/taxonomy.md](references/taxonomy.md). Then cut it down:

- Drop anything the request or the material already answers.
- Drop facts you can look up yourself (the code, files in the repo). Look them up instead. Only
  decisions go to the BA.
- Drop points you can infer safely. Write them as `ai-inferred`; the BA confirms them later in
  `continuum-ba`, and that walk-through does not count against your five questions.
- Rank what is left by impact times uncertainty: a point that changes whether an acceptance
  criterion passes or fails, or where the scope ends, beats wording or layout.
- Keep the top five at most. Do not show the BA the queue.

If nothing worth asking is left, say so in one sentence and go to step 5.

### 3. Ask one question at a time

Ask at most **five questions** in the whole session. Each message holds exactly one question block
and nothing else, except at most one short sentence before it saying what you recorded from the
previous answer.

The question block is fixed. The scorer and the BA both rely on it:

```text
[Q<n>]
vi: Câu hỏi: … / Đề xuất: … / Lý do: …
en: Question: … / Recommended: … / Reason: …
```

- `[Q<n>]` stands alone on its own line. `n` starts at 1 and counts up across the session; it
  never restarts.
- Then the three labels for the configured language, in that order, each starting its own line:
  the `vi` labels for `language: vi`, the `en` labels for `language: en`. Use one language's labels
  only, never both.
- None of the three texts is empty. Write them in the configured language.
- The question is a full question that a BA can answer without knowing Continuum. Never use an ID
  or a heading as the question; you may add the item ID in brackets at the end.
- The recommendation is a concrete answer to this question: a value, an option or a yes or no. It
  is never "it depends", "your choice" or a restatement of the question. Phrase the question so the
  BA can agree to the recommendation with a single word.
- The reason says in one or two sentences why you recommend it, tied to this feature.

Two filled-in blocks, for an invented meeting-room booking app:

```text
[Q1]
Question: How long may a single room booking last? (REQ-002)
Recommended: At most 4 hours; longer bookings are refused with an error message.
Reason: Without an upper limit one team can hold a room all day, and the limit decides which booking-length tests pass.
```

```text
[Q2]
Câu hỏi: Khi người đặt phòng hủy lịch, hệ thống có gửi email cho những người được mời không? (REQ-004)
Đề xuất: Có, gửi email thông báo hủy cho mọi người được mời ngay khi lịch bị hủy.
Lý do: Người được mời cần biết phòng đã trống để không đến nhầm, và email này cần tiêu đề và nội dung riêng trong Contract.
```

Never ask a second question in the same message, and never list the questions to come.

### 4. Record each answer at once

Record the answer before you ask the next question. The rules are in
[references/recording.md](references/recording.md). In short:

- **The BA accepts the recommendation** ("yes", "ok", "as you suggest"): write it into
  `contract.yaml`; the items it covers become `confirmed`.
- **The BA gives their own answer:** write their words; the items it covers become `stated`.
- **The answer settles a choice and gives a reason** (an option over another, a value the input
  did not give, an Open Question closed, listed in its `resolves`): also write a Decision with
  `continuum decision add <feature> --input <file>`.
- **The BA says the point is not known, not decided, or not in their material:** add an Open
  Question for it. Never fill the gap with your recommendation.
- **The answer is unclear or only partly answers:** record the part that is clear and turn the rest
  into an Open Question. Do not ask the same point again; a re-ask counts as a question.

Never write `stated` for something the BA or the input did not say. The literal `none` on a
`stated` or `confirmed` Field means the BA or the input said there is nothing to describe. You may
propose `none` yourself only on an `ai-inferred` Field, and only together with an Open Question
that asks the BA about it (see [references/recording.md](references/recording.md)).

After each write, run `continuum check <feature> --json` and fix any exit 2 at once.

### 5. Hand back

Stop when five questions are asked, when nothing worth asking is left, or when the BA says to stop.
Then tell the BA briefly, in the configured language:

- what you recorded, by item ID;
- which items are still `ai-inferred` and will be confirmed with them later;
- which Open Questions are open.

Then hand back: "Elicit is done; continue with the continuum-ba skill." Never move the Step
yourself.

## Rules that always hold

- Draft first; never open with a question.
- Five questions at most, one per message, each in the fixed question block.
- Every answer is in the repo before the next question.
- Provenance is honest: `stated` only for what a person said, `confirmed` only after the BA agreed,
  `ai-inferred` for everything you wrote yourself.
- Unknown points become Open Questions, never guesses.
- Use the terms below exactly, and no synonyms for them.

## Terms

- **Contract:** the structured requirement for one feature, in `contract.yaml`.
- **Requirement:** one independently testable capability, or a `constraint`.
- **Acceptance criterion:** one testable condition of a Requirement, stored as EARS parts.
- **Field:** a data item the user sees or enters, described by five attributes.
- **Message:** a user-facing text (error, notice, email, interface text).
- **Open Question:** a point the BA could not settle and you could not reasonably infer. It
  blocks the Readiness Gate until a Decision resolves it. Never call it "TBD" or an assumption.
- **Decision:** a recorded resolution: what, who raised it, who decided, why, what was rejected.
- **Provenance:** where an item came from: `stated`, `ai-inferred` or `confirmed`.
- **Readiness Gate:** the checks `continuum check` runs before a Contract can be ready.
- **Slot Brief:** what `continuum-ba` hands you: inputs, required output, where to write it.
- **Workflow state:** the current Step of the BA Workflow, which only `continuum-ba` changes.
- This skill never changes Workflow state: never run `continuum step`, `continuum start` or
  `continuum publish`.
