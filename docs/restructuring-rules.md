# Restructuring rules: BA document to Contract

Generic guide for converting a BA's document (a Word or wiki page written for people) into a Contract. It is input for the BA Base Skill. Terms follow [GLOSSARY.md](../GLOSSARY.md). Every example is invented.

The aim is a faithful structural copy, not an improvement. The Readiness Gate checks form, so the restructuring must leave every gap the source has visible to the Gate.

## Splitting the document into Requirements

- Make one Requirement per independently testable capability, not per heading. A "Search" section that holds keyword search, a category filter and a date filter becomes three Requirements when each has its own Fields and acceptance criteria and can be tested alone.
- A capability that the introduction promises but no section specifies becomes a Requirement with zero acceptance criteria. The Readiness Gate flags it. Do not invent acceptance criteria to fill it.
- A sentence with no user story (for example "results appear within two seconds") becomes a `constraint` Requirement, stated only through acceptance criteria.
- Navigation or a shared widget described in several sections becomes one Requirement. Merge the duplicates and note the merge in the mapping.
- Existing behaviour restated for context stays in the Contract only as far as the changed screens show it. A missing earlier document it depends on is an Open Question of kind `missing-document`, and the scope is closed by a Decision.

## Acceptance criteria as EARS parts

- Choose the EARS pattern from the shape of the source sentence:
  - action then result: `event`
  - "if X is missing or wrong": `unwanted`
  - "while the user has done X": `state`
  - always-true behaviour: `ubiquitous`
  - behaviour that exists only when a capability or option is present: `optional`
  - two or more of trigger, state and condition: `complex`
- Write one condition per acceptance criterion. A row that bundles several clauses ("search starts after a short pause, ignores case and ignores accents") becomes one acceptance criterion per clause.
- Write one behaviour per acceptance criterion. "Hover shows the hint, click copies the value" is two acceptance criteria. Add the second at the end of the Requirement's list so existing IDs never change.
- Lift behaviour out of field tables ("the button is shown when…", limits, default selections) into acceptance criteria. The Field keeps only its data attributes.
- State a rule repeated for several inputs once per Requirement, so a Defect can name one input. Record in the mapping that the copies are the same rule.
- A normative rule sitting in a free-standing block ("allowed characters") becomes `ubiquitous` acceptance criteria, one per data type, in the Requirement that owns the input.
- Examples inside a rule (sample phone formats, a sample email) stay in the acceptance criterion text as examples. Mark them as Test Spec material.
- When the source states a behaviour in prose without a trigger ("each row has a checkbox"), attach it to the acceptance criterion of the event that makes it visible. If no such event exists, use a `state` or `ubiquitous` acceptance criterion.
- When the source shows only one half of a symmetric rule (show Add when the item is not in the list, nothing about the other case), add the other half as an acceptance criterion with `ai-inferred` provenance. Never mark it `stated`.
- Keep drafter commentary ("the document has another text for this", "no threshold given") out of acceptance criterion text. Put it in the Open Question that tracks the gap. The acceptance criterion keeps only what the document says.
- Scope qualifiers, status lists and per-session conditions ("a user with no saved filter yet") stay in the wording as a state part. If the condition needs both a state and a trigger, use `complex`. The schema has no field for scope or role, so do not invent one.

## Fields

- A Field is a data item the user sees or enters. A button or a section title is not a Field. The button's behaviour is an acceptance criterion, and the title is layout.
- Split a composite table row ("avatar, name and job title") into one Field per data item.
- Read a dash in a "limits" or "type" column as `none` only where the cell clearly means not applicable (a button, a label). Where a data item has no limit written, leave the attribute missing so the Gate flags it.
- Use the attribute that matches the type. `maxItems` is for lists. A page number is an `integer` with `min`. The page size is an acceptance criterion, not a Field limit.
- Drop global chrome (header, top menu, footer, shell navigation). It is not part of this Contract.
- If a Field table value contradicts a comment (maximum length 40 in the table, 60 in a comment), keep the value as the document says and raise an Open Question that records the conflict.

## Messages

- Turn every inline user-facing text (notice, error, placeholder, empty state, dialog title, email) into one Message, referred to by ID from the acceptance criteria that show it.
- De-duplicate by exact text. Keep texts that differ in wording as separate Messages and raise an Open Question about the inconsistency (for example two different "no results" texts).
- A button label or other fixed interface text that an acceptance criterion depends on, and that a test checks, is a `ui-text` Message. A caption no test checks stays in the acceptance criterion text.
- Placeholders and hints that a test checks are Messages of kind `ui-text`. Real notifications stay `notice`. Write parameters as `{name}`.
- A Message that exists in the source but that no acceptance criterion uses stays in the Contract, unreferenced. The Gate's message check reports it. Do not wire it into an acceptance criterion to hide it.
- An email Message with no subject or body in the source is left incomplete, so the Gate reports it and the BA is asked. Do not write "see the design" as its content.

## Review comments into Open Questions and Decisions

- An unanswered comment becomes an Open Question. Choose the kind:
  - `reviewer-conflict` when the document text and a reviewer's proposal disagree, or two reviewers disagree
  - `missing-document` when it points to an outside document that does not exist
  - `question` otherwise
- The same comment repeated on several inputs becomes one Open Question that `relatesTo` every affected Requirement.
- A comment answered in the body (a BA reply and a matching text change) becomes a Decision only if the document records who decided and why. A Decision always has a `why`. When the reason was never written down, the item stays an Open Question ("decided, reason not recorded").
- A reply that points to an outside artefact ("it is in the design file") is not an answer. The question stays open, and the Contract must hold the content.
- Drop a comment addressed to a person ("please update the mockup") that carries no Contract content. List it in the mapping.
- A contradiction found while restructuring, not raised by any reviewer, becomes an Open Question with no comment source. Label it "found while restructuring".
- Tell a Clarification from a Change when two revisions of a document are compared. A rewording that alters no acceptance criterion's pass or fail outcome is a Clarification. Anything that adds, removes or alters acceptance criteria, constraints or scope is a Change. If the BA has not said which, ask.

## Provenance and priority

- Mark each item `stated` only when the document says it in words. Mark what you wrote yourself `ai-inferred`.
- If a Requirement has any `ai-inferred` part, treat the whole Requirement as `ai-inferred` until the BA confirms it.
- Documents often have no priority and no independent-test statement. Write both, and mark them `ai-inferred`. Never leave them out to keep the Contract "clean".
- A `story.why` stated once in the document is `stated` for that Requirement. Leave the others missing in the as-found version, not guessed.

## Supporting material

- Mockups, process diagrams, design links and glossaries go to Supporting material as placeholders. Gates never check it, so nothing that must hold true may live only there.
- Keep a process table as a `note` when it describes existing behaviour and is not normative.
- Drop the cover page, effort table, sign-off page, change history and table of contents. Sign-off slots are Required Reviewers in project config, not Contract content.
- Replace example data (names, phone numbers, emails) with obviously fake values before it enters the repo.

## As-found vs resolved

- The as-found Contract keeps every gap the document has: missing `story.why`, missing Field attributes, contradictions, unanswered comments. Do not fix any of them silently.
- The resolved Contract closes each gap with a Decision that names who raised it, who decided, why, and what was rejected.
- Values invented to close a gap (formats, defaults, limits, mandatory changes) need a Decision that names those Fields, and `confirmed` provenance on them, never `stated`.
- In a test fixture, mark every resolving Decision `fixture-only` so nobody mistakes it for a real project decision.
