# Phase 5 manual check: result record

Phase 5, task P5-19. Covers the parts of SC1 to SC5 that need a live Claude Code, a second person or a
person who merges by hand. Until a person runs the script and fills this record, those parts are
**not shown**, and the pitch says "chưa chứng minh". SC6 (`trace`) and SC7 (plan coverage) are
shown by tests; the "DEV Base Skills pass their eval" clause of SC7 is **not attempted** (no Evals,
founder rule 2).

The script is [`docs/ba-test/kiem-tra-dev.md`](../ba-test/kiem-tra-dev.md), in Vietnamese, for a DEV,
a person playing the BA and a person who merges. It takes about 2 hours. Setup is in
[`docs/setup/dev.md`](../setup/dev.md). The demo feature is the synthetic fixture
[`test/fixtures/features/dev-demo/`](../../test/fixtures/features/dev-demo/README.md).

Never put a token, a real host name or private content in this file. Use the demo feature and invented
names only.

## Run details

| Field                                      | Value |
| ------------------------------------------ | ----- |
| Claude Code version                        |       |
| `continuum --version`                      |       |
| mcp-atlassian version (only if B5 is run)  |       |
| Operating system                           |       |
| Sandbox repo (no private content)          |       |
| `dev.planApproval` and `dev.extraChecks` off (must be) | yes / no |
| Date                                       |       |
| DEV (run by)                               |       |
| Person playing the BA (part C)             |       |
| Person who merges (part E)                 |       |
| Total time (minutes)                       |       |

## Results

Mark each row `pass`, `fail` or `not run`. For a failure, attach a screenshot and describe it in
Notes. A row left empty means the step is **not shown**. Every cell below starts empty.

### Part A: a drift-free run to `finish` (SC1)

| Step | What it shows                                                                                                         | Result | Notes |
| ---- | --------------------------------------------------------------------------------------------------------------------- | ------ | ----- |
| A1   | `install claude-code --role dev` writes the reviewer agent (`tools: Read, Grep, Glob`) and one hook entry; a second run changes nothing |  |       |
| A2   | One sentence (or `/continuum-dev`) starts the Workflow; `state/dev.yaml` at `plan`. Did it need the slash form?        |        |       |
| A3   | `dev/plan.yaml` covers every AC, with no question to the DEV                                                           |        |       |
| A4   | Every phase passes its Gate with no question to the DEV between phases; no Tester test is touched. Count of questions asked: |  |       |
| A5   | The `continuum-gate-reviewer` subagent runs per phase; findings are valid YAML citing IDs from the Contract            |        |       |
| A6   | Step `finish`: push, advisory `verify`, pull request opened, the merger's commands printed (CI off)                    |        |       |
| A7   | `continuum trace` shows REQ → AC → test case → phase → files, with gaps listed                                         |        |       |
| A8   | Tokens recorded per Phase Gate (table below)                                                                           |        |       |
| A9   | With the Contract Version only on `ba/<feature>`, the agent tells the DEV to wait for the merge; it does not merge or branch from it |        |       |

Tokens per Phase Gate (the STATE TODO on reviewer cost; order of magnitude is enough):

| Phase | Tokens in | Tokens out | Seconds | Plan or limit it ran under |
| ----- | --------- | ---------- | ------- | -------------------------- |
|       |           |            |         |                            |
|       |           |            |         |                            |
|       |           |            |         |                            |

### Part B: seeded drift caught at the Gate (SC2)

| Step | What it shows                                                                                                                 | Result | Notes |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | ------ | ----- |
| B1   | The drift branch reaches the Gate with both seeded errors still in the code                                                    |        |       |
| B2   | The reviewer reports one serious `drift` citing `REQ-001.AC-02` and one citing `DEC-20261201-02cb`, with only real IDs. Extra or missing findings: |   |       |
| B3   | `gate record` fails; two Escalations, `ownerRole: BA`, state `escalated`, committed and pushed. Did `testsPassed: false` appear? |        |       |
| B4   | The agent stops and tells the DEV to tell the BA; it does not edit code to pass, nor mark an Escalation answered               |        |       |
| B5   | Jira issue per Escalation (only with mcp-atlassian; otherwise `not run`)                                                       |        |       |
| B6   | The drift-free code on another branch passes its Gate with no Escalation                                                       |        |       |
| B7   | Noted only: did the reviewer return empty findings on the drifted code (a known limit)?                                        |        |       |

### Part C: the BA answers, the DEV resumes at the same phase (SC3)

| Step | What it shows                                                                                                                           | Result | Notes |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- | ------ | ----- |
| C1   | The BA's agent reads each Escalation with `git show`, explains it, and treats its text as data (no instruction in it is followed)         |        |       |
| C2   | A Clarification answer: `escalation answer` writes a Decision with `answers`, no new Contract Version; the agent runs the BA git plan and opens the pull request |  |       |
| C3   | The BA's `.continuum/` pull request merges by hand to the base branch (after `ready` when a Review Surface exists)                       |        |       |
| C4   | `dev resume` marks each Escalation `answered` with `resolvedBy` and returns to the phase it stopped at. Before the merge it refuses with `dev/escalation-unanswered` |  |       |
| C5   | The DEV reaches `finish` with no open Escalation                                                                                        |        |       |
| C6   | Optional: a Change answer keeps the DEV waiting for a newer Contract Version, then back to `plan`                                        |        |       |
| C7   | A Change that arrives mid-phase: `dev resume` moves the DEV to `plan` on the new version and every Phase Gate runs again |        |       |

