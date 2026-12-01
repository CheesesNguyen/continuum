# Setting up Confluence and Jira (Data Center)

**For:** the person who installs Continuum for a team (a DEV or an administrator), and BAs and reviewers who need to know what to expect.
**Decision behind it:** [ADR-0008](../adr/0008-review-surface-and-jira-calls-run-in-the-host-agent-and-ci.md). **Formats and rule codes:** [formats.md](../formats.md).

Continuum makes no Confluence or Jira call itself. The BA's Host Agent makes them through the **mcp-atlassian** MCP server, with the BA's own token. CI makes the checks that must not trust an agent with `curl` and its own service token. This page sets up both. Phase 4 supports **Confluence and Jira Data Center** only; Cloud comes after the pilot.

All hosts, URLs and names below are placeholders. Replace `confluence.example.invalid` and `jira.example.invalid` with your own.

## 1. Install mcp-atlassian

Use [mcp-atlassian](https://github.com/sooperset/mcp-atlassian) (MIT), pinned to **`v0.24.8`**. Continuum's tool names and arguments were read from that release. A different version may rename a tool; check [the contract notes](../../.planning/phases/04-review-signoff-handoff/SPIKES.md) before you move the pin.

Add it to the project's MCP config (for Claude Code, a project-scoped `.mcp.json`; the other hosts have their own file), **started from the repo root**:

```json
{
  "mcpServers": {
    "atlassian": {
      "command": "uvx",
      "args": ["mcp-atlassian==0.24.8"],
      "env": {
        "CONFLUENCE_URL": "https://confluence.example.invalid",
        "CONFLUENCE_PERSONAL_TOKEN": "${CONFLUENCE_PERSONAL_TOKEN}",
        "JIRA_URL": "https://jira.example.invalid",
        "JIRA_PERSONAL_TOKEN": "${JIRA_PERSONAL_TOKEN}",
        "CONFLUENCE_SPACES_FILTER": "CONT",
        "MCP_ATLASSIAN_FILES_DIR": "/absolute/path/to/your/repo",
        "ENABLED_TOOLS": "confluence_create_page,confluence_update_page,confluence_get_page,confluence_get_page_history,confluence_get_page_restrictions,confluence_set_page_restrictions,confluence_add_label,confluence_get_comments,confluence_get_inline_comments,jira_get_transitions,jira_transition_issue,jira_create_issue,jira_update_issue"
      }
    }
  }
}
```

- **Tokens.** Each person creates their own Personal Access Token (Confluence 7.9 or later, Jira 8.14 or later) in their own profile. Put it in an environment variable, never in the repo, in a chat or in a skill. Continuum never reads or stores a token, and the BA is never asked to paste one.
- **`MCP_ATLASSIAN_FILES_DIR` must be the repo root.** `review publish` writes the page body to `.continuum/.work/review/page-body.xhtml` and the server reads it with `content_file`. The server refuses any path outside this folder (or outside its working directory when the variable is unset), and refuses symlinks. A project-scoped server started from the repo root also works. If the server still refuses the path, the skill passes the file's text as `content` instead.
- **`ENABLED_TOOLS`** takes bare tool names, without the `mcp__…__` prefix. Limit it to the tools above. `confluence_get_page_restrictions` must be in the list: `page.restrict` reads the current restrictions before it writes them, because `confluence_set_page_restrictions` replaces every list it is not given.
- **`CONFLUENCE_SPACES_FILTER`** limits the server to the review space (`review.spaceKey` in `config.yaml`).

## 2. Configure the repo

In `.continuum/config.yaml` (see [Config](../formats.md#config)):

```yaml
schemaVersion: 1
language: vi
review: { edition: dc, spaceKey: CONT, parentPageId: "12345" }
requiredReviewers:
  - { id: business-owner, name: Lan Tran, confluenceUser: lan.tran }
  - { id: qa-lead, name: Minh Le, role: Tester, confluenceUser: minh.le }
tieBreaker: business-owner
jira: { readyTransition: Ready for Dev }
```

`confluenceUser` is the reviewer's Confluence **username**, not the display name. The Tester is mandatory (`config/tester-reviewer-missing`).

**Change the reviewer list in its own pull request**, merged by a DEV first. The trusted check reads `requiredReviewers`, `tieBreaker` and `review` from the default branch, and refuses a pull request that changes them (`ready/config-changed`).

## 3. What reviewers do

- **Comment, never edit.** The page is restricted so that only the publisher can edit; everyone who can view can comment. A space administrator can still edit; a direct edit is turned into a suggestion for the BA and then overwritten.
- **Sign off with one footer comment.** The page shows a line of the form `continuum sign-off <feature> v<N> sha256:<16 hex>`. A reviewer who accepts the version posts exactly that line as a **footer comment from their own account**. Plain text only: styling or a Confluence macro around the line makes it not count. A reviewer withdraws by deleting the comment.
- **A new version needs new Sign-off.** The line holds the version and hash, so an earlier Sign-off never matches a later version.
- **A direct edit makes earlier Sign-offs stale.** When someone edits the page directly, the BA's re-publish creates a new page version. Every Sign-off posted before it fails with `ready/evidence-stale`, and each Required Reviewer posts the line again. This is deliberate: a reviewer must have seen the page as it now stands. The BA is told that every Required Reviewer must post the line again.
- **The BA cannot sign off their own version.** The publisher's comment never counts. If the BA is also a Required Reviewer, they sign from a second, personal account, or another reviewer takes the role.

## 4. The trusted check: who fetches the evidence

A Sign-off seen through MCP is **never authoritative.** mcp-atlassian drops the author's username and the comment's page version, and rewrites times into local time, so the BA's host can show "Sign-off seen, author unconfirmed" and nothing more. `status` never shows Ready on that basis.

The Ready that counts is computed on raw Data Center REST responses fetched by someone the BA's agent does not control.

**With CI (target).** Copy `templates/ci/github/continuum-handoff.yml` to `.github/workflows/` and `templates/ci/github/fetch-comments.sh` to `.github/continuum/fetch-comments.sh`. Add two repository secrets: `CONFLUENCE_TOKEN` (read-only) and `JIRA_TOKEN` (allowed to transition the stories). No agent holds them. Require the status check `continuum/contract-ready` in branch protection. The pull request job then verifies Sign-off and `gh pr merge --auto --merge` merges when the check passes. A push to the default branch moves the Jira story by transition name.

**Without CI (fallback).** The DEV fetches the evidence with their own token before merging by hand, with the same script the template uses, and reads the config from the **default branch**, not from the BA's branch:

```sh
CONFLUENCE_TOKEN=… .github/continuum/fetch-comments.sh https://confluence.example.invalid <pageId> evidence/
git show origin/main:.continuum/config.yaml > /tmp/trusted-config.yaml
continuum ready <feature> --evidence evidence/ --trusted-config /tmp/trusted-config.yaml
```

Merge only on exit 0 with "Ready". **With CI off, Sign-off protection rests on the DEV doing this fetch before merging.** Nothing else stops a BA's agent from merging a version that has no real Sign-off.

## 5. Known limits

These are accepted for the first release and listed in [formats.md](../formats.md#known-limits-of-the-review-surface):

- **The page body is not checked against the Contract Version.** Nothing verifies that what reviewers read on Confluence is what the repo holds. The BA's agent holds the BA's token and could save different page content, and reviewers would still be signing the version named in the Sign-off line. Reviewers who need certainty compare the page with the docx export (`continuum export docx`), or the DEV does so at merge.
- **Without CI, protection rests on the DEV** fetching the evidence (section 4).
- **A direct edit makes earlier Sign-offs stale** (section 3).
- **A downgrade of a Change to a Clarification confirmed on the Review Surface is deferred.** The trusted `ready` uses the default classification table only, so a Change always needs fresh Sign-off.
- **Live behaviour is not proven.** Publishing, restricting, comment capture, auto-merge and the Jira transition have not been run against a live system; they are in [the manual check script](../validation/phase4-manual-check.md).
