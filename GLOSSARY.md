# Continuum

A set of standard, opinionated workflows for BA, DEV and Tester that run inside whatever coding agent a person already uses. BA workflows produce a Contract; DEV workflows verify work against that Contract at every Gate.

## Language

### Where work happens

**Host Agent**:
The AI agent a person already works in (e.g. Claude Code, Kiro, Codex, Antigravity). Continuum runs inside it and never replaces it.
_Avoid_: platform, coding agent (when meaning any host), tool

**Adapter**:
The thin, host-specific layer that lets one Host Agent run Continuum Workflows.
_Avoid_: wrapper, lớp bọc, integration, plugin

**Host Switch**:
Continuing an in-progress Workflow on a different Host Agent without losing its state.
_Avoid_: handoff (reserved for Role-to-Role), migration

### How work is structured

**Role**:
A kind of participant in the delivery process whose judgment a Workflow encodes. V1 has three: BA, DEV and Tester. Required Reviewers are not Roles.
_Avoid_: persona, user type

**Tester**:
The Role that designs tests from the Contract independently of the implementation and verifies the finished work against them.
_Avoid_: QA, QC

**Workflow**:
A standard Continuum procedure for one Role, made of ordered Steps.
_Avoid_: pipeline, process, flow, lớp điều phối

**Step**:
One unit of work inside a Workflow; it may end in a Gate.
_Avoid_: phase (unless referring to a DEV implementation phase), task, stage

**Slot**:
The fixed interface of a Step — its inputs, the output it must produce, and the Gate that checks it — into which a skill is plugged. Steps with no method to choose (e.g. Publish, Verify) have no Slot.
_Avoid_: hook, extension point

**Workflow Skill**:
The one skill per Role, owned by Continuum and never replaced, that walks a person through the Workflow's Steps, runs the Gates and raises Escalations. It decides *where* the work is; skills in Slots decide *how* it is done.
_Avoid_: orchestrator, router, main skill

**Base Skill**:
The default skill Continuum provides for a Slot; always available, and used whenever a person's own skill for that Slot is absent on the current Host Agent. It holds method only and never changes Workflow state itself.
_Avoid_: built-in skill, core skill

**Slot Brief**:
What the Workflow Skill hands to whichever skill fills a Slot: the inputs, the required output format and where to put it. A skill that spans several Steps cannot fill a Slot.
_Avoid_: prompt, context, instructions

**Start**:
The BA Workflow Step that begins work on a Contract from a starting request. It has no Slot.
_Avoid_: kickoff, init

**Elicit**:
The Slot that turns a starting request into a draft Contract by asking the BA questions, each with a recommended answer, and recording every answer at once.
_Avoid_: interview, discovery, clarify (which is a kind of Decision)

**Decompose**:
The Slot that splits the work into Requirements and acceptance criteria, then reviews its own result before the Gate.
_Avoid_: breakdown, analysis

**Resolve Review**:
The Slot that turns each review comment on a Contract Version into a Decision.
_Avoid_: address feedback, comment handling

**Publish**:
The Step that records a new Contract Version and hands it on for review: it snapshots the Contract and opens the change for review as a proposed change. It has no Slot.
_Avoid_: release, submit, push

**Update**:
The Step that begins a new draft after a Contract Version, so the Contract can be published again. It has no Slot.
_Avoid_: revision, reopen, Change (which is the alteration itself)

**Eval**:
A repeatable check that a Base Skill does its Slot's job on real BA material.
_Avoid_: benchmark, test (which is Gate evidence and must be deterministic)

**Gate**:
A checkpoint at the end of a Step where the result is checked against the Contract before the Workflow may continue. Gates judge outputs, never methods.
_Avoid_: checkpoint, approval, review

**Escalation**:
A Gate outcome that stops the Workflow and routes a question to the Role that owns it — requirement questions to BA, technical questions to DEV — because of serious drift or a question the Contract cannot answer.
_Avoid_: blocker, interrupt, ticket

**Defect**:
A failed test case found when verifying finished work, always linked to the acceptance criterion it checks, and classified as a code fault (to DEV), a requirement gap (to BA) or a wrong test (to Tester).
_Avoid_: bug (except as its Jira mirror), issue, Escalation

**Clarification**:
A Decision that resolves an ambiguity without changing any acceptance criterion's pass/fail outcome. Any rewording it brings is published as a new Contract Version that keeps Contract Ready without fresh Sign-off, unless a Required Reviewer escalates it to a Change.
_Avoid_: minor change, tweak

