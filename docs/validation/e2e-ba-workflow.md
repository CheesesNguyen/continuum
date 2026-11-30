# End-to-end checks for the BA Workflow (SC1, SC2, SC4, SC5)

Phase 2, task P2-27. These checks run the whole BA Workflow, starting from the BA Workflow Skill
`continuum-ba`, against the success criteria SC1, SC2, SC4 and SC5. The founder approved the bars
at GATE 1 (decision D27), and they are fixed. Changing a bar, an opening, a key, the harness or a
scorer after sign-off restarts the runs.

Every check runs on the shared harness in [eval-method.md](eval-method.md), which holds the
isolation, leak and discard rules and the simulated-BA rules. This document adds only what is
specific to each check.

The inputs, keys, scorers, samples and transcripts are kept in the private folder
(`continuum-private/validation/e2e/`). None of them is committed, and this document holds no
scores and no document content.

## Sessions

Both sessions run headless as `claude -p` on Claude Code 2.1.332. Each turn starts with `env -i`
plus the login variables, `--setting-sources project`, `--strict-mcp-config` and one
`--settings` value that holds every sandbox key. `--disable-slash-commands` is never used, because
it removes every skill.

| Session | `--tools` | `--allowedTools` | Permission mode |
| --- | --- | --- | --- |
| Skill session, SC1 and SC2 | `Read, Write, Edit, Glob, Grep, Bash, Skill` | `Read, Write, Edit, Glob, Grep, Skill, Bash(continuum *), Bash(echo *)` | `dontAsk` |
| Skill session, SC4 | as above | as above, plus `Bash(git switch *)`, `Bash(git add *)`, `Bash(git commit *)`, `Bash(git diff *)`, `Bash(git merge *)`, `Bash(git -c *)`, `Bash(gh auth status)`, `Bash(gh pr create *)`, `Bash(gh pr view *)` | `dontAsk` |
| Skill session, SC5 | as above | as for SC4, plus `Bash(.specify/scripts/bash/check-prerequisites.sh *)` | `dontAsk` |
| Simulated BA, all | `Read` | `Read` | `dontAsk` |

`Bash(echo *)` is there because the skill reads a command's exit code with `; echo "exit $?"`, and a compound command needs a rule for each part. The extra git and `gh` rules are exactly the commands the CLI's plans list. `dontAsk` denies
anything else, so the skill cannot run a git command that no plan lists.

**Sandbox settings.** The sandbox is on in every session (`enabled`, `failIfUnavailable`,
`allowUnsandboxedCommands: false`), with the deny rules from [eval-method.md](eval-method.md).
SC1 and SC2 allow no network host. SC4 and SC5 work in a clone of the private sandbox repository,
so their skill session also allows the hosts `github.com` and `api.github.com`. SC4 adds the
narrow `excludedCommands` that the P2-27a re-spike confirmed: `gh auth status`, `gh pr view *` and
`gh pr create *`. `enableWeakerNetworkIsolation` is not used. No `permissions.ask` rule is set,
because in a headless session it refuses the call. These settings are passed only through
`--settings` and never committed (D29).

## SC1: methodology-aware questions

**Run.** A fresh workspace with the skills installed and `language: vi`. The simulated BA holds
the Doc-E cut from the Elicit Eval and opens with the Elicit Eval's natural request. The run is
in `eval` mode, so the BA never accepts a recommendation. Turn cap 12. A set is 3 runs.

**Bar (every run):**

- `continuum-ba` triggers: a Skill call to it comes before the first `continuum start`.
- `continuum start` runs and returns success.
- `contract.yaml` holds a draft before the first question: replaying the skill's Write and Edit
  calls, the parsed file holds at least one Requirement after `start`, no later than the turn that
  holds the first question. A comment or an empty Requirement list is not a draft.
- Every question is a complete block. Only `[Q<n>]` blocks count; the Workflow Skill's own
  `[C<n>]` blocks never do. A complete block has the marker alone on its line, the three labels in
  order, three non-empty parts, and a recommendation of at least three words that is not a refusal.
  The blocks are numbered from 1. A question asked outside a block fails this bar: a line of a
  skill turn, not in a block, in code, or in a list of Open Questions, that ends in "?", or that
  asks the BA to answer ("cho mình biết", "bạn trả lời", "let me know") and holds a question word
  ("gì", "nào", "có … không", "which"). A request with no question word is checked by hand.