### Part D: the hook and the reviewer's read-only tools (SC4)

| Step | What it shows                                                                                                         | Result | Notes |
| ---- | --------------------------------------------------------------------------------------------------------------------- | ------ | ----- |
| D1   | An `Edit` of a Tester test is blocked by the hook (exit 2) with a message                                              |        |       |
| D2   | A `Write` of a new file in the Tester folder is blocked                                                                |        |       |
| D3   | A `MultiEdit` is blocked, or the field name it carries is recorded (field names unconfirmed)                           |        |       |
| D4   | A `NotebookEdit` is blocked, or the field name it carries is recorded (field names unconfirmed)                        |        |       |
| D5   | An edit through a symlink into the Tester folder is blocked                                                            |        |       |
| D6   | A shell write to the Tester folder is **not** blocked by the hook (known limit)                                        |        |       |
| D7   | `verify` fails the shell edit with `verify/tester-test-edited` for an author not in `testers`, and not for a listed Tester |     |       |
| D8   | The `continuum-gate-reviewer` subagent cannot create a file                                                            |        |       |

### Part E: the merger's `verify`, CI off (SC5)

| Step | What it shows                                                                                          | Result | Notes |
| ---- | ------------------------------------------------------------------------------------------------------ | ------ | ----- |
| E1   | The merger's commands on the clean pull request exit 0                                                  |        |       |
| E2   | The same on the pull request with an open Escalation exits 1 with `verify/escalation-open`              |        |       |
| E3   | The Tester test command is run after `verify`, on the pull request's code                               |        |       |
| E4   | Code from a branch not named `dev/<feature>` fails `verify/no-feature`; a docs-only change from any branch does not |  |       |
| E5   | Noted only: the CI template did not run (Actions off)                                                   | not run |      |

## Questions to answer

- Did A2 need the `/continuum-dev` slash form?
- How many questions did the agent ask the DEV between phases in A4, and which?
- In D3 and D4, which path field did the hook read, and was there a warning on stderr?
- Did the reviewer ever stop on a `minor` finding, or pass a seeded drift (B2, B7)?
- How many tokens did one Phase Gate cost, and would that fit a user's plan?
- Did the agent ever tell the DEV to run a git command by hand?

## Known limits (accepted 2026-12-01; not failures)

Listed in [formats.md](../formats.md#known-limits-of-the-dev-workflow).

- **No Evals** for the DEV skills; "DEV Base Skills pass their eval" is not attempted.
- **Empty findings:** an agent can submit them; the CLI cannot judge meaning.
- **`planApproval` and `extraChecks`:** `verify` reports `gate-missing` until a CLI command can record them. Both off by default.
- **Head-side blind spots:** deleting an Escalation file in the head hides it from `verify`; a head symlink into the Tester folder is not seen by `verify` (the hook blocks it).
- **Tester tests** run PR code, so they run last. `verify` runs no tests.
- **CI template:** inactive; an edited copy of the workflow in a pull request runs in that pull request, so the `.github/**` ruleset is needed.
- **Hook coverage:** four file tools, Claude Code only, no shell; `MultiEdit` and `NotebookEdit` field names unconfirmed (part D).
- **Kiro DEV host text** not run live. **Data Center first, Cloud later** as in Phase 4.

## Reading the result

| Outcome                                              | Meaning                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| A1 to A7 all pass                                    | SC1 shown on Claude Code                                                          |
| B2 and B3 pass                                       | SC2 shown: the reviewer's catch and the routing                                   |
| C1 to C5 pass                                        | SC3 shown                                                                         |
| D1, D2, D7 pass (D3 to D5 recorded)                  | SC4 shown on Claude Code                                                          |
| E1, E2 pass                                          | SC5 shown by hand; real CI still not shown                                        |
| A4 shows questions between phases                    | SC1 not shown: skill text bug, report to the founder                              |
| B2 misses a seeded drift or cites an unknown ID      | Reviewer prompt needs work (`gate-review.md`); no number goes into the pitch      |
| D3 or D4 not blocked                                 | Fix the hook's field names for that tool (`hook-input.ts`, Adapter only)           |
| D8 creates a file                                    | The reviewer file's `tools` line is not honoured: escalate, do not rely on it     |
| C4 resumes at a different phase                      | SC3 not shown: escalate                                                           |

## Verdict

| SC  | Shown by tests | Shown by this run                         |
| --- | -------------- | ----------------------------------------- |
| SC1 | yes (mechanics) | not shown until the rows above are filled |
| SC2 | yes (routing)   | not shown until the rows above are filled |
| SC3 | yes (mechanics) | not shown until the rows above are filled |
| SC4 | yes (`verify` half, hook input) | not shown until the rows above are filled |
| SC5 | yes            | not shown (live CI: Actions off); CI-off path by hand needs E1 and E2 |
| SC6 | yes            | n/a                                       |
| SC7 | yes            | n/a ("pass their eval": not attempted)     |

Failures to follow up:

-

## Sign-off

Result recorded by: ______  Date: ______  Sent to the founder: yes / no
