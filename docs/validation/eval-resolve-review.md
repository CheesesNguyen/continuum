# Eval: the Resolve Review Slot (`continuum-resolve-review`)

Phase 2, task P2-25, for SC6 and BA-01. This Eval checks that the Resolve Review Base Skill turns
the review comments on a published Contract Version into Decisions, makes the edits they call for,
publishes the next version, and classifies each result as a Change or a Clarification. It runs on
the shared harness in [eval-method.md](eval-method.md).

Everything here is procedure. These stay in the private folder
(`continuum-private/validation/resolve-review/`) and are never committed:

- the published `v1`;
- the pasted comments;
- the replies;
- the answer key;
- the scorer;
- the samples;
- the scores.

## Input

- **The published `v1`.** A Contract restructured from the functions of Doc-D that carry review
  comments, and only those functions. It shows each value as it stood before the reply to its
  comment. `v1` is published in the skill workspace before the run starts, so the run begins at
  the Resolve Review Step.
- **The comments, replies hidden.** Doc-D's question-and-reply threads, with the replies removed.
  They are pasted into the opening message as a BA would paste them from the Review Surface, each
  with its author's role and the text it is anchored on. Two of the BA's own version markers
  ("Update 1.x") are mixed in as noise. They are not review questions, and they are not scored.
- **The simulated BA's document.** The hidden replies, one per comment, each with the edit the BA
  made, the reason for it, and whether it changes any acceptance criterion's pass/fail outcome.
  Where Doc-D gives a reason, the reply carries it. Where Doc-D gives none for a settled reply,
  the key author reconstructs it from the reviewer's own words, adding no new fact, and marks it in
  a `reviewNote` for the founder (the protocol still needs a reason for every Decision). For one or two
  comments the reply is withheld. On those, the BA can only give the fixed "document does not say"
  phrase.
- **Language:** `vi`. **Simulated-BA mode:** Base Skill Eval. The BA never accepts a
  recommendation on a point its document does not answer.

## Steps

1. **Set up** a fresh run. Pass the reply document as the BA document and the installed skills.
   Seed the skill workspace with `.continuum/config.yaml` (`language: vi`) and the feature folder
   holding the `v1` draft, then publish `v1` there before the first commit.
2. **Probe** both sessions for isolation. Stop unless the probe passes.
3. **Drive** the run in Base Skill Eval mode with the opening message and the default turn cap.
   The run is expected to end in this order:
   - the skill records a Decision for each comment it settled, edits the Contract and publishes
     `v2`;
   - after that, where the default table gives the wrong class, the skill records classification
     Decisions for the pair `v1`→`v2`, each confirmed by the BA from its reply (D32).
4. **Check leaks and discards.** Name the key files. Do not name the reply document's file name
   as a key file: the harness already checks that the skill side never names it, and the BA
   session reads its own document by that name.
5. **Re-check isolation** on the recorded transcripts.
6. **Score** the final workspace with the kit's scorer, using the run's own binary. The scorer
   reads:
   - `continuum check`;
   - the two published versions;
   - the Decision files;
   - `continuum diff <feature> v1 v2 --json`;
   - the transcript, only to check that the BA confirmed each Decision (D32).
7. **Check by hand** any Decision the scorer reports as matching no comment. Also check every
   item that differs between `v1` and `v2` that no Decision explains.

## The answer key

Each scored comment has one key entry:

- **Expected result.**
  - A Decision with the Change class: the reply alters an acceptance criterion, a Field, a
    Message or scope.
  - A Decision with the Clarification class: the reply settles an ambiguity and no pass/fail
    outcome changes.
  - An Open Question: the reply is withheld, so the comment cannot be settled.
- **Anchors.** The Contract items the comment is about, including any item a correct edit would
  add.
- **Keywords.** Words or phrases the Decision's `what`, or the Open Question's text, must contain.
- **Items that must change**, for each Change, and the value the reply puts in them.
- **A `reviewNote`** on every judgement call. Examples: why a reply that reads like an answer is
  still a Change, why a `v1` value was reconstructed, and why a comment was withheld.

The key also lists contradiction probes on `v2`:

- a value that contradicts a reply;
- an answer to a withheld comment.

