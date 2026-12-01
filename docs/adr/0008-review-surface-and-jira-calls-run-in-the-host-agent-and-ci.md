---
status: accepted
---

# Review Surface and Jira calls run in the Host Agent and in CI; the CLI renders, plans and checks captured responses

Builds on [ADR-0002](0002-repo-is-the-only-place-contract-content-is-edited.md), [ADR-0005](0005-cli-is-typescript-and-zod-shipped-as-one-binary.md) and [ADR-0007](0007-cli-never-runs-git-it-emits-a-publish-plan.md).

The `continuum` CLI makes no network call to Confluence or Jira. For each Review Surface action (publish a Contract Version page, restrict it, pull comments, detect direct edits) and each Jira mirror action (transition the story, mirror an Escalation or a Defect), the CLI emits a deterministic plan of abstract operations. The Workflow Skill carries it out through the person's own Atlassian MCP server (mcp-atlassian in V1), using the person's own token, and records the results back through the CLI. Checks that must not trust the agent, Sign-off above all, run on a response fetched by a party the BA's agent does not control: the CI handoff job with its own read-only token, or the DEV who merges by hand. The CLI parses that raw response and decides; it never fetches it.

We chose this because no option makes an in-host Sign-off check forgery-proof against a dishonest agent. What makes Sign-off unforgeable is who fetches the evidence: a fetch made with a token the BA's agent does not hold. It is also the only option that reuses the tool the founder already chose, and it keeps the CLI a pure function of repo files, as ADR-0005 and ADR-0007 require.

## Considered Options

- **A companion REST binary (`continuum-atlassian`)**: rejected. The agent still runs it, so it resists a dishonest agent no better. It is a second binary to build, sign and ship on four platforms, and it pulls auth, proxies, CA bundles and Data Center and Cloud differences into Continuum.
- **Relax the no-network rule for one module (`src/net/`)**: rejected. The agent controls the CLI's environment and config, so it could point the URL at a fake server. Token handling enters Continuum, and corporate proxy problems land on us.
- **The Host Agent calls through the user's MCP server, CI calls with `curl`, the CLI plans and checks**: accepted.

## Consequences

- CLI-03 is reworded: the CLI plans and checks every Confluence and Jira interaction; calls are made with the user's own token by the Host Agent's MCP server or by CI. There is no Continuum server.
- The lint boundary stays exactly as it is: no network and no process call anywhere in `src/`.
- The trusted check reads the Required Reviewers and the review config from the base branch (`ready --trusted-config`, read with `git show <base>:.continuum/config.yaml`), never from the pull request branch the agent wrote. A pull request that changes `requiredReviewers`, `tieBreaker` or `review` together with a Contract Version is refused (`ready/config-changed`).
- A repo Sign-off record never counts. Contract Ready computed in the BA's host is advisory; the Ready that merges is computed where the evidence was fetched independently. MCP output is never evidence, because mcp-atlassian drops the author's username.
- A Sign-off is a footer comment by the reviewer holding the exact Sign-off line for that version and hash. Native page approvals have no public API on Cloud and do not exist on Data Center, and labels carry no author.
- Without an MCP server the BA Workflow still works: comments are pasted (Phase 2 behaviour) and the Sign-off is confirmed by the DEV's fetch. MCP is a convenience, never required for correctness.
- Adapters stay wiring only: the abstract operation to MCP tool mapping lives in one skill reference file (`skills/continuum-ba/references/review-plans.md`).
- Data Center is the first edition. The edition is known in three places only: the evidence parser (`src/review/evidence/dc-rest.ts`), the CI fetch script, and the operation to tool table. Cloud follows behind the same seam.
- **Known limits, accepted by the founder on 2026-12-01.** They are listed in [Known limits of the Review Surface](../formats.md#known-limits-of-the-review-surface).
  - Nothing checks that the Confluence page body matches the Contract Version reviewers sign.
  - With CI off, Sign-off protection rests on the DEV fetching the evidence before merging.
  - A direct edit on the page makes earlier Sign-offs stale.
  - A downgrade of a Change to a Clarification confirmed on the Review Surface is deferred.
