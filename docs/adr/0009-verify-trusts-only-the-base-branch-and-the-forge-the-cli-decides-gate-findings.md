---
status: accepted
---

# `continuum verify` trusts only the base branch and the forge's own facts; a Gate reviewer's verdict is input, and the CLI decides

Builds on [ADR-0003](0003-fix-the-protocol-not-the-method.md), [ADR-0007](0007-cli-never-runs-git-it-emits-a-publish-plan.md) and [ADR-0008](0008-review-surface-and-jira-calls-run-in-the-host-agent-and-ci.md).

`continuum verify` reads its trusted inputs only from a checkout of the base commit (the config and the Contract Versions) and from facts the forge reports (the changed files, the head branch and the pull request author). The pull request head is data. A Contract Version counts as handed off when it is on the base branch, byte for byte. DEV work is keyed on the branch `dev/<feature>`. The Tester-test folder is protected by the pull request author's login against the trusted Tester list. In a pull request with code, the config may only tighten Gates. At a Phase Gate, a model reviewer returns structured findings; the CLI checks every cited ID and decides pass, fail and routing.

We chose this because the DEV's agent writes the pull request branch, so anything read from the head can be forged: a Gate result, an Escalation state, a Tester list, a loosened config. A rule is only as strong as the source of its input. The base commit and the forge's own facts are the two sources the agent does not control. The reviewer is a model and the CLI cannot judge meaning, so the split is: the model judges, the CLI checks that the judgement cites real Contract items and decides what follows.

## Considered Options

- **Read everything from the pull request head, including the config**: rejected. A head that drops a Tester from the config and edits a Tester test in the same pull request would pass its own check.
- **Re-fetch the Sign-off evidence on every code pull request**: rejected. It is stronger, but it puts the Confluence token into every DEV job. "On the base branch" already means the Phase 4 handoff check passed ([ADR-0008](0008-review-surface-and-jira-calls-run-in-the-host-agent-and-ci.md)).
- **Protect the Tester folder with CODEOWNERS only**: rejected. GitHub enforces it, but `verify` cannot see it, and the CI-off path would lose it.
- **Let the reviewer's verdict decide**: rejected. An invented ID would become an Escalation. The CLI refuses the whole input when a cited ID is not in the Contract Version or its Decisions (`gate/unknown-id`).
- **`verify` reads the base branch and the forge; the CLI decides from structured findings**: accepted.

## Consequences

- Agent-written records (Gate results, file lists, Escalation states) can only make `verify` fail, never pass a trusted rule. The Gate results show that an honest agent followed the protocol; they prove nothing against a dishonest one.
- The reviewer's quality is not checked by the CLI. An agent can submit empty findings. `verify` checks that the Gates ran, not what they concluded. The reviewer's skill is shown only by the manual check script (`docs/ba-test/kiem-tra-dev.md`).
- **With CI off, the merger runs `verify` by hand**, from a base worktree, and merges only on exit 0 ([`docs/setup/dev.md`](../setup/dev.md)). Without CI the merge is only as safe as the merger's habit.
- Hooks stay Tier 2. The Claude Code hook gives early feedback on edits of Tester tests; `verify` stays authoritative.
- The CLI still runs no git, no process and no network call. `verify` takes the changed-files list, the branch and the author as values.
- `verify` does not run the Tester tests. The CI template runs the repo's test command as a step, after `verify` has reported, because that command runs the pull request's own code.
- Continuum's own Gates cannot be removed by config: they are built into the CLI and the config schema is strict. Config can add Gates (`dev.planApproval`, `dev.extraChecks`) and a code pull request may only tighten them.
- **Known limits, accepted by the founder on 2026-12-01.** They are listed in [Known limits of the DEV Workflow](../formats.md#known-limits-of-the-dev-workflow).
  - The DEV skills and the reviewer prompt have no Eval.
  - Added Gates (`planApproval`, `extraChecks`) cannot be recorded by a CLI command yet, so `verify` reports `gate-missing` when either is on.
  - Deleting an Escalation file in the head hides it from `verify`, and a head symlink into the Tester folder is not seen by it.
  - A pull request that edits the CI workflow runs its edited copy; the `.github/**` ruleset advice applies.