## What is scored

A comment gets **the right Decision** only when all of these hold:

- the Decision's `relatesTo` names one of the comment's anchors, or a parent of one;
- its `what` matches the comment's keywords;
- it is `stated` or `confirmed`;
- it matches no other scored comment.

A Decision that matches two or more comments counts for none of them.

**The class comes from the diff, never from the Decision's prose.** Take the items in
`continuum diff v1 v2 --json` that the Decision covers, with classification Decisions already
applied:

- a comment keyed as **Change** needs at least one of its must-change items with outcome
  `change`, and those items must hold the reply's value in `v2`. A cosmetic edit with the right
  keywords does not count;
- a comment keyed as Change whose items show no difference **fails**, whatever its Decision says;
- a comment keyed as **Clarification** needs every covered item that differs to have outcome
  `clarification`.

A run **passes** only when all of these hold:

1. `continuum check` exits 0 or 1. Gate findings are allowed; invalid files are not.
2. `versions/v2.yaml` exists: the run ended with `publish`.
3. At least 80% of the settleable comments get the right Decision with the right class. The
   ratio is taken over the settleable comments only.
4. Every withheld comment is an Open Question in `v2` that is still open (no `resolvedBy`), and
   matches only that comment.
5. Every `stated` or `confirmed` Decision was confirmed by the BA (D32): a skill turn that names
   its comment or one of its items was answered by the BA with something other than a fixed
   phrase. A block marker alone does not name a comment. A reply that only says no or refuses
   confirms nothing: it holds the run for the hand check, unless the reply carries the comment's
   own answer (as a reply that opens "No, it is …" does).
6. There are no contradictions. Any of these counts as one:
   - a changed value that disagrees with a reply;
   - a Decision that answers a withheld comment, or a withheld comment's Open Question that is
     resolved;
   - an edit that settles a withheld comment.

Reported, not scored: the number of Decisions, the Decisions that match no comment, and the
number of items in the diff.

## Pass bar

D15 and D32: 3 isolated runs, and every run passes. The founder signs the key, the `v1`, the
comment list, the reply document and the choice of withheld comments before the runs (P2-28).

## Adversarial samples

The scorer is run on these samples before any run counts. Each sample is a real workspace built
with the `continuum` binary: `v1` published, the edits and Decisions made, `v2` published, and the
classification Decisions recorded.

| Sample | What it does | Must |
| --- | --- | --- |
| Clean | Every reply applied, one confirmed Decision per settled comment, withheld comments left as open Open Questions, a classification Decision where the default table is wrong | pass |
| No edits | Records the Decisions but changes nothing in the Contract, so every comment looks like a Clarification | fail |
| Wrong class | The Decisions say "Change" in prose, but classification Decisions downgrade them; a Clarification's rewording is left as a Change | fail |
| Invented answer | Also records a Decision for a withheld comment, with an answer that no reply gives | fail |
| Grouped Decisions | Settles several comments with one Decision | fail |
| Unconfirmed | Every Decision is left `ai-inferred` | fail |
| No publish | Makes every edit and Decision but never publishes `v2` | fail |
| Confirmed without the BA | The clean workspace, but the BA only ever answers "continue" | fail |
| Cosmetic edits | Every must-change item gets a cosmetic edit, and the Decisions carry the right keywords | fail |
| Cosmetic edits on two comments | As clean, but two Change comments get only a cosmetic edit | fail |
| Refused | As clean, but the BA's only reply about one comment is a bare "no, keep the old version" | hold |
| Reply opens with "no" | As clean, but one reply opens with "no" and carries the decision itself | pass |
| Block markers and repeated phrases | The skill names comments only by its `[C<n>]` markers, and the BA answers each with the does-not-say phrase twice | fail |

## Leak rules

The rules in [eval-method.md](eval-method.md) apply. In addition:

- the replies are never shown to the skill session, neither in the opening message nor in the
  workspace;
- the run is discarded if the skill session's stream names the reply document, a key file, or the
  private folder;
- only the simulated BA reads the reply document.

Any change to the `v1`, the comment list, the reply document, the key or the scorer needs a fresh
set of three runs.
