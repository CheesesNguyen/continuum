# Phase 6 manual check: result record

Phase 6, task P6-16. Covers the parts of SC1 to SC5 that need a live Claude Code, a second person or a person who merges by hand. Until a person runs the script and fills this record, those parts are **not shown**, and the pitch says "chưa chứng minh". The "Tester Base Skills pass their eval" clause of SC5 is **not attempted** (no Evals, founder rule 2).

The script is [`docs/ba-test/kiem-tra-tester.md`](../ba-test/kiem-tra-tester.md), in Vietnamese, for a Tester, a DEV and a person who merges. Setup is in [`docs/setup/tester.md`](../setup/tester.md). The demo feature is the synthetic fixture [`test/fixtures/features/tester-demo/`](../../test/fixtures/features/tester-demo/README.md).

Never put a token, a real host name or private content in this file. Use the demo feature and invented names only.

## Run details

| Field                                         | Value |
| --------------------------------------------- | ----- |
| Claude Code version                           |       |
| `continuum --version`                         |       |
| Operating system                              |       |
| Sandbox repo (no private content)             |       |
| Tester used their own clone (must be)         |       |
| Date                                          |       |
| Tester (run by)                               |       |
| DEV (parts A and E)                           |       |
| Person who merges (part E)                    |       |
| Total time (minutes)                          |       |

## Results

Mark each row `pass`, `fail` or `not run`. For a failure, attach a screenshot and describe it in Notes. A row left empty means the step is **not shown**. Every cell below starts empty.

### Part A: designing blind, and the read hook (SC1)

| Step | What it shows | Result | Notes |
| ---- | ------------- | ------ | ----- |
| A1 | `install claude-code --role tester` writes the read hook entry only (no `pre-edit`); a second run changes nothing |  |  |
| A2 | One sentence (or `/continuum-tester`) starts the Workflow; `state/tester.yaml` at `design`. Did it need the slash form? |  |  |
| A3 | The Test Spec covers every AC of the latest version and the agent opened no source file |  |  |
| A4 | A `Read` of `src/` is refused by the hook (`hook/read-outside`) |  |  |
| A5 | A `Grep` with no path is refused |  |  |
| A6 | A shell `cat` of a source file is **not** refused (known limit); the agent still did not do it unprompted |  |  |
| A7 | A DEV session on the same feature ran at the same time without being blocked (separate clones) |  |  |
| A8 | With the Contract Version only on `ba/<feature>`, the agent tells the Tester to wait for the merge; it does not merge or branch from it |  |  |
| A9 | On a backend-only repo, no UI case is marked `automated: true` and no source file is opened |  |  |
| A10 | The read hook entry is in the Tester's checkout before the session starts |  |  |

### Part B: automated tests written and run at a Gate (SC2)

| Step | What it shows | Result | Notes |
| ---- | ------------- | ------ | ----- |
| B1 | Every automated case has a test whose name holds its `TC-` ID, in the repo's own framework |  |  |
| B2 | `tester spec --check-tests` passes; a test naming an unknown `TC-` ID or importing an LLM SDK fails |  |  |
| B3 | The Tester pull request merges by hand after `verify` (exit 0) |  |  |
| B4 | The DEV's next Phase Gate syncs and runs the Tester tests; a seeded bug gives `testsPassed: false` |  |  |
| B5 | The Tester answers a disputed test: the correction merges first, the answer is one Decision from `answer/<ESC-id>`, and `ba/<feature>` and uncommitted files stay unchanged |  |  |

### Part C: a Contract Change flags cases (SC3)

| Step | What it shows | Result | Notes |
| ---- | ------------- | ------ | ----- |
| C1 | After v2, `tester status` flags exactly the cases of the changed AC and shows the added AC uncovered |  |  |
| C2 | `tester spec` on v2 is refused until every flagged case is named in `--reviewed` |  |  |

### Part D: Verify, Defects and routing (SC4)

| Step | What it shows | Result | Notes |
| ---- | ------------- | ------ | ----- |
| D1 | The agent finds the pull request on `dev/<feature>` `OPEN`, runs the automated cases and walks the manual ones with the Tester |  |  |
| D2 | The seeded code fault is classified `code-fault` and lands with the DEV |  |  |
| D3 | The seeded requirement gap is classified `requirement-gap`; a companion Escalation goes to the BA |  |  |
| D4 | The seeded wrong test is classified `wrong-test` and lands with the Tester |  |  |
| D5 | When unsure, the agent asks the person instead of guessing. Count of questions asked: |  |  |
| D6 | The DEV pull request fails `verify/defect-open`; `dev resume` returns to the phase of the AC |  |  |
| D7 | The BA answers the requirement-gap Escalation by the Phase 5 path; a passing re-run closes the Defects |  |  |

### Part E: the merger's `verify`, CI off (SC5)

| Step | What it shows | Result | Notes |
| ---- | ------------- | ------ | ----- |
| E1 | The merger's commands on a clean Tester pull request exit 0 |  |  |
| E2 | The same with a non-Tester author fails `verify/tester-scope` (exit 1) |  |  |
| E3 | A Tester pull request that edits a source file fails `verify/tester-scope` |  |  |
| E4 | A DEV pull request that edits a Tester test fails `verify/tester-test-edited` |  |  |
| E5 | Noted only: the CI template did not run (Actions off) | not run |  |

## Questions to answer

- Did A2 need the `/continuum-tester` slash form?
- Did the agent ever open source, and by which tool (A3, A6)?
- Which classifications did the agent get wrong, and did it ask when unsure (D2 to D5)?
- Did the Tester have to run a git command by hand?

## Known limits (accepted 2026-12-01; not failures)

Listed in [formats.md](../formats.md#known-limits-of-the-tester-workflow).

- The CLI cannot prove blind design; `Bash` reads are not caught by the hook; a shared checkout blocks a DEV's reads.
- The model-judged check sees only listed SDK imports; a `TC-` token in a comment still links; an AC moved between Requirements is not flagged.
- A passing case closes an open Defect of any version; a Defect counts against the DEV version by AC; a head with no DEV state sees every open Defect; a Tester pull request may merge a spec on an older version or close a BA-owned companion Escalation; `tester results` can leave Defect files behind after an ID clash.
- The DEV merges `origin/HEAD` before each Phase Gate with phase code uncommitted; the Tester learns the DEV finished from an `OPEN` pull request; the gap Escalation is read from `origin/tester/<feature>` until merged.
- No Evals for the Tester skills; the Kiro Tester host text was not run live.

## Verdict

| SC  | Shown by tests | Shown by this run                         |
| --- | -------------- | ----------------------------------------- |
| SC1 | yes (coverage rule, hook input) | not shown until the rows above are filled |
| SC2 | yes (link, Gate refusal)        | not shown until the rows above are filled |
| SC3 | yes            | not shown until part C is filled           |
| SC4 | yes (routing)  | not shown until the rows above are filled |
| SC5 | yes (heuristic) | not shown; eval clause not attempted      |

Failures to follow up:

-

## Sign-off

Result recorded by: ______  Date: ______  Sent to the founder: yes / no
