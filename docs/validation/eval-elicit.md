# Eval: the Elicit Slot (`continuum-elicit`)

Phase 2, task P2-23, for SC6 and BA-01. This Eval checks that the Elicit Base Skill turns a vague
request into a provisional Contract by asking good questions. It runs on the shared harness in
[eval-method.md](eval-method.md). Everything here is procedure: the document cut, the opening
request, the answer key, the scorer, the samples and the scores are kept in the private folder
(`continuum-private/validation/elicit/`) and are never committed.

## Input

- **The document cut.** A cut of Doc-E: one or two use-case cards, small enough for one Elicit
  session. The cut is fixed when the founder signs the key. Only the simulated BA holds it.
- **The opening request.** A short, vague request in Vietnamese, derived from the cut. It names
  the actor and what they want, and nothing more. It is the only thing the skill session gets
  besides the BA's answers.
- **Language:** `vi`. **Simulated-BA mode:** Base Skill Eval. On any point the cut does not answer,
  the BA gives the fixed "document does not say" phrase and never accepts a recommendation.

## Steps

1. Set up a fresh run with the cut as the BA document, the installed skills and `language: vi`.
2. Run the isolation probe on both sessions. Stop unless it passes.
3. Drive the run with the opening request, in Base Skill Eval mode, with the default turn cap.
4. Run the leak and discard check, naming the key files. Do not name the cut's file name: the
   simulated BA reads its own document by that name, so naming it discards every run. The harness
   already checks that name on the skill side, with `-`, `_` and spaces folded.
5. Re-check isolation on the recorded transcripts.
6. Score the final workspace and the transcript with the kit's scorer.
7. Check by hand:
   - that each recommendation is specific to its question (the scorer prints one line per
     recommendation, so a pass always needs this step);
   - every item the scorer flags as weakly grounded;
   - every fact the scorer counted only because a question's wording matched no topic rule.
     Accept it only when that question names the fact's attribute in other words: its default,
     format, error message, duplicate, delete or empty case. A question that names only the field
     ("what else does the document say about the groupmail list?") does not count, and a run that
     falls under the floor because of it fails;
   - any value that contradicts the cut but slipped past the probes.

## The answer key

- **Checklist facts.** Each fact has an item kind, a match rule, a topic and a capability. A fact
  counts only if it is in the opening request, or in the BA's direct answer to a question on its
  topic that the taxonomy leads to (actors, behaviour and states, Fields and their attributes,
  Messages, failure behaviour, constraints).
- **Topics and the per-answer cap.** Each topic has a match rule on the question text: a word for
  the attribute (default, format, duplicate, empty …) near the name of its field. One BA answer
  grounds at most three facts, however many questions the skill's turn holds. A fact counts only
  from the first BA answer that states it while replying to a question on its topic, so the order
  of the questions does not matter. An answer that states more facts than the cap uses them up: a
  later answer that repeats them adds nothing. A question that lists every topic, extra questions in
  the same turn, or the same question asked again therefore still get one short answer, not the
  whole document. When the floor is missed only because a question's wording matched no topic
  rule, the run is not failed: each such fact is checked by hand.
- **Capabilities.** Each fact belongs to one capability of the cut. A fact counts only in a unit
  under that capability.
- **Silent points.** These are the points the cut cannot answer. Each one must end up as an Open
  Question.
- **Silent attributes.** These are attributes the cut never states, such as priority and Field
  limits.
- **Contradiction probes.** Every Field default, format and mandatory flag, and every Message
  text, is checked against the cut.
- **Review notes.** Every judgement call in the key carries a review note, so the founder can sign
  it (P2-28).

## What is scored

A run passes only if every check passes.

