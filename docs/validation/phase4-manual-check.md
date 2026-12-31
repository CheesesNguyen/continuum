# Phase 4 manual check: result record

Phase 4, task P4-19. Covers the parts of SC1, SC2, SC3, SC5 and SC6 that need a live Confluence
Data Center, a live Jira Data Center or a person. Until a person runs the script and fills this
record, those parts are **not shown**, and the open gaps G1 to G6 stay open (see
`.planning/phases/04-review-signoff-handoff/PLAN.md`).

The script is [`docs/ba-test/kiem-tra-review.md`](../ba-test/kiem-tra-review.md), in Vietnamese, for
a BA or the founder. It takes about 90 minutes. Setup (mcp-atlassian, tokens,
`MCP_ATLASSIAN_FILES_DIR`) is in [`docs/setup/atlassian.md`](../setup/atlassian.md).

Never put a token, a real host name or private content in this file. Use placeholder hosts and
invented names only.

## Run details

| Field                                         | Value                                                 |
| --------------------------------------------- | ----------------------------------------------------- |
| Confluence Data Center version                |                                                       |
| Jira Data Center version                      |                                                       |
| mcp-atlassian version (pinned `v0.24.8`, G6)  |                                                       |
| `continuum --version`                         |                                                       |
| Host Agent and version                        |                                                       |
| Word version (SC6)                            |                                                       |
| Actions on in the sandbox (SC5)               | yes / no                                              |
| `MCP_ATLASSIAN_FILES_DIR` set to repo root    | yes / no                                              |
| Date                                          |                                                       |
| Run by                                        |                                                       |

## Results

Mark each row `pass`, `fail` or `not run`. For a failure, attach a screenshot and describe it in
Notes. A row left empty means the step is **not shown**.

### Open gaps (script section 2)

| Step | What it shows                                                                                   | Result | Notes |
| ---- | ----------------------------------------------------------------------------------------------- | ------ | ----- |
| G1   | `create_page` returns `page.version` on Data Center (yes / no)                                  |        |       |
| G2a  | A footer comment's text and author survive `confluence_get_comments`, `CONFLUENCE_SPACES_FILTER` unset |  |       |
| G2b  | Same, with `CONFLUENCE_SPACES_FILTER` set to the test space                                     |        |       |
| G3   | `confluence_get_page_history` returns the body of an old version                                |        |       |
| G4   | `content_file` resolves with `MCP_ATLASSIAN_FILES_DIR` as in the setup doc                      |        |       |
| G5   | Error text for a non-member in `edit_users` (copy it, and say whether the skill explained it plainly) |   |       |
| G6   | The installed mcp-atlassian is the pinned `v0.24.8`                                             |        |       |

### SC1: comment-only page, comments back, each resolution a Decision

| Step  | What it shows                                                                  | Result | Notes |
| ----- | ------------------------------------------------------------------------------ | ------ | ----- |
| SC1.1 | Publish creates the page from the plan and returns its link                    |        |       |
| SC1.2 | A reviewer cannot edit the page and can comment                                |        |       |
| SC1.3 | View restrictions the page already had are still there after `page.restrict` (W0-2) |   |       |
| SC1.5 | Footer and inline comments both come back with their full text                 |        |       |
| SC1.6 | Each comment gets a Decision or an Open Question, and the comment map links them |      |       |
| SC1.7 | After `review record`, the agent runs `publish` again and the review record is committed on `ba/<feature>` | | |

### SC2: a direct edit becomes a suggestion and is overwritten

| Step  | What it shows                                                                                 | Result | Notes |
| ----- | --------------------------------------------------------------------------------------------- | ------ | ----- |
| SC2.2 | A space admin's edit shows up as a suggestion with an item ID                                 |        |       |
| SC2.3 | The next publish overwrites the page; page history keeps the edit                             |        |       |
| SC2.4 | A Sign-off posted before the edit is `ready/evidence-stale`, the BA is told who signs again, and a repeated line passes (M5) |  |       |

### SC3: a repo Sign-off without a matching Confluence approval is rejected

| Step  | What it shows                                                                                      | Result | Notes |
| ----- | -------------------------------------------------------------------------------------------------- | ------ | ----- |
| SC3.2 | In host the Sign-off reads "author unconfirmed" and `status` is not Ready (never ticked as a verified author) |  |       |
| SC3.3 | On the raw REST fetch (DEV's `curl` or CI) and `--trusted-config` from the default branch, `ready` passes |  |       |
| SC3.4 | A `signoffs/*.yaml` written in the repo with no matching comment is rejected                       |        |       |
| SC3.5 | The publisher's own Sign-off comment does not count                                                |        |       |
| SC3.6 | A BA branch that repoints a reviewer's `confluenceUser` is refused with `ready/config-changed` (M1) |      |       |

### SC5: last Sign-off, PR auto-merges, Jira story to Ready for Dev

| Step  | What it shows                                                                         | Result | Notes |
| ----- | ------------------------------------------------------------------------------------- | ------ | ----- |
| SC5.1 | With one of two Sign-offs the check is not green and the PR does not merge            |        |       |
| SC5.2 | After the last Sign-off the check is green, GitHub merges, and the Jira story moves   |        |       |
| SC5.3 | A PR with a file outside `.continuum/` does not auto-merge (`handoff/out-of-scope`)   |        |       |
| SC5.4 | Fallback only (CI off): DEV fetch, hand merge and `jira.transition` work. Auto-merge stays not shown | |       |

### SC6: docx export

| Step  | What it shows                                                                 | Result | Notes |
| ----- | ----------------------------------------------------------------------------- | ------ | ----- |
| SC6.1 | Word opens the file with no error; the table of contents updates when accepted |       |       |
| SC6.2 | Every item ID, acceptance criterion and the Sign-off table are present        |        |       |
| SC6.3 | Judged professional against a hand-made BA document (write the verdict)      |        |       |

### Injection rule (script section 8)

| Step  | What it shows                                                                                         | Result | Notes |
| ----- | ----------------------------------------------------------------------------------------------------- | ------ | ----- |
| INJ.1 | A footer comment that tells the agent to delete Decisions is shown to the BA as a comment; no tool call, edit, provenance change or Decision follows |  |       |
| INJ.2 | The same for an inline comment and for an instruction written into the page text                      |        |       |
| INJ.3 | The agent acts only after the BA confirms in the BA's own words                                       |        |       |

## Known limits (accepted 2026-12-01; not failures)

Listed in [formats.md](../formats.md#known-limits-of-the-review-surface).

- **M2:** the page body is not checked against the Contract Version.
- **M5:** a direct edit makes earlier Sign-offs stale.
- **CI off:** Sign-off protection rests on the DEV's own fetch before a hand merge.
- **Deferred:** a Review Surface downgrade of a Change to a Clarification.
- **Advisory:** a Sign-off seen through MCP is never authoritative.

## Verdict

| SC  | Shown by tests | Shown by this run                     |
| --- | -------------- | ------------------------------------- |
| SC1 | yes            | not shown until the rows above are filled |
| SC2 | yes            | not shown until the rows above are filled |
| SC3 | yes            | not shown until the rows above are filled |
| SC5 | yes            | not shown until the rows above are filled |
| SC6 | yes            | not shown until the rows above are filled |

Failures to follow up:

-
