# Language (D9)

One setting, `language` in the repo's Continuum config, decides the language of the
conversation and of the Contract. It is `vi` or `en`.

## Where to read it

Read `data.language` from `continuum status --json`. Never read the config file for it. On a repo
with no Continuum files yet, `continuum start <feature> --language <vi|en> --json` (with
`--synced` after a sync plan) creates the config: choose the language the BA writes in, and say
which one you chose.

## What it governs

- **Everything you say to the BA**: questions, explanations, failure messages, confirmations.
- **Every Contract text value you or a Slot skill write**: titles, story parts, acceptance
  criterion parts, Field names and formats, Message texts, Open Questions, Decision `what` and
  `why`.
- **What stays as it is, in any language:** IDs (`REQ-001.AC-01`, `MSG-003`), YAML keys, enum
  values (`event`, `ai-inferred`, `P1`), file paths, command names, and text the BA quoted
  verbatim, such as a message text they want kept exactly.
- **What is always English:** these instructions, Slot Briefs, the commit message and pull
  request body the CLI writes, and the CLI's own output.

If the BA switches language in the conversation, answer in the language they use, but keep
Contract text in the configured language and mention the setting once.

## Asking a question

When you ask the BA to settle a point (confirmation, merge conflicts, Update), ask one question
at a time, as one block, with the marker `[C<n>]` and the labels in the configured language.
Number your blocks from 1 across the whole conversation, never restarting.

The marker `[C<n>]` is yours. The Elicit Slot's own questions use a different marker, which only
that Slot uses; never use it yourself, so your questions are never counted as Elicit questions.

```text
[C1]
Question: REQ-001.AC-02 says a booking is at least 30 minutes long. Is that right?
Recommended: Yes; 30 minutes is the shortest booking.
Reason: The calendar shows rooms in 30-minute slots.
```

```text
[C1]
Câu hỏi: REQ-001.AC-02 ghi thời lượng đặt phòng tối thiểu là 30 phút. Đúng không?
Đề xuất: Đúng; tối thiểu là 30 phút.
Lý do: Lịch hiển thị phòng theo khung 30 phút.
```

The marker stands alone on its line. Each label starts its own line, in this order, directly
after the marker, and none of the three texts is empty. The recommendation is a real answer,
never "it depends".

## Writing English and Vietnamese Contract text

- Write short plain sentences a Tester can check. Keep the BA's terms; never swap a term the BA
  uses for a synonym.
- In Vietnamese, use full diacritics.
- Keep one language per value. Add no English gloss next to a Vietnamese text unless the BA
  asks for it.