**Change**:
Any addition, removal or alteration of acceptance criteria, constraints or scope; it always creates a new Contract Version that needs fresh Sign-off.
_Avoid_: update, revision, clarification

### What is exchanged

**Contract**:
The structured artifact a BA Workflow produces and a DEV Workflow verifies against.
_Avoid_: spec, requirements doc, epic, artifact (unqualified)

**Contract Version**:
An immutable published snapshot of a Contract. Review, Sign-off and Handoff always refer to a specific Contract Version.
_Avoid_: draft, revision, release

**Contract Ready**:
The state of a Contract Version that has passed the Readiness Gate and holds a Sign-off from every Required Reviewer. A later Change produces a new Contract Version that is not Ready; a version whose differences are all Clarifications stays Ready.
_Avoid_: approved, final, done

**Requirement**:
One user-facing capability in a Contract, written as a user story (who, what, why) with a priority and a statement of how it can be tested on its own. Every Requirement has at least one acceptance criterion. A constraint (e.g. a response-time limit) is a Requirement too, stated through its acceptance criteria rather than a user story.
_Avoid_: feature (which is the whole Contract), story, FR, NFR (as a separate kind of thing)

**Field**:
One data item a Requirement shows or accepts, described by its type, whether it is mandatory, its limits, its format and its default. Behaviour around a Field (what happens when it is left empty or wrong) is an acceptance criterion, not part of the Field.
_Avoid_: control, component, field table row, trường thông tin (unqualified)

**Message**:
One user-facing text a Contract defines — an error, a notice, an email template, or a piece of interface text a test checks (a placeholder, tooltip or button label) — kept once and referred to by acceptance criteria rather than repeated in them. Parameters are written as `{name}` inside the text.
_Avoid_: error code (unless it is literally a code), toast, mẫu email (unqualified)

**Supporting material**:
Anything attached to a Contract that helps people understand it but does not decide pass or fail: mockups, design links, background, outside documents. Gates never check it and work is never judged against it; anything that must hold true belongs in an acceptance criterion or a Field.
_Avoid_: appendix, attachment, reference (unqualified)

**Acceptance criterion** (AC):
One testable condition of a Requirement, written in an EARS pattern; the unit that test cases, Defects and Clarifications refer to.
_Avoid_: acceptance scenario, Given/When/Then (a Test Spec form), rule

**Open Question**:
A point in a Contract that the BA could not settle and the AI could not reasonably infer — including an outside document a Requirement depends on that does not exist yet; it blocks the Readiness Gate until a Decision resolves it.
_Avoid_: TBD, NEEDS CLARIFICATION, assumption (an inferred item is not a question)

**Provenance**:
Where a Contract item came from: stated by the BA, AI-inferred, or confirmed by the BA. An AI-inferred item blocks the Readiness Gate until the BA confirms it.
_Avoid_: source, origin, status

### How people outside the repo take part

**Review Surface**:
A place where people who do not work in the repo read a published Contract Version and comment on it (e.g. a wiki page or an exported document). It never holds the authoritative content.
_Avoid_: source, mirror, publication

**Required Reviewer**:
A person whose Sign-off a project requires before a Contract Version can become Contract Ready (e.g. the business owner, an SA or Techlead confirming feasibility).
_Avoid_: approver, stakeholder (unqualified)

**Sign-off**:
A Required Reviewer's formal acceptance of one specific Contract Version — the "nghiệm thu tài liệu".
_Avoid_: approval, nghiệm thu (unqualified), acceptance (which in V2 may mean product UAT)

**Decision**:
A recorded resolution of a question or review comment: what was decided, who raised it, who decided, why, and what was rejected. Decisions are part of the Contract.
_Avoid_: note, comment resolution

**Readiness Gate**:
The machine-checked Gate a Contract must pass to become Contract Ready: every acceptance criterion in a recognised EARS pattern, no Open Questions, every Requirement identified and covered by at least one acceptance criterion, every Field fully described, every Message referred to exists and is used, every AI-inferred item confirmed by the BA. It checks form, not meaning; ambiguity is caught by Required Reviewers.
_Avoid_: validation, review

**Test Spec**:
The Tester's structured set of test cases derived from a Contract Version, each linked to the acceptance criteria it checks; written without reference to the implementation.
_Avoid_: test plan, test suite, test cases (unqualified)

**Handoff**:
The transfer of work from one Role to the next, with the Contract as the thing transferred.
_Avoid_: host switch, transition
