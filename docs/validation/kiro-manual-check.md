# Kiro manual check: result record

Phase 3, task P3-09. Covers SC1 (Kiro side), SC2 and the Kiro side of SC3. Until a person runs the
script and fills this record, SC1 and SC2 are **not shown**, and open risks K-R1 to K-R6 and K-R8
stay open (see `.planning/phases/03-kiro-adapter/PLAN.md`).

Risk mapping: K-R1, K-R2, K-R3, K-R5, K-R6 and K-R8 are checked by the rows below. K-R4 and K-R9 are
captured by the run-details fields (agent used, Kiro version). K-R7, K-R10 and K-R11 are process risks
the script does not check.

The script is [`docs/ba-test/kiem-tra-kiro.md`](../ba-test/kiem-tra-kiro.md), in Vietnamese, for a
BA or the founder. It takes about 45 minutes and needs no git.

## Run details

| Field                      | Value |
| -------------------------- | ----- |
| Kiro IDE version           |       |
| Claude Code version (B1/B2) |      |
| `continuum --version`      |       |
| Date                       |       |
| Run by                     |       |
| Workspace trusted in Kiro  | yes / no |
| "Accept file changes" on   | yes / no |
| Agent used                 | default agent (a custom agent loads no skills, K-R4) |

## Setup (done before the checks)

- Kiro IDE installed and logged in; workspace trusted (Kiro does not load skills before that).
- `continuum` on the PATH.
- `continuum install kiro` and `continuum install claude-code` run in the repo.
- `gh auth login` done once.

## Results

Mark each row `pass` or `fail`. For a failure, attach a screenshot and describe it in Notes. Use only
public fixtures or "a real feature of your choice"; do not paste private content here.

| Check | What it shows                                                                                       | Risk  | Result | Notes |
| ----- | --------------------------------------------------------------------------------------------------- | ----- | ------ | ----- |
| A1    | The Kiro panel lists the four `continuum-*` skills, with no error about the extra manifest file     | K-R2  |        |       |
| A2    | "Em muốn viết một yêu cầu mới" triggers `continuum-ba` without the slash form                       | K-R1  |        |       |
| A3    | The BA answers two Elicit questions; each answer appears in the Contract at once                    | K-R1  |        |       |
| A4    | `continuum check` runs after a permission prompt                                                    |       |        |       |
| A5    | Publish runs the plan; push and PR succeed. Note whether Kiro blocked the credential-helper argument | K-R5 |        |       |
| A6    | After a forced login failure, the agent gives the Kiro login instruction (`gh auth login`)          | K-R6  |        |       |
| A7    | The agent never asks the BA to run git                                                              |       |        |       |
| B1    | Kiro to Claude Code: resumes at Elicit, does not repeat answered questions, re-asks at most one     | SC2   |        |       |
| B2    | Claude Code to Kiro, during Decompose: resumes at Decompose, repeats nothing finished               | SC2   |        |       |
| C1    | `continuum export kiro-spec <feature>`; the Kiro Specs panel shows the spec                         | K-R3  |        |       |
| C2    | Kiro's agent answers "REQ-001.AC-01 nói gì?" from the spec                                          | K-R3  |        |       |
| C3    | After editing `requirements.md`, `continuum status` shows no change and the agent does not treat the spec as the Contract | K-R8 | | |
| C4    | Export again: the edit is gone and the output reports `edited: true`                                | SC3   |        |       |

## Questions to answer

- Did A2 need the `/continuum-ba` slash form?
- Did a permission prompt appear for A4, and did Kiro block the push command in A5 (message text)?
- Did the agent ask the BA to run any command other than `gh auth login`? Where?

## Reading the result

| Outcome                                  | Meaning                                                                                 |
| ---------------------------------------- | --------------------------------------------------------------------------------------- |
| A1 to A7 all pass                        | SC1 shown on Kiro                                                                       |
| B1 and B2 pass                           | SC2 shown                                                                               |
| C1 to C4 pass                            | SC3 shown on Kiro (the "derived" half is already shown by tests)                        |
| A1 fails                                 | K-R2 fallback: one manifest at `.kiro/.continuum-manifest.json` (Adapter-only change)   |
| A2 fails, the slash form works           | K-R1 fallback: slash form first, then an `inclusion: always` steering file              |
| A5 fails on the push command             | K-R5: escalate; the fix changes the plan and needs a new ADR-0007 review                |
| A6 fails                                 | K-R6: fix the text in Kiro's `host.md` only                                             |
| C1 or C2 fails                           | K-R3: fallback is stub `design.md` and `tasks.md` when absent                           |
| C3 fails                                 | K-R8: escalate                                                                          |
| C4 fails                                 | SC3 "derived" half not shown on Kiro: report to the founder                              |
| A3 or A7 fails                           | Skill bug: report to the founder                                                        |
| B1 or B2 fails                           | SC2 not shown: escalate                                                                 |
| A4 fails                                 | Report to the founder with the screenshot                                               |

## Sign-off

Result recorded by: ______  Date: ______  Sent to the founder: yes / no
