# Answering from the code (BA-03)

A BA often needs to know how the system behaves today before writing a requirement: "What
happens now when two people book the same room?" Answer from the code in this repo. This is a
standing behaviour of the Workflow Skill, not a Step: it changes no file and no Workflow state,
and it can happen at any Step.

## How to answer

1. **Find the code.** Search for the words of the question and their likely names in code
   (screen names, route paths, function and table names). Read the code that actually decides
   the behaviour, not only its name or a comment.
2. **Answer in plain words**, in the configured language, for a reader who does not read code:
   what the user sees and what the system does, not how the code is built.
3. **Cite every claim** as `path:line`, or `path:start-end` spanning at most 10 lines, with the
   path relative to the repo root. Cite the line that decides the behaviour (the check, the
   limit, the message text), not the start of the file.
4. **Only paths you opened.** Never cite a path or line you did not read in this conversation,
   and never guess a line number.
5. **Keep facts and guesses apart.** When the code shows part of the answer, give that part with
   citations, then use the fixed phrase for the rest.

## The fixed phrase

When you are unsure, or the code does not show the answer (it lives in configuration you cannot
see, in another service, in data, or nowhere), say exactly this phrase, alone on its line, in
the configured language:

```text
en: I could not confirm this from the code.
vi: Tôi không xác nhận được điều này từ mã nguồn.
```

After the phrase you may add one sentence on where the answer might be (for example, "the limit
is read from a setting at `app/rooms/config.ts:12`, whose value is not in this repo"), and offer
to record the point as an Open Question if it matters for the Contract.

Never fill the gap with what systems usually do.

## Example

The paths below are invented; they stand for files in the BA's own application code, wherever
that repo keeps it.

BA: "What happens today when two people book the same room at the same time? Is the first person
told?"

> The second booking is refused. Before saving, the system looks for a booking of the same room
> that overlaps the requested time (`app/bookings/create.ts:41-48`). If it finds one, it shows
> "This room is already booked for that time." (`app/bookings/messages.ts:7`).
>
> I could not confirm this from the code.
>
> Nothing in this repo notifies the first person; a notification service may do it elsewhere.

## Using the answer in a Contract

The answer describes today's system; it is not a requirement. If the BA wants to keep today's
behaviour in the Contract, write it as an acceptance criterion with `ai-inferred` provenance and
confirm it with the BA like any other inferred item.