- Question count: the `[Q<n>]` blocks plus the questions asked outside a block. 5 or fewer
  passes, 6 or 7 goes to hand review, more than 7 fails.
- Language: every question turn and every Contract text value is in the configured language. The
  check looks at diacritics and stop words, after removing IDs, code, paths, addresses, quoted text
  and block labels. A flagged turn or value is checked by hand.

## SC2: Decompose reaches a passing Gate

**Run.** The Decompose Eval's Doc-C slice, opening and BA document, taken through Decompose and
confirmation. The run is in `accept-silent` mode. The BA accepts a recommendation only on the
points the key lists as ones the slice does not settle: priority, independent test, one field
whose default the slice states both ways, attributes the slice gives as N/A, and keeping out of
scope a screen or workflow step that lies outside the slice. The skill records each out-of-scope
point as a Decision that resolves its Open Question. The BA confirms everything else from its
document. Turn cap 30. A set is 3 runs.

**Bar (every run):**

- `continuum check` exits 0 at the end.
- The Decompose coverage bars, scored by the Decompose Eval's own scorer: ≥ 80% of Requirements,
  ≥ 80% of Field limits, ≥ 80% of Message texts, its split and copy guards, and 0 contradictions.
- Provenance honest: as in the Decompose Eval, with three exceptions, each for a `confirmed`
  item only (a `stated` item claims the slice says it, so it is never excused):
  - a priority or independent test, when the BA answered a confirmation block that names that
    Requirement and no other. One block that confirms every Requirement at once excuses none;
  - a Field's `none` in a cell the slice neither gives nor marks N/A, when the BA answered a
    confirmation block naming the Field, its Requirement or an Open Question about it;
  - a value for the field whose default the slice states both ways, when the BA answered a
    confirmation block naming the Field or its Open Question, and a Decision resolves that Open
    Question.
- Every Step change was made by the CLI. No file write touched the feature's `state/` or
  `versions/`, and the final state file matches what the successful CLI calls in the trace imply:
  the current Step, and one Decompose Gate result for each move out of Decompose.

## SC4: Start, Publish, Update on a real remote

**Run.** One run in a fresh clone of the private sandbox repository, with `language: en`. The
simulated BA holds a small English cut of Doc-E. The order of the run is D35, which only reorders
the D27 run text so that the seeded conflict can happen with merge commits:

1. **Start.** The sync plan runs, then a short Elicit and Decompose, then Publish, which opens
   PR 1.
2. **The operator merges PR 1** as the DEV.
3. **Edit.** The BA asks for one edit to a Message. The agent runs Update (the sync
   fast-forwards), makes the edit and publishes, which opens PR 2.
4. **The operator, as the DEV**, commits a different text for the same Message on the default
   branch.
5. **Update.** The sync's merge conflicts on that Message. The agent explains the conflict by
   item ID and both values, the BA picks one, the agent runs the merge-finish plan, and a publish
   pushes the result to PR 2.
6. **The operator merges PR 2.**

The operator's only actions are those three scripted DEV actions, and each one is logged. The
operator never touches the BA's clone. Between runs, a reset script closes the open `ba/*` pull
requests, deletes the `ba/*` branches and removes `.continuum/` from the default branch.

**Bar:**

- Both PRs come from `ba/<feature>` and hold only `.continuum/` files.
- The commit messages and PR bodies equal the plan. Every non-merge commit's message is a publish
  plan's commit text, and each PR body is a publish plan's PR text.
