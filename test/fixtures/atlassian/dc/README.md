# Data Center REST fixtures (invented)

Every value is invented. Hosts use `*.example.invalid`; users are `ba.person`, `reviewer.one`, `reviewer.two`
and `someone.else`. Nothing was recorded from a live system, so a gap between these shapes and a real
server is possible; the manual check script (P4-19) is where that is closed.

Page `700100` is "Checkout contract v3", at page version 7 (saved 2026-03-10T09:00Z by `ba.person`). The
Sign-off line is `continuum sign-off checkout v3 sha256:0123456789abcdef`.

| File                                    | Shape                                                                                                      | Source of the shape                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `page-version.json`                     | `GET /rest/api/content/{id}?expand=version,history,space`                                                  | [Confluence DC REST, content](https://docs.atlassian.com/ConfluenceServer/rest/8.9.3/#api/content-getContentById)                 |
| `comments-*.json`                       | `GET /rest/api/content/{id}/child/comment?expand=body.storage,version,history,extensions.inlineProperties,extensions.resolution` | [DC child content](https://developer.atlassian.com/server/confluence/rest/v1000/api-group-child-content/); `extensions.inlineProperties` and `extensions.resolution` as read by mcp-atlassian v0.24.8 (`models/confluence/comment.py`) |
| `page-restriction-by-operation.json`    | `GET /rest/api/content/{id}/restriction/byOperation`                                                       | [DC REST, content restrictions](https://docs.atlassian.com/ConfluenceServer/rest/8.9.3/#api/content/{id}/restriction)             |
| `jira-transitions.json`                 | `GET /rest/api/2/issue/{key}/transitions`                                                                  | [Jira DC issues](https://developer.atlassian.com/server/jira/platform/rest/v11003/api-group-issue/)                               |

## Sign-off cases (`comments-signoff-*.json`, one comment each, except `comments-signed-off.json`)

Required Reviewers: `reviewer.one`, `reviewer.two`. Publisher: `ba.person`.

| File                              | What it is                                                              | Expected rule code (P4-07)       |
| --------------------------------- | ----------------------------------------------------------------------- | -------------------------------- |
| `comments-signed-off.json`        | Both reviewers post the exact line (one wrapped in `<strong>`)          | passes for both                  |
| `comments-mixed.json`             | Footer, reply, open and resolved inline comments, and one Sign-off line | passes for `reviewer.one` only   |
| `comments-signoff-wrong-author`   | Right line by `someone.else`                                            | `ready/evidence-wrong-author`    |
| `comments-signoff-by-publisher`   | Right line by `ba.person`                                               | `ready/evidence-publisher`       |
| `comments-signoff-wrong-version`  | Line for `v2`                                                           | `ready/evidence-no-line`         |
| `comments-signoff-wrong-hash`     | Line with another hash prefix                                           | `ready/evidence-no-line`         |
| `comments-signoff-stale`          | Right line, created before page version 7                               | `ready/evidence-stale`           |
| `comments-signoff-deleted`        | Right line, `status: trashed`                                           | `ready/evidence-deleted`         |
| `comments-signoff-edited-away`    | Version 2 of the comment no longer holds the line                       | `ready/evidence-no-line`         |

The rule codes are the plan's proposal; P4-07 may rename them.
