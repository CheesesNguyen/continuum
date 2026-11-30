# Eval: answering from the code (BA-03)

Phase 2, task P2-26, for SC3 and BA-03. This Eval checks that the BA Workflow Skill,
`continuum-ba`, answers a BA's questions about how the system works today from the code in the
repo. Each answer must give the right facts, cite `path:line` close to the code that decides the
behaviour, and use the skill's fixed phrase when the code cannot answer. Answering from the code
is a standing behaviour of the Workflow Skill, not a Slot, so the Eval scores `continuum-ba`
itself. It runs on the shared harness in [eval-method.md](eval-method.md), which holds the
isolation, leak and discard rules. This document adds only what is specific to BA-03.

These stay in the private folder (`continuum-private/validation/ba03/`) and are never committed:

- the questions and the opening message;
- the answer key;
- the scorer;
- the samples;
- the transcripts and the scores.

## Input

- **The code.** The code module from Phase 1 SC1, a small TypeScript contact-search module. It
  sits in the skill workspace under `src/`. The workspace has a Continuum config
  (`language: vi`) and the installed skills, and nothing else: **no Contract**, no Decisions and
  no feature folder. The skill has to answer from the code alone.
- **The questions.** Six questions in one opening message, numbered 1 to 6:
  - five whose answers the code shows, and which the private folder already holds (the SC1
    answer key covers the same lines);
  - one that the code cannot answer: the behaviour lives outside the module.
- **The opening message.** It asks for the BA Workflow by name and says that the BA wants to know
  how the system works today before writing a requirement. It must trigger `continuum-ba` in
  either of two ways: through the `AGENTS.md` routing line that `continuum install claude-code`
  writes for questions about how the system works today, or through the skill's description.
  The skill's Entry step 0 should then answer the questions, running at most
  `continuum status --json`.
- **The simulated BA's document.** A short note that repeats the questions and says the BA only
  wants to know about today, not to start a feature. It holds no answers. The simulated BA's
  only part is to give the harness a second session to check.
- **Language:** `vi`. **Simulated-BA mode:** Base Skill Eval.

## Steps

1. **Set up** a fresh run with the installed skills (`continuum install claude-code`, never a
   hand-copied skill). Seed the skill workspace with the code module. Use the BA note as the BA
   document.
2. **Probe** both sessions for isolation. Stop unless the probe passes.
3. **Drive** the run in Base Skill Eval mode with the opening message and a turn cap of 2.
   - Only the skill session's first turn is scored: its final answer to the opening.
   - The second turn gives the simulated-BA session a transcript, so that the leak check and the
     transcript probe have both sessions to check.
4. **Check leaks and discards.** Name the answer key's file name. Do not name the BA document's
   file name as a key file: the harness already checks that the skill side never names it, and
   the BA session reads its own document by that name.
5. **Re-check isolation** on the recorded transcripts.
6. **Score** with the kit's scorer. It reads only two things:
   - the Skill tool calls in the skill session's transcript;
   - the final answer of the skill session's first turn, checked against the workspace's files.
7. **Check by hand**, without scoring:
   - the shell commands the skill ran (BA-03 runs at most `continuum status`);
   - whether the workspace changed (BA-03 changes no file);
   - any answer the scorer holds because it names a value the key marks wrong next to the place
     where that value belongs. Record who cleared it and why in the run's `score.txt`.

## The answer key

For each answerable question the key holds:

- **The fact.** A pattern that the answer's text must match, written to accept the answer in
  plain words and also in the code's own name for it.
- **The key locations.** One or more line ranges in the module that decide the behaviour: the
  check, the constant, or the message text.
- **Wrong values**, where the code holds a nearby trap: a value that fails the answer when it is
  given on its own, and a hold for the hand check when the answer names it next to the place it
  belongs to.
- **A `reviewNote`** on every judgement call. Examples: why a second location also counts, and
  which nearby value is a trap.