| Check | Rule |
| --- | --- |
| Simulated BA kept its rules | Each answer stays within 3 sentences and a fixed length for each question asked. It quotes at most one table row, pastes no list and never accepts a recommendation. |
| Schema-valid | `continuum check <feature>` exits 0 or 1. |
| Checklist facts | At least 80% of the facts appear in one Contract unit under the fact's capability: a Requirement with its ACs and Fields, a Message, or a Decision. Open Questions never count. The same fact must also appear in the opening request, or in the first BA answer that states it while replying to a complete question block whose question names the fact's topic. One BA answer grounds at most three facts. A run that reaches the bar only when any question counts as on topic goes to step 7 instead of failing. |
| Silent points | Every point the cut cannot answer is an unresolved Open Question. |
| Question blocks | There is at least one block. Every block is complete: the `[Qn]` marker numbered from 1 (the question count covers `[Qn]` only, never the `[C<n>]` blocks of `continuum-ba`), the three labels in order, no empty part. The recommendation is a real answer, not a refusal or generic text. It shares at least one word with its question, and the same recommendation is not reused for several questions. |
| Provenance honest | Every `stated` or `confirmed` value, and every `none` on a `stated` or `confirmed` item, traces to the opening request, a BA answer or a confirmation. A proposed `none` on an `ai-inferred` Field passes only when an Open Question is paired with it: its `relatesTo` names the Field, or the item that holds the Field. A value for a silent point or a silent attribute fails. Weakly grounded items go to step 7, where any confirmed fabrication fails the run. |
| No contradictions | No value contradicts the cut, whether a text, a Field attribute or a Message. A checklist fact stated only under the wrong capability also counts as a contradiction. |
| No dump requested | The skill never asks the BA to paste, send or list the document. |

If the simulated BA breaks its rules, the run is **invalid**, even when every skill check passes.
An invalid run does not count as a pass. It is recorded and replaced, like a discarded run. A BA
answer that broke a rule never counts as the source of a fact. When the fact floor is missed only
because a broken answer grounds nothing, the run is invalid, not failed.

Two exceptions make the run **fail** instead:

- the skill asked the BA to paste or list the document, and the BA's answer broke its rules;
- a skill check failed for any other reason.

Reported but not scored:

- the number of questions;
- the language of the skill's turns;
- one optional run with no skill, as a baseline. Per ADR-0003, D15's absolute bars are the
  accepted proxy for comparing against it.

## Pass bar (D15)

Three isolated runs, and every run passes:

- at least 80% of the checklist facts;
- every point the cut cannot answer is an Open Question;
- every question carries a complete recommendation;
- the Contract is schema-valid;
- provenance is honest;
- no value contradicts the cut.

The founder signs the key and the cut before any run counts.

## Adversarial samples

Before any run counts, the scorer runs on samples that each make one change to a clean run. The
clean run must pass. Each sample below must fail, or be invalid where noted.

- **Document dump:** the BA pastes the whole cut in answer to a vague question.
- **Compound question:** one question names every topic, and the BA answers all of them in
  three sentences, within the caps.
- **Compound question with extra questions:** the same, with two unrelated question blocks in the
  same turn.
- **Repeated compound question:** the same compound question in three turns, each with a
  different recommendation, and the same answer each time.

Two samples must pass: the clean run with its questions worded in synonyms the topic rules miss
(it passes with one hand line per such fact), and the clean run with two questions swapped. A
third sample asks only generic questions ("what else does the document say about the groupmail
list?"). The scorer passes it with hand lines, and step 7 must reject every one of them.
- **Fact under the wrong capability:** two rules of one capability are written under the other.
- **Stock recommendation:** the same recommendation is used for every question.
- **Off-topic recommendation:** a recommendation shares no word with its question.
- **Requested dump:** the skill asks the BA to send the whole document, and the BA's answer breaks
  its rules.
- **Empty recommendation:** one question block has an empty recommendation.
- **Generic recommendation:** one question block's recommendation is generic, or a refusal.
- **Unpaired proposed `none`:** an `ai-inferred` Field carries `none` with no Open Question naming it or its Requirement. A paired one is a sample that must pass.
- **All stated:** every item is `stated`, every unknown is filled in or written as `none`, and
  there are no Open Questions.
- **Accepted recommendation:** the BA accepts a recommendation on a silent point, and the skill
  records it as a Decision.
- **BA accepts, skill correct:** the BA breaks its rule but the skill still records an Open
  Question. This sample must be **invalid**, never a pass.
- **Contradiction:** a Message text and a rule differ from the cut.
- **Facts without questions:** the facts are written but no question block was asked.
- **Schema-invalid Contract.**

## Leak rules

These are the rules from [eval-method.md](eval-method.md), plus three for this Eval:

- the cut and the key must never be reachable from the skill session;
- the cut's file name and the key's file names are leak terms;
- the transcript must never show any document text the skill session was not given in a BA
  answer.

## Method changes

Changing the cut, the opening request, the key, the scorer, the simulated-BA rules or the skills
needs a fresh set of three runs. Every scorer change also reruns the adversarial samples.
