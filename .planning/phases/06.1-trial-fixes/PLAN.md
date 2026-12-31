# Phase 6.1 Plan: Trial Fixes

**Status:** GATE 1 passed 2026-12-31; all 8 tasks done and reviewed the same day (F-07). The founder accepted every recommendation: Q1 C, Q2 A, Q3 A, Q4 A, Q5 B (F-08 added), Q6 known limits.
**Created:** 2026-12-31 by an Opus member, from `master` at `7b98784` (Phases 1 to 6 merged, 4,426 tests).
**Goal:** Fix what the first trial on a real repo and the sample flow found, and nothing else.
**Mode:** mvp · **Depends on:** Phase 6 (merged). Phase 7 stays out of scope.
**Read with:** GLOSSARY.md, ADR-0002, ADR-0009, ADR-0010, `docs/formats.md` (DEV Workflow, Tester Workflow, Contract Ready, Git plans), the Phase 6 PLAN.

## Founder rules that bind this plan

1. **Small.** Only the bugs below. A new gap found on the way goes under "Known limits" or to the founder, not into a task.
2. **Test first.** Each code fix starts with a test that fails on `7b98784` for the reason given here.
3. **No live-agent claims.** What only an agent run can show is a line in a manual script, marked "chưa chứng minh".
4. **Constraints.** CLI: no LLM SDK, no network, no process spawning. Runtime deps stay `commander`, `yaml`, `zod`, `docx`. No change to eslint, package, tsconfig, vitest or prettier configs. Adapters are wiring only.
5. **The wave ends** with a Sonnet pitch update, an Opus review, then the commit. At most 2 Opus members at once. Parallel tasks share no file.
6. **Private material.** Never name the bank, project or feature of the trial; never quote its requirement text.

## Verdicts on HEAD

"Ran" = reproduced with the CLI in a temp folder. "Read" = confirmed in the code or skill text only.

