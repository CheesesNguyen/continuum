# Elicit coverage scan

Use this list to find the gaps in a provisional Contract. Each area names the Readiness Gate rule
that reports it; `continuum check <feature> --json` prints that rule code with each finding. The
shapes the Gate checks are in [contract-format.md](contract-format.md). Mark each area clear, partial or missing for this feature, then pick
questions from the partial and missing ones. Examples use an invented meeting-room booking app.

## 1. Scope and Requirements

- Gate: `gate/requirement-coverage` (no Requirement, or one without an acceptance criterion,
  `priority` or `independentTest`).
- Look for: capabilities the request promises but never describes; where the feature stops; what
  is explicitly out of scope; whether two capabilities are really one Requirement or two.
- Ask when the boundary changes what gets built or tested. "Does this feature include recurring
  bookings, or only single bookings?"
- Infer, do not ask: `priority` and `independentTest` when the request makes them obvious. Mark
  them `ai-inferred`.

## 2. Who, what, why

- Gate: `gate/requirement-coverage` (a `story` Requirement without `who`, `what` or `why`).
- Look for: roles that act differently (an employee, a room administrator); the goal behind each
  story.
- Ask when two roles may see different behaviour, or when the `why` decides a trade-off. A `why`
  stated once in the request is `stated` for that Requirement only.

## 3. Fields and their five attributes

- Gate: `gate/field-complete` (`type`, `mandatory`, `limits`, `format`, `default`).
- Look for: every data item the user sees or enters; missing limits (length, range, list size);
  formats (dates, phone numbers); defaults; mandatory or optional.
- Ask about the attribute that changes a test outcome first (a limit, mandatory). "May the meeting
  title be left empty?"
- A missing key is the honest state of an undescribed attribute. `none` on a `stated` or
  `confirmed` Field only when the BA or the input says there is nothing to describe; a `none` you
  propose yourself goes only on an `ai-inferred` Field, paired with its Open Question (see
  [recording.md](recording.md)).

## 4. Messages

- Gate: `gate/message-refs` (a Message missing, unused, or without the text its kind needs).
- Look for: error texts, notices, empty states, confirmation dialogs, emails (each needs a subject
  and a body); two different texts for the same situation.
- Ask for the exact text only when the request implies a Message but gives no words. Recommend a
  concrete text in the configured language.

## 5. Failure behaviour

- Gate: indirectly through `gate/ears-parts` and `gate/requirement-coverage` (an `unwanted`
  acceptance criterion needs a `condition` and a `response`).
- Look for: invalid input, a conflict (two bookings for one slot), a missing permission, an outside
  service that does not answer, what the user sees in each case.
- These often have the highest impact: a test cannot be written without the expected response.

## 6. States

- Gate: `gate/ears-parts` (`state` and `complex` patterns need a `state`).
- Look for: the lifecycle of the main thing (a booking is requested, confirmed, cancelled); which
  actions are allowed in which state; what happens on each transition.
- Ask when a transition or a forbidden action is not described. "Can a confirmed booking still be
  edited, or only cancelled?"

## 7. Constraints

- Gate: `gate/requirement-coverage` (a `constraint` Requirement still needs acceptance criteria).
- Look for: response times, volumes, opening hours, retention periods, rules from outside the
  feature. Vague words ("fast", "secure", "easy") with no measurable value.
- Ask for the number that makes a vague word testable, and recommend one.

## 8. Outside documents

- Gate: `gate/open-questions` (a `missing-document` Open Question blocks the Gate).
- Look for: references to a policy, a design, an earlier feature or an interface specification that
  the request depends on.
- When the document does not exist yet, record a `missing-document` Open Question. A pointer to a
  file the BA cannot give you is not an answer; the content must end up in the Contract.

## 9. Terminology

- Gate: no rule checks wording; ambiguity is caught later by the people who review the Contract.
- Look for: one thing called by two names ("room", "space"), one name used for two things, a term
  that conflicts with the project's glossary.
- Propose one term and ask the BA to confirm it only when the ambiguity would change a test.
  Otherwise use the clearer term and mark the item `ai-inferred`.

## Choosing among gaps

- Impact first: scope boundaries, failure behaviour and limits change pass or fail; wording and
  layout seldom do.
- Spread the questions: one question in a high-impact area beats two in a low one.
- A question the BA cannot answer without another answer you have not heard yet waits for that
  answer.
- Anything left after five questions stays visible: as an `ai-inferred` item, a missing key the Gate
  reports, or an Open Question. Never hide a gap to make the Gate pass.
