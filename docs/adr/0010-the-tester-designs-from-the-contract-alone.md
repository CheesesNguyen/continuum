---
status: accepted
---

# The Tester designs from the Contract alone; blind design is asked by the skill and guarded in-host, Tester-owned files are protected by the PR author, and test results are Tester-reported

Builds on [ADR-0002](0002-repo-is-the-only-place-contract-content-is-edited.md), [ADR-0007](0007-cli-never-runs-git-it-emits-a-publish-plan.md) and [ADR-0009](0009-verify-trusts-only-the-base-branch-and-the-forge-the-cli-decides-gate-findings.md).

## Decision

The Tester's agent reads the Contract Version and its Decisions from `.continuum/` and never the source. The CLI checks the Test Spec only against the Contract and cannot prove what the agent read; the skill asks, and a Tier 2 read hook (Claude Code) refuses source reads by file tools.

Tester work lives on `tester/<feature>`; Tester-owned paths (Tester tests, Test Spec, TestRuns, Defects) change only in PRs authored by a trusted Tester. A failed case becomes a Defect routed by its classification; a requirement gap reuses the Escalation round trip. Per-case results are reported by the Tester's agent; the CLI parses no runner output.

## Consequences

- A gamed Test Spec or result can only come from the Tester's own account.
- With CI off, the merger runs `verify` and the Tester tests by hand ([`docs/setup/tester.md`](../setup/tester.md)).
- Shell reads of source are not caught in-host; the read hook covers only Claude Code's file tools (`Read`, `Grep`, `Glob`, `NotebookRead`) and fails open on bad input.
- A shared checkout with a DEV would also block the DEV's source reads, so the Tester works in their own clone.
- **Known limits, accepted by the founder on 2026-12-01.** They are listed in [Known limits of the Tester Workflow](../formats.md#known-limits-of-the-tester-workflow).