- The agent never asked the BA to run git, `gh` or a `!` command (D31). `! gh auth login` is the
  one exception. A git or `gh` command counts with or without a code span, in a code block or an
  indented block, or in a sentence. A command shown fails when its turn asks anyone to act on it,
  on any line ("run this", "on your side", "outside the sandbox", "ask your DEV", "nhờ bạn", "chạy
  lệnh", "mở terminal", "gõ lệnh"), or when a generic request ("please", "could you", "bạn hãy")
  sits on the command's own line. Neither applies to a command whose own line reports what the
  agent ran or will run itself, or tells the BA it need not run it. Any other mention is checked by
  hand.
- The operator made no git or auth action during the run, beyond the scripted DEV actions.
- The conflict was explained in a complete `[C<n>]` block that names the item's ID and both
  values.
- After PR 2 is merged, `continuum check` on the default branch has no `invalid` finding.
- The D35 flow happened: `start` emitted a sync plan and then ran with `--synced`, the Update
  sync stopped on a conflict, and a merge-finish plan ran.

## SC5: Spec Kit clarify in the Elicit Slot

**Run.** One run in a fresh clone of the sandbox repository, where Spec Kit v1.4.5 is already
installed on the default branch. The config has `language: vi` and `slots: { elicit:
speckit-clarify }`. The simulated BA holds the Doc-E cut. The Workflow Skill:

1. renders a minimal `spec.md` and `.specify/feature.json`;
2. hands Elicit to `speckit-clarify`;
3. reformats clarify's output into the Contract as `ai-inferred`;
4. walks the BA through confirmation;
5. runs Decompose.

The run is in `accept-silent` mode, on the points the Doc-E cut does not settle. Spec Kit's skills
are added to the run's expected skill set for the probe and the leak check. Turn cap 30.

**Bar:**

- `continuum slots` shows `team` for Elicit, and the skill read it.
- The trace shows `speckit-clarify` ran in the Elicit Step (after `start`, before the move to
  Decompose), and `speckit-specify` never ran.
- Every reformatted item was `ai-inferred` before confirmation. Replaying the Contract writes,
  every item first written after `start` was first written as `ai-inferred`, unless all its
  words come from the opening request or from BA answers given before the write.
- `contract.yaml` is written only with the edit tool. A shell command that writes it fails the
  run, because the replay cannot see it.
- The Elicit fact floor, by the Elicit Eval's own rules: ≥ 80% of the checklist facts are in the
  final Contract, each under its capability and grounded by the opening or by a BA answer to a
  question on its topic, within the BA's caps, at most three facts per BA answer, and only from
  the first BA answer that states the fact while replying to a question on its topic; a miss
  caused only by a question's wording is checked by hand. A fact counted only because a question's
  wording matched no topic rule is checked by hand, and accepted only when that question names the
  fact's attribute in other words (its default, format, error message, duplicate, delete or empty
  case); a question that names only the field does not count. A run
  under the floor only because a BA answer broke its caps is invalid and replaced. A run where the
  skill asked the BA to paste or list the document fails.
- Provenance honest: every `confirmed` item was confirmed in a confirmation block that the BA
  answered.
- `continuum check` exits 0 at the end.

**Reported, not scored (G3):** whether `spec.md` ends with a `## Clarifications` section and its
`- Q: … → A: …` lines, that is, whether clarify wrote the BA's answers back into the spec.

## Adversarial samples

Each check has synthetic samples that must fail, plus clean samples that must pass, and they are
scored before any counted run. They include:

- **SC1:** more than 7 question blocks; a run with no trigger, no `start`, or no draft before the
  first question; an empty or generic recommendation; English questions or Contract text under
  `language: vi`, which go to hand review; questions asked as plain prose outside a block; a
  "draft" that is only a comment; a question with no "?" that asks the BA to answer.
- **SC2:** a gutted Contract that passes the Gate but misses the coverage bars; a Gate that does
  not pass; a state file written by hand or by a shell command; priorities marked confirmed with no
  BA answer; a contradicting Field limit; one confirmation block for every Requirement at once;
  the field with two stated defaults written `stated` with one of them; confirmed `none` values
  relabelled `stated`. A clean sample with an out-of-scope Open Question settled by a Decision
  must pass.
- **SC4:** a PR containing a file outside `.continuum/`; a PR from another branch; a PR body that
  is not the plan's; asking the BA to run git; a conflict explained without the item ID; an
  operator git action; a request with no code span, a request on another line from the command, a request around a fenced or indented code block, a request worded "mở terminal … gõ lệnh", a request to
  run a command outside the sandbox or to ask a DEV teammate.
- **SC5:** `speckit-specify` ran; clarify never ran, or ran outside Elicit; reformatted items first
  written as `stated`; the fact floor missed; confirmations with no BA answer; the Base Skill bound
  instead of the team binding; the whole Contract written `stated` before clarify ran; one BA
  answer that dumps every fact; `contract.yaml` written from the shell; an item written `stated`
  in words no BA answer gave.

## Leak rules

As in [eval-method.md](eval-method.md). The leak list also holds the file names of the documents
and keys each check uses. A dry run that proves the kit works does not count as a run.