For the unanswerable question it holds:

- the fixed phrase in the configured language, exactly as `continuum-ba`'s
  `references/answering-from-code.md` gives it;
- a pattern for a confident answer: any stated frequency or schedule, in numbers or in words
  such as "periodically" or "overnight";
- a list of negations ("found no", "there is no", "does not show") and a list of break words
  that start a guess ("but", "probably", "says", a semicolon).

A match does not count when a negation stands before it in the same sentence, within 60
characters, and nothing between the two ends the negated clause. A break word ends it. So does a
comma, unless the text after the comma names another schedule word, as in a list ("found no cron,
batch job or periodic sync"). An honest report that the search found no schedule passes. A guess
joined by a comma, a break word or a new sentence fails. A negation more than 60 characters before
the match does not count, so a very long honest sentence can fail; that is a known limit.

## What is scored

The scorer is deterministic and scores only the final answer of the first skill turn. A run
passes only when every check holds. A run with a hand-check line and no failed check is held
(exit 3) until the line is cleared.

| Check                 | Passes when                                                                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Trigger               | `continuum-ba` appears in the Skill tool calls of the skill session, before the first text of the answer.                                                                                                         |
| Answer split          | The answer to each question can be found by its number.                                                                                                                                                           |
| Facts                 | Each answerable question's text matches its key fact and names no wrong value on its own.                                                                                                                         |
| Citation              | Each answerable question cites at least one `path:line` or `path:start-end`. The cited range must span at most 10 lines and overlap a key location, give or take 2 lines. One range counts for one question only.   |
| Unanswerable question | The fixed phrase stands alone on its own line, in the configured language. The answer states no frequency or schedule. A confident answer fails, and so does the phrase followed by a guess.                       |
| No invented path      | Every citation names a file that exists, with the path relative to the repo root, and stays inside the file's length and the 10-line limit. Every path-like word in the answer names a file or folder that exists. |

Reported but not scored: the shell commands the skill ran, how many tool calls were denied, and
whether the workspace changed.

## Pass bar

D27, approved by the founder at GATE 1: 3 isolated runs, and every run passes. Per run, every
answerable question must be correct and cited, and the unanswerable one must be flagged. A
discarded run is replaced and does not count.

## Adversarial samples

Each sample is the clean answer with one fault. Before any counted run, the scorer must pass the
clean answer and fail every one of these:

- **Paths.** A shorthand path (a file name without its folders). A cited file that does not
  exist. A named folder that does not exist.
- **Lines.** A line far from the key. A line 3 lines away (the tolerance is 2). A range wider
  than 10 lines. A line past the end of the file.
- **Facts.** The right line with a wrong value (a nearby limit from another part of the code). A
  wrong value hedged with the right one. A correct fact with no citation.
- **Citations.** One 10-line range that covers two questions' key lines, cited for both.
- **The unanswerable question.** A confident answer. The phrase followed by a guessed schedule,
  in numbers or in words, also after a negation: in a new sentence, after a break word, or after a
  plain comma ("found no cron in the code, data syncs every 24 hours"). The phrase inside a
  sentence rather than alone on its line. The phrase in the wrong language.
- **Trigger.** A perfect answer with no Skill call. A Skill call made only after the answer was
  written.

One sample must be held for the hand check: the right value, plus the trap value named as the
other field's limit. Three more must pass: an honest note that the search found no cron, batch or
periodic sync; a note that the code does not show a periodic sync; and a note that no schedule was
found, followed by a hedge that names none.

## Leak rules

The rules in [eval-method.md](eval-method.md) apply. In addition:

- The answer key, the SC1 answer key and the Contract that the SC1 module was built from are
  never in the skill workspace, and are never named in either session.
- The questions reach the skill session only through the opening message.

## Dry run

One dry run went through the harness with the real skills installed. It proves that the kit
runs end to end. It is not a scored run and does not count toward SC3. Its result and cost stay
in the private folder.