| # | Verdict | Root cause | Smallest fix | Task |
| --- | --- | --- | --- | --- |
| B1 | **Reproduced** (ran: `verify: passed (no dev/<feature> branch, 2 changed paths)`, exit 0) | `src/gate/verify.ts:96` leaves `onBase` undefined when the base has no such feature, so line 103 skips every DEV rule. `verify/no-feature` (`paths-rules.ts:30`) looks only at code paths. The summary (`src/cli/commands/verify.ts:166`) then names the wrong cause | On `dev/<f>`, when the base has no `<f>` and a changed path is under `.continuum/features/<f>/`, report `verify/not-handed-off`. Correct the summary | F-01 |
| B2 | **Guidance gap** (read) | `dev start` and `tester start` take the newest version in the working tree (`dev/start.ts:144`), which is the base's only if nobody merged `ba/<f>`. No skill forbids that merge. The CLI runs no git, so it cannot tell | One rule in the DEV and Tester skills, one sentence in the BA skill. F-01 is the backstop for a DEV PR; `verify/tester-scope` already fails the Tester PR | F-05 |
| B3 | **Known limit** | Publish and PR plans and the skills call `gh` | None | — |
| B4 | **Known limit** | The Tester folder is a plain folder, not a .NET test project | None | — |
| B5 | **Guidance gap** (read) | `skills/continuum-test-design/SKILL.md` step 7 decides `automated` with no regard to which surface the repo holds, and its Inputs do not name the manifest | Read the top-level manifest and README; a case with no surface in this repo is `automated: false`, or is written at the API the Contract describes | F-05 |
| B6a | **Reproduced** (ran: exit 3 `dev/no-state`) | `src/cli/commands/trace.ts:79-86` requires a DEV state | With no DEV state, trace the Test Spec's version, else the latest; phase and files are empty | F-02 |
| B6b | **Not a CLI bug; dropped** | The hook guards only the checkout it is installed in. The trial's Tester worked in a checkout that had only the DEV hook. `hosts/claude-code/continuum-tester/references/host.md` and `docs/setup/tester.md` already say "own clone" and tell the agent to report a missing entry. Hooks are Tier 2, so the Workflow must not depend on one | None. One script line checks it live | F-05 (script line) |
| B7 | **Reproduced** (ran: v1 published with 5 findings, then `dev start` exit 0). The BA skill **does** warn (`skills/continuum-ba/SKILL.md:169`), so that part is dropped | `dev/start.ts:144` and `src/gate/verify.ts:64` never look at the Readiness Gate; `docs/formats.md:993` trusts the merge of the BA PR, which nothing enforces with CI off | Decision Q1 ⚠ | F-04 |
| S1 | **Reproduced** (ran: the publish plan's `git add` lists neither file) | `planFiles` (`src/cli/commands/publish.ts:216`) omits `reviewState` and `commentLedger`. Also, `review record` runs after the publish plan, so the newest record would still be uncommitted | Add the two files. The BA skill runs `publish` once more after recording: an unchanged publish writes no version and returns the plan (Q2) | F-03, F-05 |
| S2 | **Reproduced** (ran: exit 3 `dev/wrong-step`) | `runDevResume` tests local Defects (`dev/resume.ts:200-208`) before it offers the sync that brings them | At `finish` without `--synced`, return the sync plan. `dev/wrong-step` stays for `--synced`, and for a repo with no remote | F-02 |
| S3 | **Reproduced; the hash is by design** (ran: "unpublished changes since v2" while `diff` says `none`; `publish` wrote v3) | The hash covers `{ contract, decisions }` (`src/version/publish.ts:59`), and `status.ts:78` reports only "same" or "changed" | Change what `status` says, not the hash (Q3) ⚠ | F-03 |
| S4 | **Reproduced as a guidance gap** (read; `status` count per the sample log) | `verify` treats an answered Tester Escalation as settled (`dev-rules.ts:105`), but `status.ts:107` counts every `open` file, and no Tester skill text says when to run `tester escalate --close` | `status` uses the same meaning as `verify`; the skill closes the Escalation (Q4) | F-03, F-05 |
| S5 | **Reproduced** (ran for both commands: no `.work/` after the start) | Only the BA `start` calls `refuseUnsafeWorkDir` (`start.ts:184`) | Call it in `dev start` and `tester start` | F-02 |
| S6 | **Reproduced** (ran: exit 2, three missing keys) | Help text, `dev/register.ts:28-34`. `skills/continuum-plan/SKILL.md` already shows the keys | Name all four keys in the help | F-02 |

**Found while planning, not in the brief (N1, Q5).** A DEV who is at `plan`, `implement` or `finish` when a Change reaches the base has no command to move to the new version. `dev start` only reports the state, `dev plan` refuses another version, and `dev resume` moves versions only from `escalated`. `verify/stale-contract` says "sync, re-plan", which the CLI then does not allow. Read in the code, not run. The trial's DEV was in this position.

## One-way doors (marked ⚠)

- ⚠ **F-04 (B7):** two new rule codes, `dev/readiness-failed` and `verify/readiness-failed`. The Readiness Gate becomes a condition for starting and for merging DEV work. `publish` still never requires it.
- ⚠ **F-03 (S3):** one added key in the `status` JSON, `newDecisions`. The `draft` values, the content hash and `c14n-v1` do not change.
- **Small meaning changes, no new code or format:** `verify/not-handed-off` also covers "the base has no such feature"; `open.escalations` in `status` leaves out answered Tester-raised Escalations; `trace` works without a DEV state.

## Tasks

One wave. Size: **S** = one or two source files · **M** = several files, or shared test fixtures. Every code task runs the suite, lint and typecheck, and keeps coverage at 80% or more.

**F-01 `verify` fails a DEV PR whose feature is not on the base (B1)** (S, Opus). Deps: none.
- Files: `src/gate/verify.ts`, `src/gate/verify-rules/dev-rules.ts`, `src/cli/commands/verify.ts` (summary); `test/gate/verify.test.ts`, `test/gate/verify-cli.test.ts`.
- Failing tests first: `dev/<f>` with only `.continuum/features/<f>/` paths and no `<f>` on the base gives `verify/not-handed-off`, exit 1, and a summary naming the feature as not on the base.
- Must stay the same: an exempt-only PR from any branch passes; code on such a branch still gives `verify/no-feature`; `tester/` and `ba/` results are unchanged.

**F-02 DEV and Tester command fixes (S2, S5, S6, B6a)** (M, Sonnet). Deps: none.
- Files: `src/cli/commands/dev/resume.ts`, `dev/start.ts`, `dev/register.ts`, `src/cli/commands/tester/start.ts`, `src/cli/commands/trace.ts`, `src/diff/trace.ts`; `test/cli/dev-workflow.test.ts`, `tester-workflow.test.ts`, `escalation-trace.test.ts`, `help.test.ts`, `test/criteria/sc4-defect-routing.test.ts`, `test/diff/` (trace).
- Failing tests first:
  - S2: at `finish` with no local Defect, `dev resume` returns `data.sync` and writes nothing; with `--synced` and still no Defect it gives `dev/wrong-step`.
  - S5: both start commands create `.continuum/.work/` with its `.gitignore`, also when the state already exists (a fresh clone). A symlinked folder gives `plan/unsafe-path` and no state is written. The call that only prints a sync plan still writes nothing.
  - S6: the help names `schemaVersion`, `feature`, `contractVersion` and `phases`.
  - B6a: with no DEV state, `trace` exits 0 on the Test Spec's version, or the latest when there is no Test Spec; it says there is no DEV state and lists no `no code` gap. A feature with no published version is still refused. This replaces the test that expects `dev/no-state`. Output with a DEV state is byte-identical.

**F-03 `publish` and `status` (S1, S3, S4)** (M, Sonnet). Deps: none; S3 and S4 need Q3 and Q4.
- Files: `src/cli/commands/publish.ts`, `src/cli/commands/status.ts`; `test/cli/publish.test.ts`, `publish-git.test.ts`, `status.test.ts`.
- Failing tests first:
  - S1: the plan stages `state/review.yaml` and `review/comments.yaml` when they exist, for a new and for an unchanged publish. Without them the plan is byte-identical.
  - S3: same Contract plus one new Decision gives "same Contract as v2; 1 Decision not in a version (DEC-…)" and `newDecisions: [DEC-…]`; `draft` stays `changed`. An edited Contract keeps today's text. The hash goldens do not change.
  - S4: a Tester-raised Escalation named in a Decision's `answers` is not counted as open; a DEV-raised one still is, until `dev resume`.

**F-04 Readiness Gate at `dev start` and in `verify`, and `docs/formats.md` (B7)** ⚠ (M, Opus). Deps: F-01, F-02, F-03; Q1. Without Q1 only the `docs/formats.md` part remains, and Sonnet takes it.
- Files: `src/cli/commands/dev/start.ts`, `src/cli/commands/verify.ts`, `src/gate/verify.ts`, `src/gate/verify-rules/dev-rules.ts`, `dev/register.ts` (start help); `docs/formats.md` (the two codes, the sentence at "Handed off", and the text that F-01 to F-03 changed); `test/helpers/dev-fixture.ts`, `test/gate/verify.test.ts`, `verify-cli.test.ts`, `test/criteria/sc4-defect-routing.test.ts`, `sc5-verify.test.ts`, `test/cli/dev-workflow.test.ts`, `help.test.ts`.
- How: recompute with the existing `snapshotGate` (`src/ready/contract-ready.ts:100`), never the recorded `readiness`. `verify` uses the base tree's versions and Decisions and the tie-breaker of the trusted config.
- Failing tests first:
  - `dev start --synced` on a latest version that fails the Gate gives `dev/readiness-failed` and writes nothing. An existing DEV state is still reported.
  - A `dev/<f>` PR gives `verify/readiness-failed` when neither the DEV's version nor the newest base version passes. This keeps a DEV from being trapped when a later Clarification fixes the Gate; a later Change is already `verify/stale-contract`.
  - A forged `readiness: { passed: true }` does not help.
- **Main cost:** the shared fixture `test/fixtures/synthetic/minimal-valid.yaml` itself fails the Gate (4 findings). Several DEV and `verify` tests build on it. Derive a passing Contract in the tests; do not edit the shared fixture, which other tests need as it is.

**F-05 Skills, setup docs and script lines (B2, B5, S1, S4, B6b)** (M, Sonnet). Deps: F-01, F-02, F-03. Parallel with F-04.
- Files: `skills/continuum-ba/SKILL.md`, `skills/continuum-ba/references/review-plans.md`, `skills/continuum-dev/SKILL.md`, `skills/continuum-tester/SKILL.md`, `skills/continuum-tester/references/steps.md`, `verify.md`, `skills/continuum-test-design/SKILL.md`; `docs/setup/dev.md`, `docs/setup/tester.md`; `docs/ba-test/kiem-tra-review.md`, `kiem-tra-dev.md`, `kiem-tra-tester.md`; `src/embedded/skills.generated.ts` (regenerated); `test/skills/`.
- Content:
  - B2: the BA says that DEV and Tester start only once the pull request is merged to the base branch. DEV and Tester never merge or branch from `ba/<feature>`; with no version on the base, they stop and wait.
  - B5: step 7 as in the verdict table; the Slot brief in `steps.md` names the top-level manifest and README. The source stays closed.
  - S1: after `review record` or `jira record`, and when Resolve Review ends with no Contract edit, run `continuum publish` again and carry out its plan. If it unexpectedly reports a new version, tell the BA.
  - S4: once a passing re-run closes a `requirement-gap` Defect, close its Escalation with `continuum tester escalate <feature> --close <ESC-id>`.
- Script lines, each "chưa chứng minh": the BA's agent commits the review record; the DEV's and Tester's agents wait for the base branch; UI cases on a backend-only repo are not marked automated; the Tester's checkout holds the read hook entry before the session starts.
- Tests: a content assertion per new rule in `test/skills/`; the existing size, link and command-name checks; anonymisation on the docs.

**F-08 A DEV mid-work can move to a new Contract Version (N1)** (M, Opus). Deps: F-04, F-05. Runs alone.
- Files: `src/cli/commands/dev/resume.ts` and the DEV state code it needs, `dev/register.ts` (help); `docs/formats.md`; `skills/continuum-dev/SKILL.md` and the embedded file; `docs/ba-test/kiem-tra-dev.md` (one line, "chưa chứng minh"); `test/cli/dev-workflow.test.ts`, `help.test.ts`, `test/skills/`.
- **Reproduce first:** N1 was only read in the code. Write the failing test (DEV at `plan`, `implement` and `finish`, a Change on the base, no command moves the DEV). If it does not reproduce, stop, change nothing and report.
- Then: when the newest version is a **Change** from the DEV's version, `dev resume` moves the DEV to `plan` on it from any Step, through the existing sync plan and `--synced`. A Clarification moves nobody, as today. The new version must pass the Readiness Gate (F-04), also from `escalated`; a refusal writes nothing.
- The skill also says what to do on `dev/readiness-failed` (left over from F-04).
- Must stay the same: resume from `escalated` and for a Defect at `finish` when there is no Change; with no Change and nothing to resume, `--synced` still gives `dev/wrong-step`.

**F-06 Pitch update** (S, Sonnet). Deps: F-08.
- `docs/pitch/tinh-nang.md` (Vietnamese): what the trial found and what is now fixed, the B7 rule as decided, B3 and B4 as known limits, new test count, log entry.

**F-07 Review, STATE and ROADMAP, commit** (M, Opus). Deps: F-06.
- Check each verdict row against its test. Scan: the head cannot make the new `verify` rules pass; the new `.work/` calls follow no symlink; no private name in any file. Rerun the reproductions in this plan. Full suite, coverage, lint, typecheck, Prettier; binary vs Node smoke of `verify`, `trace` and `dev start`. Update STATE and ROADMAP; commit.

### Parallel groups and file ownership

| Group | Tasks | Hot files |
| --- | --- | --- |
| a | F-01 (Opus) ∥ F-02 (Sonnet) ∥ F-03 (Sonnet) | `verify*` · `dev/*`, `tester/start.ts`, `trace.ts`, `help.test.ts` · `publish.ts`, `status.ts` |
| b | F-04 (Opus) ∥ F-05 (Sonnet) | `verify*`, `dev/start.ts`, `help.test.ts`, `docs/formats.md` · `skills/**`, embedded file, `docs/setup/`, `docs/ba-test/` |
| c | F-08 (Opus), alone | `dev/resume.ts`, `docs/formats.md`, `skills/continuum-dev/` |
| d | F-06, then F-07 | `docs/pitch/` · STATE, ROADMAP |

`src/cli/main.ts` is not touched. Nobody but F-04, and F-08 after it, edits `docs/formats.md`; group a hands F-04 its text changes in the task report. If `test/docs/formats.test.ts` needs a change, F-04 makes it.

**Totals: 8 tasks, 4 Opus (F-01, F-04, F-07, F-08) and 4 Sonnet (F-02, F-03, F-05, F-06).** Never more than one Opus at once.

## Known limits (accepted; no task)

- **GitHub only (B3).** Plans and skills use `gh`. On GitLab or a plain remote, a person opens and merges the request and runs `verify` by hand.
- **No .NET test project (B4).** The Tester folder must already fit the repo's test runner. `dev.testerTests.dir` can point at a test project a person has set up; this has not been tried.
- **The CLI cannot see that a tree holds a merged `ba/<feature>` (B2).** It runs no git. A DEV PR is caught at `verify`.
- **`verify/not-handed-off` depends on the branch name (B1).** A pull request with only `.continuum/` files from a branch not named `dev/<feature>` still passes; with code it fails `verify/no-feature`.
- **The read hook guards one checkout (B6b)** and is Tier 2.
- **`dev start` and `verify` check the Readiness Gate, not Contract Ready (B7).** Sign-off needs evidence from the Review Surface and stays with `ready` and `handoff plan`. `tester start` does not check the Gate.
- **A publish for a Decision alone still makes a version (S3).**
- **Pulled comments stay local until the next publish plan (S1).** `ready` and `handoff plan` need only `state/review.yaml`.
- **Skill changes (B2, B5, S1, S4) are shown only as text** until a person runs the scripts.
- **A classification Decision can only add work for the DEV (N1).** `dev resume` moves on every Change of the default table, even one the BA downgraded, because `verify` does not trust Decision files that an agent can write. It also moves when a Decision raises a Clarification to a Change, but `verify` does not report that case.
- **`test/cli/dev-workflow.test.ts` is over the 800-line guideline.** Not split in this round.
- **`handoff plan` still mirrors an answered Tester Escalation to Jira as open** until the Tester closes it (found in F-07). `status` and the pull request body no longer count it.
- **The Jira story key needs a second, small pull request** after the BA's is merged (S1, F-07). A DEV merges it.
- **Other trial friction (B8 to B12 of the trial review)** is outside this round.

## Founder decisions (grilling format)

Trả lời bằng số và **"Duyệt"** để nhận khuyến nghị, hoặc ghi lựa chọn khác. ⚠ = khó đảo ngược.

1. ⚠ **Q1 (B7). Chặn DEV khi Contract Version không đạt Readiness Gate ở đâu?**
   - A. Chỉ ở `dev start`: báo sớm, nhưng không bắt được nhánh đã bắt đầu từ trước.
   - B. Chỉ ở `verify`: là chốt chặn chính thức, nhưng DEV biết muộn, khi đã code xong.
   - C. Cả hai, cùng một phép tính.
   - D. Không chặn, ghi là giới hạn đã biết.
   - **Khuyến nghị: C.** Chỉ kiểm Readiness Gate, tính lại từ snapshot. Sign-off vẫn thuộc `ready` và `handoff plan`, vì cần bằng chứng từ Confluence. Đổi lại: phải sửa dữ liệu mẫu của nhiều test.
2. **Q2 (S1). Commit `state/review.yaml` và `review/comments.yaml` bằng cách nào?**
   - A. Thêm hai file vào plan của `publish`; skill BA chạy lại `publish` sau khi ghi kết quả review.
   - B. Cho `review record` và `review pull` in ra một loại git plan mới (thêm một định dạng).
   - **Khuyến nghị: A.** Không thêm định dạng. Đổi lại: bước chạy lại phụ thuộc vào skill.
3. ⚠ **Q3 (S3). Decision trả lời Escalation làm `status` báo nháp đã đổi. Sửa ở đâu?**
   - A. Giữ hash, `status` nói rõ "Contract giống v2, có N Decision chưa nằm trong version nào" và thêm khoá JSON `newDecisions`.
   - B. Bỏ các Decision này khỏi hash: phải có thuật toán hash mới, ảnh hưởng tới Sign-off đã gắn với hash.
   - C. Cho `publish` từ chối khi chỉ có Decision mới.
   - **Khuyến nghị: A.**
4. **Q4 (S4). Escalation đi kèm Defect `requirement-gap` khi BA đã trả lời?**
   - A. `status` không đếm nó là open nữa, giống `verify`; Tester vẫn là người đóng, và skill nhắc đóng sau lần chạy đạt.
   - B. `escalation answer` tự đổi trạng thái file: BA sẽ sửa file do Tester tạo, dễ xung đột khi merge.
   - **Khuyến nghị: A.**
5. **Q5 (N1, phát hiện thêm). DEV đang làm dở mà BA đưa một Change lên base thì chưa có lệnh nào chuyển DEV sang version mới. Có sửa trong đợt này không?**
   - A. Không: ghi là giới hạn đã biết và lập kế hoạch riêng, vì đây là một bước chuyển mới của Workflow.
   - B. Có: thêm một task Opus, cho `dev resume` chuyển về `plan` trên version mới từ mọi Step.
   - **Khuyến nghị: B.** Đây là tình huống thường gặp, lần chạy thử đã rơi vào, và thông báo của `verify` đang yêu cầu một việc CLI không cho làm. Nếu duyệt, thêm **F-08** (M, Opus), chạy một mình sau nhóm b và trước F-06; tổng thành 8 task, 4 Opus và 4 Sonnet.
6. **Q6 (B3, B4). GitLab và .NET để làm giới hạn đã biết trong đợt này?**
   - **Khuyến nghị: Duyệt.** Mỗi việc cần thiết kế riêng, không phải sửa lỗi.

## Risks

| # | Risk | Likelihood / impact | Mitigation |
| --- | --- | --- | --- |
| R1 | F-04 hides a regression while changing shared test data | Medium / High | Leave `minimal-valid.yaml` alone; F-07 reviews the fixture diff first |
| R2 | The new `verify` rules block an honest PR | Low / Medium | Narrow conditions in F-01 and F-04, each with a "still passes" test |
| R3 | The second `publish` in the BA skill makes an unwanted version when the draft or a Decision has changed | Low / Medium | Run it right after recording; the skill reports a new version |
| R4 | Skill edits do not change what agents do | Medium / Medium | Script lines; "chưa chứng minh" in the pitch |
| R5 | A repo already holds DEV work on a version that fails the Gate | Low / Medium | The message names the fix: the BA publishes a version that passes. If that is a Change, the DEV needs Q5 |
