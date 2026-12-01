# Phase 4 Plan: Review, Sign-off and Handoff

**Status:** Draft for GATE 1. Nothing here is approved yet.
**Revised 2026-12-01 after W0 (P4-01..P4-03, `SPIKES.md`).** Five findings were applied to the Sign-off section and to W1–W4: no username through MCP (W0-1), restrictions are replaced (W0-2), `content_file` confinement (W0-3), no `version_comment` on create (W0-4), and the docx clock (W0-5). **No finding needs a new founder decision**, and decisions 1–8 are unchanged. W0-1 confirms what decision 3 already assumed: author matching uses only the trusted REST fetch.
**Created:** 2026-12-01 by an Opus member, on branch `CheesesNguyen/phase4`, in parallel with Phase 3 planning on `master`
**Phase goal:** "Required Reviewers review and sign off on Confluence without git, and a Contract Ready version hands off to DEV and Tester automatically"
**Mode:** mvp · **Depends on:** Phase 2 (BA Workflow). It does not depend on Phase 3; see "Merging with Phase 3".
**Requirements:** REV-01..REV-07, CLI-03, HND-01, HND-02
**Success criteria:** ROADMAP Phase 4, SC1–SC6
**Read with:** GLOSSARY.md, ADR-0002, ADR-0005, ADR-0007, `docs/formats.md`, Phase 2 PLAN (format and git plans)

## Founder inputs that bind this plan

- **2026-12-01, the BA skills are accepted as they are.** No skill Eval, simulated-BA run or scorer work. Skill text still changes where Phase 4 needs a new Step action (P4-17), with the usual `test/skills/` checks only.
- **2026-12-01, anything that needs a live Confluence, Jira or person** goes into one manual check script (P4-19) that the founder or a BA runs later. Until it is run, that part of a criterion is marked **not shown**.
- **2026-12-01, Phase 3 runs in parallel.** Phase 4 keeps its edits to shared files small (see "Merging with Phase 3").
- **2026-12-01, Confluence and Jira calls go through mcp-atlassian ([sooperset/mcp-atlassian](https://github.com/sooperset/mcp-atlassian), MIT), on Data Center.** The founder will use it; it is not installed yet. Continuum does not build its own Confluence or Jira client: every live call in the Host Agent goes through that MCP server. This settles the edition question (Data Center first) and drives the answer to the network question below.

## The hard question: where the Confluence and Jira calls live

ADR-0005 and ADR-0007 keep the CLI free of network and process calls, and `test/lint/boundaries.test.ts` enforces it. CLI-03 as written ("CLI talks to Confluence and Jira over REST with the user's own token") contradicts that.

### Options

| # | Option | For | Against |
| --- | --- | --- | --- |
| A | **The Host Agent makes every call through the user's MCP server (mcp-atlassian), driven by a deterministic plan the CLI emits; CI makes its own calls with `curl` for the checks that must not trust the agent.** The CLI renders, plans and checks captured responses only. | Same pattern as git (ADR-0007). CLI stays pure and fully testable on fixtures. No token ever reaches Continuum code. mcp-atlassian already supports DC with a PAT, Cloud with an API token, proxies, custom CAs and mTLS: the enterprise network problems are its problem, not ours. It is the founder's chosen tool. Works on all four hosts (all have stdio MCP, ADR-0001). | MCP responses pass through the model, so in-host captures are only as honest as the agent. The trust anchor for Sign-off must be a fetch the agent does not control (CI or the DEV who merges). The plan names MCP tools, so a tool rename in mcp-atlassian breaks wiring (mitigated by abstract ops plus one mapping table). |
| B | A separate small companion binary (`continuum-atlassian`) that does REST with the user's token. | Captures are not transcribed by a model. | A second binary to build, sign and ship on four platforms; we re-implement auth, proxies, CA bundles and DC/Cloud differences that mcp-atlassian already handles; the agent still runs it, so it is no more trustworthy than A for forgery. |
| C | Relax the rule for one module (`src/net/`) that calls `fetch`. | One binary; direct captures. | Breaks the boundary that makes the CLI a pure function of repo files; token handling enters Continuum; the agent controls the CLI's env and config (it can point the URL at a fake server), so it buys no forgery resistance in-host either; corporate proxy and CA issues land on us. |

### Recommendation: Option A

No option makes an in-host Sign-off check forgery-proof against a dishonest agent: in B and C the agent also runs the binary and controls its config. What makes Sign-off unforgeable is **who fetches the evidence**: a fetch made with a token the BA's agent does not hold. Option A puts that fetch in CI (target) or in the DEV's own merge (fallback), and keeps the CLI a pure checker of what was fetched. It is also the only option that reuses the tool the founder already chose.

### Draft ADR-0008 (for approval; the file is written only after GATE 1, in P4-18)

> **Title:** Review Surface and Jira calls run in the Host Agent and in CI; the CLI renders, plans and checks captured responses
>
> Builds on ADR-0002, ADR-0005 and ADR-0007.
>
> **Decision.** The `continuum` CLI makes no network call to Confluence or Jira. For each Review Surface action (publish a Contract Version page, restrict it, pull comments, detect direct edits) and each Jira mirror action (transition the story, mirror an Escalation or a Defect), the CLI emits a deterministic plan of abstract operations. The Workflow Skill carries it out through the person's own Atlassian MCP server (mcp-atlassian in V1), using the person's own token, and records the results back through the CLI. Checks that must not trust the agent, Sign-off above all, run on a response fetched by a party the BA's agent does not control: the CI handoff job with its own read-only token, or the DEV who merges by hand. The CLI parses that raw response and decides; it never fetches it.
>
> **Considered options.** A companion REST binary; relaxing the no-network rule for one module (both rejected: neither resists a dishonest agent better, and both pull token, proxy and edition handling into Continuum).
>
> **Consequences.**
> - CLI-03 is reworded: "The CLI plans and checks every Confluence and Jira interaction; calls are made with the user's own token by the Host Agent's MCP server or by CI. No Continuum server."
> - The lint boundary stays exactly as it is.
> - The trusted check reads the Required Reviewers and the review config from the base branch, never from the PR branch the agent wrote; a PR that changes them together with a Contract Version is refused.
> - A repo Sign-off record never counts. Contract Ready computed in the BA's host is advisory; the Ready that merges is computed where the evidence was fetched independently.
> - Without an MCP server the BA Workflow still works: comments are pasted (Phase 2 behaviour) and the Sign-off is confirmed by the DEV's fetch. MCP is a convenience, never required for correctness.
> - Adapters stay wiring only: the abstract operation → MCP tool mapping lives in one skill reference file.

## Settled or recommended for each open point

### Confluence and Jira: Cloud or Data Center

**Settled by the founder: Data Center first.** Cloud comes later behind the same seam. Relevant facts:

- Auth: DC uses a Personal Access Token as `Authorization: Bearer` (Confluence ≥ 7.9, Jira ≥ 8.14, [PAT docs](https://confluence.atlassian.com/enterprise/using-personal-access-tokens-1026032365.html)). Cloud uses Basic with email and API token ([Cloud basic auth](https://developer.atlassian.com/cloud/confluence/basic-auth-for-rest-apis/)). mcp-atlassian handles both (`CONFLUENCE_PERSONAL_TOKEN`, `JIRA_PERSONAL_TOKEN` on DC). The CLI never sees either.
- Atlassian ends Confluence and Jira Data Center on 2029-03-28, and stopped selling new DC subscriptions to new customers on 2026-03-30 ([DC end of life](https://www.atlassian.com/licensing/data-center-end-of-life)). Banks already on DC keep it until then, so DC first is right for the pilot, and Cloud must follow within V1's life.
- **The seam.** Three places know the edition, and nothing else does:
  1. the evidence parser (`src/review/evidence/dc-rest.ts`; a `cloud-v2.ts` later), which reads raw REST JSON;
  2. the CI fetch script template (one `curl` line per edition);
  3. the op → tool mapping table in the skill reference (mcp-atlassian already hides the edition for in-host calls).
- Config carries `review.edition: dc` (only `dc` accepted in Phase 4; `cloud` is a schema error until it is built).

### How Sign-off is verified (REV-05, SC3)

**The signal: a footer comment by the reviewer, on the feature's page, holding the exact Sign-off line for that version.** The page itself shows the line to copy:

```text
continuum sign-off <feature> v<N> sha256:<first 16 hex of contentHash>
```

Why this signal:

| Candidate | Cloud | DC | Verdict |
| --- | --- | --- | --- |
| Native page approvals | Premium/Enterprise, beta; **no public REST API** for approval data ([approvals](https://support.atlassian.com/confluence-cloud/docs/request-and-manage-approvals-in-confluence/), [CONFCLOUD-85194](https://jira.atlassian.com/browse/CONFCLOUD-85194)) | **Does not exist** natively | Not usable on either |
| Label (e.g. `signed-off-business-owner`) | Label objects carry no author ([labels API](https://developer.atlassian.com/cloud/confluence/rest/v1/api-group-content-labels/)); anyone with edit rights can add one | Same | Rejected: not attributable, so forgeable |
| Marketplace approval app (e.g. [AppFox Approvals DC](https://docs.appfox.io/confluence-approvals/page-approval), Comala) | App-specific | App-specific REST | Optional later evidence source if an org already has one (decision 3) |
| **Footer comment with the exact line** | Comment author is recorded by the server ([v2 comments](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-comment/)) | Same, `history.createdBy` on `GET /rest/api/content/{pageId}/child/comment` ([DC child content](https://developer.atlassian.com/server/confluence/rest/v1000/api-group-child-content/)) | **Recommended:** exists on both editions, attributable to the reviewer's own account, needs no app |

**What the CLI checks, deterministically, on the raw DC REST response** (`continuum ready <feature> --evidence <file>`), per Required Reviewer:

1. The response is for the page bound to the feature (`state/review.yaml` `pageId`); the parser rejects any other page ID.
2. A non-deleted footer comment whose current body text, with markup removed and whitespace collapsed, equals the Sign-off line for that exact version and hash.
3. Its author's username (DC `username`; Cloud `accountId` later) equals the reviewer's configured `confluenceUser`.
4. Its author is not the account that published the Contract Version page (the `publishedBy` recorded in `state/review.yaml`). The BA's agent runs on the BA's token, so it can only post comments as the BA; this rule makes such a comment worthless, even if the BA is also a Required Reviewer. Decision 4 covers that case.
5. The comment was created after the page version that carries the Contract Version (the page version recorded for `v<N>`).

A comment that passes all five becomes a `VerifiedSignoff` through the one factory `src/review/signoff-verify.ts`. The existing guard test (`test/ready/verified-signoff-guard.test.ts`) changes its allowlist from one file to two, and still fails on any cast. A new version changes the line, so earlier Sign-offs stop matching (REV-05). A reviewer withdraws by deleting the comment.

**A direct edit makes earlier Sign-offs stale, and the reviewers sign again (decided 2026-12-01, review M5).** Check 5 measures a comment against the **latest** recorded page version of that Contract Version. A direct edit makes the plan re-publish the page, which creates a new page version, even though the Contract Version and its hash do not change. So every Sign-off posted before the re-publish fails with `ready/evidence-stale`, and each Required Reviewer posts the line again.

This is deliberate. A reviewer must have seen the page as it now stands, not a version someone else edited in between. Measuring against the first publication of the version was rejected.

Two documents carry the rule: the `docs/formats.md` Sign-off section, and the reviewer note in the setup doc (P4-18). The re-publish tells the BA which reviewers must sign again.

**Where the evidence comes from decides whether the result is trusted:**

- **CI handoff job (target):** fetches with a read-only service token stored as a CI secret that no agent holds, then runs `continuum ready --evidence`. This result gates the merge.
- **DEV merge (fallback while CI is off, Pitfall 9):** the DEV fetches with their own token (the `curl` line from the manual script, or their own MCP) and runs `continuum ready --evidence` before merging by hand.
- **BA's host:** `status` shows "Sign-off seen on Confluence (to be confirmed at merge)" from comments pulled through MCP. It never shows Contract Ready on that basis.

**What the MCP path can and cannot give (W0-1, SPIKES (a), answers 1–2 and F5).** mcp-atlassian v0.24.8 emits a comment's author as a **display name only**. It drops the DC `username` (and `userKey`) and the comment's `version.number`, and it rewrites `createdAt` into the local time of the machine running the server. A display name is not a `confluenceUser` and need not be unique.

So the in-host path cannot run checks 3 and 5. It stays **advisory** in every case:
- `review pull` records such a Sign-off comment as "seen, author unconfirmed";
- `ReviewCommentsInput` does not require `username` or `version`.

The trusted fetch (raw REST through `curl` in CI, or the DEV's `curl`) is **the only source for author matching**. It is also the only source for the page-version timing check. The `ready --evidence` parser accepts only raw DC REST JSON (`history.createdBy.username`, `version`, `history.createdDate`), never MCP output.

**What SC3 means here, stated plainly:** a Sign-off record written into the repo by an agent, with no matching Confluence comment in the fetched evidence, is rejected by the CLI. This is shown fully by deterministic tests. An agent that fabricates the evidence file itself is caught only because the trusted fetch is not the agent's. That part needs CI or a DEV run, so it is in the manual script.

### Comment-only page and direct edits (REV-01, REV-03, SC2)

- **Comment-only.** After publishing, the plan's `page.restrict` op sets the page's **edit** restriction to the publishing account only, and keeps the view restrictions the page already has. mcp-atlassian's `confluence_set_page_restrictions` **replaces all restrictions**, and an omitted list becomes empty (W0-2, SPIKES F1), so the op has two parts:
  1. read the current restrictions with `confluence_get_page_restrictions`;
  2. call `confluence_set_page_restrictions` with `edit_users: [<publisher>]`, `edit_groups: []`, and the `read_users` and `read_groups` just read, passed back unchanged.

  On a new page both read lists are empty, so the page inherits the space's view permission. On DC the tool takes usernames. Anyone who can view can still comment. DC REST: `PUT /rest/api/content/{id}/restriction`, operations `read` and `update` ([DC REST 8.9 docs](https://docs.atlassian.com/ConfluenceServer/rest/8.9.3/)). "Where permissions allow" (REV-01): if the BA may not set restrictions, the op fails, the plan continues, and `status` shows `page: not restricted`.
- **Space admins can still edit.** So direct edits are detected whatever the restriction:
  1. After each publish, the result of `page.upsert` (the new page version number) is recorded through `continuum review record`.
  2. On each pull, the agent reads the page's current version. If it is higher than the recorded one, someone else edited it. The agent fetches both versions as text through the same converter (`confluence_get_page_history`, `convert_to_markdown: true`), so both texts share the converter's normalisation, and saves them.
  3. `continuum review edits <feature> --base <file> --edited <file>` makes a line diff and turns each hunk into a **suggested change**. Each one has the editor, the page version, the removed and added text, and the nearest item ID. The page renders every item ID, so the nearest ID above the hunk is found deterministically.
  4. Suggestions enter the comment ledger as comments of kind `direct-edit`. They go to the Resolve Review Slot like any comment, so the BA decides each one by a Decision.
  5. The plan then re-publishes the rendered page for the current Contract Version, which overwrites the edit. **Nothing is lost:** the edited text is in the ledger and in Confluence page history.

### Auto-merge and the Jira transition (HND-01, HND-02, SC5)

- **Handoff** is the merge of a Contract Ready version into the default branch (HND-01).
- **Target: CI.** Continuum ships a GitHub Actions template, `templates/ci/github/continuum-handoff.yml`. Installing it into a user repo is a manual step in Phase 4 and an install command in Phase 5. It is not this repo's CI. It has two jobs:
  1. **On a pull request touching only `.continuum/`:** fetch the comments with the service token, run `continuum ready <feature> --evidence`, and report a required status check `continuum/contract-ready`. With branch protection requiring that check, `gh pr merge --auto --merge` (run once by the BA's publish plan) makes GitHub merge as soon as the check passes ([GitHub auto-merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/automatically-merging-a-pull-request)). A PR that touches anything outside `.continuum/` never gets the check from this job.
  2. **On a push to the default branch:** run `continuum handoff plan --json` for the features that became Contract Ready, and carry out its Jira ops with `curl` and a Jira service token: `POST /rest/api/2/issue/{key}/transitions` on DC ([Jira DC issues](https://developer.atlassian.com/server/jira/platform/rest/v11003/api-group-issue/)). The transition is chosen by name from `GET …/transitions`, never by a hard-coded ID.
- **Fallback while CI is off** (this repo, the sandbox today, and orgs without CI): the DEV runs the trusted `ready` check and merges by hand, as in Phase 2. The BA's agent then runs `continuum handoff plan` and carries out the Jira op through mcp-atlassian (`jira_get_transitions`, then `jira_transition_issue`). Jira is a notification mirror (ADR-0002), so a host-run transition is acceptable. It is never authoritative.
- **How this is shown with CI off:** the CLI decision (`ready`, `handoff plan`) is shown by deterministic tests. The template is shown by a static test (it parses, it never prints a secret, the `continuum` and `curl` lines match the documented ones). Auto-merge and the transition on a live system are in the manual script, and need decision 5 (Actions on the sandbox).

### docx export (REV-07, SC6)

`continuum export docx <feature> [v<N>]` writes `.continuum/.work/export/<feature>-v<N>.docx`. The document has:

- a cover with the feature, version, content hash and `publishedAt`;
- a table of contents;
- the Requirements with their acceptance criteria rendered in the configured language, their Fields as tables, the Messages, the Open Questions and the Decisions;
- a Sign-off table with one row per Required Reviewer: name, role, signature and date, left blank for paper.

A runtime dependency needs founder approval (decision 6). The recommended library is **`docx`** ([docx.js.org](https://docx.js.org/), [npm](https://www.npmjs.com/package/docx), [source](https://github.com/dolanmiu/docx)):

- v9.16.2, MIT, pure JS, so it compiles under `bun build --compile`;
- runtime deps `fflate` and `nanoid`;
- it also lists `@types/node` as a runtime dependency, which is harmless at run time but noted;
- it supports headings, TOC fields, tables, styles and numbering.

## Goal and success criteria

| SC | Shown deterministically (fixtures, no network) | Manual check script (not shown until run) |
| --- | --- | --- |
| SC1 Publish makes a comment-only page; comments come back; each resolution is a Decision | Page render goldens (vi, en); review plan goldens (create, update, restrict, label); `review record`; `review pull` on recorded comment fixtures → ledger and Slot Brief comment list; `review map` links each comment to a Decision or Open Question; carry-forward of unresolved comments with origin version (REV-02) | Publish to a DC test space through mcp-atlassian; a non-editor cannot edit and can comment; footer and inline comments come back and the Resolve Review Slot turns them into Decisions |
| SC2 A direct edit becomes a suggestion and is overwritten | `review edits` on recorded page-text pairs → suggestions with item IDs; the plan re-publishes; the ledger keeps the edited text | A space admin edits the page; the next pull shows the suggestion; the page is overwritten; page history keeps the edit |
| SC3 A repo Sign-off without a matching Confluence approval is rejected | Repo `signoffs/*.yaml` never counts; evidence fixtures: right line by the right reviewer passes; wrong author, publisher's own comment, wrong version, wrong hash, other page, deleted comment, comment older than the page version, edited-away line each fail with their own rule code | A reviewer signs off on DC; the DEV's `curl` fetch plus `ready` passes; the same check on a BA-written repo record or on a comment posted by the BA fails |
| SC4 Conflicting comments keep the Contract not-Ready until a Decision names the decider | Existing `gate/open-questions` rule for `reviewer-conflict` (already needs `decidedBy`); new `gate/tie-breaker` when a tie-breaker is configured; `ready` and `status` stay not-Ready on fixtures | Not needed: fully deterministic |
| SC5 Last Sign-off → `.continuum/` PR auto-merges, Jira story → Ready for Dev | `ready` decision; `handoff plan` goldens (merge op, Jira transition op by name, Escalation and Defect mirror ops); template static test; PR-scope check (only `.continuum/` paths) | Sandbox with Actions on (decision 5): the last Sign-off makes the check green, GitHub merges, the push job moves a DC Jira test story to Ready for Dev |
| SC6 A Contract Version exports to a professional docx | Export is a valid OOXML zip; its XML holds every item ID, the rendered ACs, the Sign-off table; the same input gives the same document text | Founder or a BA opens it in Word and judges "professional" against a hand-made BA document |

## Architecture

```
Host Agent (BA)                         continuum CLI (pure)                      Confluence / Jira (DC)
  continuum-ba skill  ── review publish ─▶ render page body (storage XHTML)
                      ◀── review plan ──── ops: page.upsert, page.restrict, page.label
  mcp-atlassian ◀──── carries out ops ─────────────────────────────────────────▶ page vN
                      ── review record ──▶ state/review.yaml (pageId, page version per vN, publishedBy)
  mcp-atlassian ◀──── comments.fetch, page.version ────────────────────────────▶ comments
                      ── review pull ───▶ review/comments.yaml ledger, Slot Brief comment list,
                                          Sign-off seen (advisory), direct-edit suggestions
  continuum-resolve-review (unchanged) → Decisions → review map → publish v(N+1)

CI or DEV (trusted fetch)  curl (service token / DEV token) ───────────────────▶ raw comments JSON
                      ── ready --evidence ─▶ VerifiedSignoff (one factory) → Contract Ready
                      ── handoff plan ─────▶ merge op, Jira ops → curl / mcp-atlassian ─▶ Ready for Dev
CLI (any)             ── export docx ──────▶ .continuum/.work/export/<feature>-vN.docx
```

### Layout

```
src/review/                pure: page render, review plan, comment ledger, edit diff, anchors
  render-page.ts           Contract Version → Confluence storage XHTML (escaping, IDs, Sign-off line)
  plan.ts                  ReviewPlan builder (abstract ops)
  ledger.ts                comment intake, carry-forward, comment → Decision/Open Question map
  edits.ts                 page-text diff → suggestions with nearest item ID
  signoff-line.ts          the Sign-off line grammar (render and parse)
  signoff-verify.ts        the only VerifiedSignoff factory
  evidence/dc-rest.ts      Zod subset of DC REST comment JSON; edition seam
src/handoff/               pure: handoff plan (merge op, Jira ops), PR scope check
src/export/docx.ts         docx builder (decision 6); the only file that imports `docx`
src/schemas/               + review-state.ts, comment-ledger.ts, review-plan.ts, handoff-plan.ts,
                             review-comments-input.ts; Config gains review, requiredReviewers, jira
src/io/                    + review-state writer, ledger writer, body-file writer (git dir), docx writer
src/cli/commands/review/   review publish | record | pull | edits | map; ready; handoff; export
templates/ci/github/       continuum-handoff.yml + fetch-comments.sh (not active in this repo)
skills/continuum-ba/references/review-plans.md   op → mcp-atlassian tool mapping (wiring only)
```

Boundaries (config change C1): `review/`, `handoff/` and `export/` are pure layers, with no `node:fs`, `yaml`, `commander`, `io/` or `cli/`. `export/docx.ts` returns bytes, and `io/` writes them. The global no-network, no-process and no-Bun rule is unchanged and covers all of `src/`.

### Plans: abstract ops, like git plans

A `ReviewPlan` and a `HandoffPlan` are JSON in the same style as the Phase 2 git plans: `{ schemaVersion, kind, feature, version, steps: [{ id, op, args, ifFails? }] }`.

- `op` is one of `page.upsert`, `page.restrict`, `page.label`, `page.version`, `page.text`, `comments.fetch`, `jira.transition`, `jira.issue.upsert` and `git.merge-auto`. A `git.merge-auto` step carries an argv that follows the Phase 2 argv rules.
- `args` hold only IDs, keys, file paths and names from config, all checked against a safe character class. The page body travels as a file, never inline.
  - **Location (W0-3, SPIKES F2).** mcp-atlassian confines `content_file` to `MCP_ATLASSIAN_FILES_DIR`, or to the server's working directory when that is unset, and refuses symlinks along the path. In a linked worktree the git dir lies outside the working tree, so the git-dir location of the D36 amendment cannot be used. The CLI writes the body to `.continuum/.work/review/page-body.xhtml`.
  - **Safety.** It writes the file with the same refusals as D36: no symlinked `.work`, no non-plain file, no tracked path. The D36 amendment moved the publish message files into the git dir because the git plan's own `git switch` could replace an ignored work-tree file. That threat does not apply here: `review publish` runs after the git plan, and nothing checks out between the CLI writing the body and the MCP server reading it.
  - **Path given to the agent.** `review publish` prints the absolute path. The setup doc **requires** `MCP_ATLASSIAN_FILES_DIR` set to the repo root, or the server started from the repo root, as a project-scoped MCP config does. If the server still refuses the path (gap G4), the skill passes the file's text as `content` instead.
- The skill reference `review-plans.md` maps each op to an mcp-atlassian tool:

  | Op | mcp-atlassian tool |
  | --- | --- |
  | `page.upsert` (create) | `confluence_create_page` with `space_key`, `title`, `parent_id?`, `content_format: storage` and `content_file`. It takes **no `version_comment`** (W0-4, SPIKES F3). If the result carries no `page.version` (gap G1), follow with `page.version` |
  | `page.upsert` (update) | `confluence_update_page` with `page_id`, `title`, `content_format: storage`, `content_file` and `version_comment` |
  | `page.restrict` | `confluence_get_page_restrictions`, then `confluence_set_page_restrictions` with the read lists passed back (W0-2) |
  | `page.label` | `confluence_add_label` |
  | `page.version` | `confluence_get_page` |
  | `page.text` | `confluence_get_page_history` |
  | `comments.fetch` | `confluence_get_comments` and `confluence_get_inline_comments` |
  | `jira.transition` | `jira_get_transitions` (a check that the configured name exists, for a clear message), then `jira_transition_issue` with that name, which the tool accepts (SPIKES F4) |
  | `jira.issue.upsert` | `jira_create_issue` or `jira_update_issue` |

  The table also has a paste fallback for hosts with no MCP.
- **What comes back.** The agent records results through the CLI (`review record --input`, `review pull --input`). Inputs follow CLI-defined schemas (`ReviewResultInput`, `ReviewCommentsInput`), so the agent maps the MCP output fields to them; the CLI never parses MCP output. These inputs are bookkeeping, never trusted for Sign-off.

### Format changes (all additive, `schemaVersion: 1`)

- **Config** gains these optional keys:
  - `review: { edition: dc, spaceKey, parentPageId? }`;
  - `requiredReviewers: [{ id, name, role?, confluenceUser }]`, at most 20. REV-04: when `review` is set, at least one reviewer has `role: Tester` (`config/tester-reviewer-missing`), and IDs are unique;
  - `tieBreaker?`, which is a reviewer `id`;
  - `jira?: { readyTransition: "Ready for Dev" }`.

  `status` and `ready` read `requiredReviewers` from here; `status.ts` passes `[]` today.
- **`state/review.yaml`** (written only by the CLI): `pageId`, `publishedBy`, and a list of `{ contractVersion, contentHash, pageVersion, recordedAt }`, plus `jiraIssue?`. Rule `review/unknown-version`.
- **`review/comments.yaml`** (the comment ledger, written only by the CLI): one entry per Confluence comment or direct-edit suggestion, with:
  - `ref` (`C<n>`, stable across versions) and `confluenceId`;
  - `kind` (`footer`, `inline`, `direct-edit` or `signoff`) and `author`;
  - `onVersion`, `anchor` (an item ID or `null`) and `text`;
  - `resolution` (a Decision ID, an Open Question ID or `null`).

  Unresolved entries carry forward and keep `onVersion` as their origin (REV-02). The ledger holds comment text from the org's own Confluence in the org's own repo; it is never sent anywhere else.
- **SignoffRecord** is unchanged: still `verification: unverified`, still never counted. `review pull` writes one per Sign-off comment it sees, as the advisory mirror.
- **New rule codes**:
  - `ready/evidence-*`: `wrong-page`, `no-line`, `wrong-author`, `publisher`, `stale`, `deleted`, `invalid`;
  - `gate/tie-breaker`, `config/tester-reviewer-missing`, `review/*`, `handoff/not-ready`, `handoff/out-of-scope`;
  - `export/unsafe-path`.

## Tasks

Size: **S** < ½ day · **M** 1–2 days · **L** ≥ 3 days. Every task writes its tests first. Each wave ends with an Opus review, a Sonnet pitch update (`docs/pitch/tinh-nang.md`) and a commit, as in Phase 2. Waves W1 and W2 can split by the dependencies listed.

### W0 — Research without a live system

**P4-01 mcp-atlassian contract from its source** (S, Sonnet). Deps: none.
- Pin the current release, then read its source and docs (no install, no live call). For the tools in the op table, record:
  - exact argument names;
  - whether DC comment output keeps the author's `username`, the comment ID, `version`, `createdAt` and the inline `originalSelection`;
  - what `create_page` and `update_page` return (page ID, version number);
  - how `content_file` resolves against `MCP_ATLASSIAN_FILES_DIR`;
  - whether `set_page_restrictions` on DC takes usernames.
- Files: `.planning/phases/04-review-signoff-handoff/SPIKES.md` (a).
- Evidence: a table per tool, with the source path and line, and a list of gaps that need the manual script. If author identity is dropped from comment output, the in-host "Sign-off seen" display uses the paste fallback. The trusted path is unaffected, because it uses raw REST.

**P4-02 Recorded DC REST fixtures** (S, Sonnet). Deps: none.
- Build anonymised, synthetic JSON from the shapes in the Atlassian DC REST docs:
  - page child comments with `expand=body.storage,version,history,extensions.inlineProperties,extensions.resolution`;
  - page restriction by operation;
  - Jira transitions list.
- Every value is invented; there are no real hosts.
- Files: `test/fixtures/atlassian/dc/*.json`, plus a README naming the doc each shape came from.
- Tests: `check-anonymised.ts` passes on the folder.

**P4-03 docx spike** (S, Sonnet). Deps: decision 6 approved.
- Install `docx` at the pinned version in a scratch copy, not in this repo.
- Confirm that it builds under Node 22, tsx, vitest and `bun build --compile`.
- Record the binary size delta, and whether the output is stable when `creator`, `created`, `modified` and the zip mtimes are fixed.
- Files: SPIKES.md (b).
- If it fails, escalate with the fallback (a hand-written OOXML writer using `node:zlib`).

### W1 — Formats and the pure core

**P4-04 Config: Required Reviewers, review, tie-breaker, jira** (M, Sonnet). Deps: none. REV-04, REV-06.
- Files: `src/schemas/config.ts`, `src/cli/commands/status.ts` (pass reviewers), `docs/formats.md` (Config section), `test/schemas/config.test.ts`, `test/cli/status.test.ts`.
- Tests:
  - the Tester is mandatory when `review` is set;
  - duplicate reviewer IDs fail;
  - `tieBreaker` must name a reviewer;
  - `edition: cloud` is refused for now;
  - `status` lists one missing-Sign-off reason per reviewer;
  - the old config still parses.

**P4-05 Review state and comment ledger formats** (M, Opus). Deps: P4-04.
- Files: `src/schemas/review-state.ts`, `src/schemas/comment-ledger.ts`, `src/schemas/registry.ts`, `src/io/layout.ts`, `src/version/integrity.ts` (cross-file rules), `docs/formats.md`, tests in `test/schemas/` and `test/version/`.
- Tests:
  - strict shapes; JSON Schema export, also through ajv;
  - `review/unknown-version`;
  - the ledger `ref` is unique and stable;
  - a resolution must exist (Decision or Open Question);
  - the loader reads the new files and `check` reports them.

**P4-06 Page renderer** (M, Sonnet, Opus review). Deps: P4-04. REV-01, Pitfall 3.
- Files: `src/review/render-page.ts`, `src/review/signoff-line.ts`, `test/review/render-page.test.ts` plus goldens.
- Tests:
  - goldens in vi and en;
  - every item ID is rendered as a heading anchor;
  - AI-inferred items are visibly marked;
  - the Sign-off line is present and equals the grammar;
  - carried-forward comments have their own section;
  - XHTML escaping of `<`, `&` and `]]>`, including in Vietnamese text and `{name}` parameters;
  - the output is byte-identical across runs.

**P4-07 Sign-off evidence and the VerifiedSignoff factory** (M, Opus). Deps: P4-02, P4-05, P4-06. REV-05, SC3.
- Files: `src/review/evidence/dc-rest.ts`, `src/review/signoff-verify.ts`, `src/ready/contract-ready.ts` (accept the factory's output), `test/ready/verified-signoff-guard.test.ts` (allowlist of two files), `test/review/signoff-verify.test.ts`.
- Tests:
  - every `ready/evidence-*` case in the SC3 row;
  - a repo `signoffs/*.yaml` with no evidence never counts;
  - markup and whitespace around the line are tolerated;
  - a different hash prefix fails;
  - a guard probe: a new file naming `VerifiedSignoff`, or any cast, fails.

**P4-08 Comment intake and carry-forward** (M, Opus). Deps: P4-05, P4-06. REV-02.
- Files: `src/schemas/review-comments-input.ts`, `src/review/ledger.ts`, tests.
- Tests:
  - footer and inline comments get stable `C<n>`;
  - an inline anchor maps to the item whose rendered section contains the selected text, and to `null` when it is ambiguous;
  - Sign-off lines are split out as `signoff`;
  - replies attach to their parent;
  - a resolved comment on Confluence with no resolution in the ledger is still open;
  - unresolved comments carry forward with `onVersion` unchanged;
  - re-pulling the same input changes nothing.

**P4-09 Direct-edit suggestions** (S, Sonnet). Deps: P4-08. REV-03.
- Files: `src/review/edits.ts`, tests with recorded text pairs.
- Tests:
  - one hunk gives one suggestion with the nearest item ID;
  - an edit above the first item gets `anchor: null`;
  - an unchanged text gives no suggestion;
  - a deleted section is reported with its full text.

**P4-10 Tie-breaker rule** (S, Sonnet). Deps: P4-04. REV-06, SC4.
- Files: `src/gate/rules/open-questions.ts` (or a new `tie-breaker.ts`), `test/gate/`.
- Tests:
  - with a tie-breaker set, a `reviewer-conflict` resolved by someone else fails `gate/tie-breaker`;
  - without one, the existing `decidedBy` rule holds;
  - a fixture with two conflicting comments stays not-Ready.

### W2 — Commands and plans

**P4-11 `review publish` and `review record`** (M, Opus). Deps: P4-01, P4-06, P4-05. REV-01, SC1.
- Files:
  - `src/schemas/review-plan.ts`, `src/review/plan.ts`;
  - `src/io/review-write.ts` (the body file at `.continuum/.work/review/page-body.xhtml`, with the D36 refusals; W0-3);
  - `src/cli/commands/review/publish.ts`, `record.ts`, `register.ts`;
  - one line in `src/cli/main.ts`;
  - tests.
- Tests:
  - plan goldens for the first publish (create with no `version_comment`, restrict, label) and for later ones (update with `version_comment`, restrict) (W0-4);
  - the `page.restrict` step reads the restrictions first and passes the read lists back; an empty view list is never sent unless it was read as empty (W0-2);
  - args pass the safe class;
  - the body file is never written through a symlink, a non-plain file or a tracked path, and its printed path is absolute;
  - `ReviewResultInput` accepts a create result with no page version (gap G1), and the plan then holds a `page.version` step;
  - `record` refuses a page version lower than the last one;
  - `--json` envelopes;
  - help text is byte-identical.

**P4-12 `review pull`, `review edits` and `review map`** (M, Sonnet). Deps: P4-08, P4-09, P4-11. REV-02, REV-03, SC1, SC2.
- Files: `src/cli/commands/review/pull.ts`, `edits.ts`, `map.ts`, tests.
- Tests:
  - `ReviewCommentsInput` needs no `username`, comment `version` or UTC time, so MCP output fits it as is; a Sign-off comment without a username is recorded as "seen, author unconfirmed" (W0-1);
  - more than 200 comments: a `truncated` input is refused with a message to use the paste fallback or page through the comments (SPIKES answer 2);
  - `pull` writes the ledger and advisory SignoffRecords, and prints the Slot Brief comment list in the comment-map form the accepted resolve-review skill already uses;
  - `map` accepts that skill's comment map (`C1 → DEC-…`, `C3 → OQ-003, open`) and refuses unknown IDs;
  - `edits` prints suggestions and appends them to the ledger.

**P4-13 `ready` and status integration** (M, Opus). Deps: P4-07, P4-10.
- Files: `src/cli/commands/ready.ts`, `src/cli/commands/status.ts`, tests.
- Tests:
  - exit 0 and Ready only with valid evidence for every Required Reviewer and a passing Gate;
  - Clarification-only inheritance still works with verified Sign-offs;
  - `status` shows "Sign-off seen (to be confirmed at merge)" and never Ready from the ledger;
  - `ready --evidence` refuses MCP-shaped JSON (no `history.createdBy.username`) with `ready/evidence-invalid` (W0-1);
  - each failure lists its rule code per reviewer;
  - **trusted inputs come from the base branch (review M1).** The BA's agent writes the PR branch, so the trusted check must not trust it. `ready --evidence` takes `--trusted-config <file>`: the `config.yaml` of the base branch, which the CI job or the DEV reads with `git show <base>:.continuum/config.yaml`.
    - `requiredReviewers`, `tieBreaker` and `review` come only from that file, never from the PR head.
    - When the PR head's values for those keys differ from the trusted file, the command fails with `ready/config-changed` and names each changed key.
    - Without `--trusted-config`, the result is advisory and says so: exit 0 is never printed as "Ready to merge".
    - Test input: a PR head that repoints `requiredReviewers[0].confluenceUser` at a second account, with honest evidence from that account, is refused.

- **Classification Decisions are not trusted in `ready` (W2 review H1).** A classification Decision is a file on the PR branch, so it could turn a Change into a Clarification and inherit Ready from a version no reviewer saw. The trusted `ready`, and so `handoff plan`, uses the default classification table only; a Change always needs fresh Sign-off. A downgrade backed by the Review Surface (a reviewer's comment, ordered by the server) is **deferred** to a later phase. This replaces the Phase 1 P1-19 note that escalation order "must come from the Review Surface" in Phase 4: until it is built, `diff`, `check` and `status` still apply the file Decisions, but nothing trusted does.
- **Publications are ordered by page version (W2 review M1).** The factory takes the publication with the highest `pageVersion`, and `check` refuses a `state/review.yaml` whose page versions do not rise strictly (`review/page-version-order`).

**P4-14 `handoff plan` and the Jira mirror plan** (M, Sonnet). Deps: P4-13. HND-01, HND-02, SC5.
- Files: `src/schemas/handoff-plan.ts`, `src/handoff/plan.ts`, `src/handoff/scope.ts`, `src/cli/commands/handoff.ts`, `jira record` (in `handoff.ts`), tests.
- Tests:
  - not-Ready gives `handoff/not-ready` and no plan;
  - a PR file list outside `.continuum/` gives `handoff/out-of-scope`;
  - the plan has `git.merge-auto` and a `jira.transition` op by name from config;
  - open Escalation and Defect files give `jira.issue.upsert` ops assigned by `ownerRole`, which is the thin slice; live mirroring is Phase 5 and 6;
  - `jira record` stores the issue key and makes re-runs idempotent.

**P4-15 `export docx`** (M, Sonnet). Deps: P4-03 (decision 6). REV-07, SC6.
- Files: `src/export/docx.ts`, `src/io/export-write.ts`, `src/cli/commands/export.ts`, `package.json` (C2), `test/deps-allowlist.test.ts` (add `docx`), tests.
- Tests:
  - unzip and parse `document.xml`;
  - every item ID and every Required Reviewer row is present;
  - ACs are rendered in the configured language;
  - **byte-identical output across runs**: compare bytes, not only text (W0-5).

  `docx` 9.16.2 has no `created` or `modified` option. `docProps/core.xml` takes `new Date()`, and fflate stamps every zip entry from `Date.now()`. So `src/export/docx.ts` freezes the clock around `Packer.toBuffer`:
  1. swap `globalThis.Date` for a subclass that returns one fixed instant, the Contract Version's `publishedAt`;
  2. restore it in `finally`.

  There is one export per process and no concurrent call, because the swap is not reentrant. A test checks that `Date` is restored after a thrown build. The lint rule for `src/export/` allows this one assignment to `globalThis.Date`, and only in `docx.ts`;
  - `@types/node` ^26 arrives as a runtime dependency of `docx`; the deps-allowlist test lists only direct dependencies and is unaffected; the repo keeps `@types/node` 22;
  - refuses to write outside the repo or through a symlink.

**P4-16 CI handoff template** (M, Opus). Deps: P4-13, P4-14.
- Files: `templates/ci/github/continuum-handoff.yml`, `templates/ci/github/fetch-comments.sh`, `test/templates/handoff-template.test.ts`.
- Tests:
  - the YAML parses;
  - secrets only from `secrets.*`, never echoed, and `set -euo pipefail`;
  - the `curl` uses `--fail` and a Bearer header from an env var;
  - every `continuum` command in it exists in `--help`;
  - the PR job requires the only-`.continuum/` scope;
  - **the base branch is the trust source (review M1):**
    - the PR job checks out the PR head only as data;
    - it reads `config.yaml` from `${{ github.event.pull_request.base.sha }}` and passes it as `--trusted-config`;
    - it refuses (`ready/config-changed`) a PR that changes `requiredReviewers`, `tieBreaker` or `review` together with a Contract Version. A reviewer-list change goes through its own PR, merged by a DEV first;
    - it runs `pull_request` (not `pull_request_target`) so PR code never sees the secrets' write scope;
    - the template test asserts the base SHA in the `git show` line and the `--trusted-config` flag. ADR-0008's consequences say the same.
- Not active in this repo.
- **The DEV fallback has the same rule.** The manual `ready` line in P4-19 and in the setup doc reads `config.yaml` from the default branch, not from the BA's branch.

### W3 — Skill wiring and docs

**P4-17 continuum-ba: publish to Confluence and pull comments** (M, Opus). Deps: P4-11, P4-12, P4-14. No Eval (founder, 2026-12-01).
- Files:
  - `skills/continuum-ba/references/steps.md` (Publish: carry out the review plan after the git plan; Resolve Review: pull through MCP, paste as fallback);
  - new `skills/continuum-ba/references/review-plans.md` (the op → tool table, failure messages in business terms);
  - a few lines in `skills/continuum-ba/SKILL.md`;
  - regenerated `src/embedded/skills.generated.ts`;
  - `test/skills/`.
- `continuum-resolve-review` is not changed.
- Tests: the existing skill checks (size, links, every CLI command named exists, English text); the step text never asks the BA to run a command; tokens are never mentioned as something to paste.

**P4-18 Docs, ADR and requirement wording** (S, Sonnet). Deps: GATE 1, P4-11..P4-16.
- Files:
  - `docs/formats.md` (new sections appended at the end, plus the Config and Contract Ready sections);
  - `docs/setup/atlassian.md` (installing mcp-atlassian for DC: `CONFLUENCE_URL`, `CONFLUENCE_PERSONAL_TOKEN`, `JIRA_URL`, `JIRA_PERSONAL_TOKEN`; recommend `ENABLED_TOOLS` limited to the mapped tools, by bare name without the `mcp__…__` prefix, including `confluence_get_page_restrictions`, and `CONFLUENCE_SPACES_FILTER`; **require `MCP_ATLASSIAN_FILES_DIR` set to the repo root**, or a project-scoped server started from the repo root (W0-3); pin mcp-atlassian `v0.24.8` (gap G6); say plainly that a Sign-off seen through MCP is never authoritative, because MCP drops the author's username (W0-1); tokens never in the repo; placeholder URLs only);
  - `docs/adr/0008-…md` (approved text);
  - `.planning/REQUIREMENTS.md` (CLI-03 wording).
- Tests: `test/docs/formats.test.ts`; `check-anonymised.ts` on the new docs.

### W4 — Manual check and close-out

**P4-19 Manual check script** (S, Sonnet). Deps: P4-17, P4-18.
- File: `docs/validation/phase4-manual-check.md`.
- Prerequisites:
  - a DC test space and Jira test project;
  - mcp-atlassian installed per `docs/setup/atlassian.md`;
  - two reviewer accounts and the BA's account;
  - for SC5, the sandbox with Actions on (decision 5).
- Then numbered steps per SC, each with its expected result and a box to tick. Every SC part in the "Manual" column stays **not shown** until a person runs it.
- **SC3 author matching (W0-1).** The script verifies Sign-off authors only from the raw REST fetch: the DEV's `curl` line, or the CI job. It also checks that the in-host "Sign-off seen" line reads "author unconfirmed" and that `status` stays not-Ready. A display name seen through MCP is never ticked as a verified author.
- **SC3 trusted config (review M1).** The DEV's `ready` line passes `--trusted-config` read from the default branch. A step shows that a BA branch which repoints a reviewer's `confluenceUser` is refused with `ready/config-changed`.
- **SC2 and SC3 stale after a direct edit (review M5).** After a reviewer signs, a space admin edits the page and the plan re-publishes it. Expected: that Sign-off is now `ready/evidence-stale`, the BA is told who must sign again, and the reviewer posts the line again, after which it passes.
- It covers the W0 gaps:
  - G1: does `create_page` return `page.version` on DC?
  - G2: do a footer comment's text and author survive `confluence_get_comments`, with `CONFLUENCE_SPACES_FILTER` unset and set?
  - G3: does `get_page_history` return the body of an old version?
  - G4: does `content_file` resolve with the setup doc's `MCP_ATLASSIAN_FILES_DIR`?
  - G5: what error does a non-member in `edit_users` give?
  - G6: is the installed version the pinned `v0.24.8`?
  - W0-2: after `page.restrict`, a page that had view restrictions still has them.
  - SC6: open the docx in Word (the spike had no renderer) and accept the TOC field update.

**P4-20 Close-out** (S, Opus review; Sonnet pitch). Deps: all.
- Review against the SC table, run the full suite, coverage ≥ 80%, lint boundaries green.
- Update STATE, ROADMAP and the pitch, and commit.

### Coverage

| Item | Tasks |
| --- | --- |
| REV-01 | P4-06, P4-11, P4-17, P4-19 |
| REV-02 | P4-05, P4-08, P4-12 |
| REV-03 | P4-09, P4-12, P4-19 |
| REV-04 | P4-04 |
| REV-05 | P4-07, P4-13, P4-16 |
| REV-06 | P4-04, P4-10 |
| REV-07 | P4-03, P4-15 |
| CLI-03 (reworded) | P4-01, P4-11, P4-14, P4-18 |
| HND-01 | P4-13, P4-14, P4-16 |
| HND-02 | P4-14, P4-16 (the story transition; Escalation and Defect mirroring is plan-only until Phases 5–6) |

## Merging with Phase 3

Phase 3 (the Kiro Adapter) is planned on `master` at the same time. Files both phases will likely touch, and how Phase 4 keeps its share small:

| File | Phase 4 change | Rule |
| --- | --- | --- |
| `src/cli/main.ts` | One import and one `registerReviewCommands(program, context, setExitCode)` line; every Phase 4 command lives in `src/cli/commands/review/` and its own files | No other edit in `main.ts` |
| `src/cli/commands/install.ts`, `src/adapters/**`, `src/io/install-write.ts` | **None.** MCP setup is documentation only; Phase 4 never writes host config or tokens | Phase 3 owns these |
| `src/embedded/skills.generated.ts` | Regenerated | Never hand-merged: after a rebase, run `pnpm embed-skills` and commit the output |
| `skills/continuum-ba/SKILL.md`, `references/steps.md` | A few lines in Publish and Resolve Review; detail in the new `review-plans.md` | Phase 3 changes host wording; resolve by keeping both |
| `src/schemas/config.ts` | New optional keys | If Phase 3 adds host keys, both are additive; merge by hand |
| `docs/formats.md` | New sections appended at the end; small edits to Config and Contract Ready | |
| `eslint.config.js` (C1), `package.json` (C2) | Layer blocks; one dependency | Founder approval first |
| `.planning/STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md`, `docs/pitch/tinh-nang.md` | Status lines | The coordinator merges these |

Order: Phase 3 merges to `master` first, and Phase 4 rebases on it before W2 and again before close-out.

## Config changes needing founder approval

| # | File | Change | Tasks |
| --- | --- | --- | --- |
| C1 | `eslint.config.js` | New pure-layer blocks for `src/review/`, `src/handoff/` and `src/export/` (only `export/docx.ts` may import `docx` and assign `globalThis.Date`, W0-5). Existing rules unchanged | P4-06..P4-15 |
| C2 | `package.json` | Runtime dependency `docx` pinned exactly (decision 6); `test/deps-allowlist.test.ts` gains it | P4-15 |

## Founder decisions (grilling format)

1. **Where Confluence and Jira calls live.** Recommended: **Option A**. The Host Agent calls through the user's mcp-atlassian; CI calls with `curl`; the CLI stays pure and only plans and checks. Approve ADR-0008 as drafted above, and the CLI-03 rewording. Alternatives: a companion binary (B), or relaxing the rule for one module (C).
2. **Edition.** Settled by the founder: **Data Center first**. Please confirm the DC versions in use (a PAT needs Confluence ≥ 7.9 and Jira ≥ 8.14), and that Cloud waits until after the pilot.
3. **The Sign-off signal.** Recommended: **a footer comment by the reviewer holding the exact Sign-off line**, checked on raw REST evidence. Labels are rejected (no author). Native approvals cannot be used (DC has none; Cloud has no API). Should an approval app (Comala, AppFox) be a second evidence source if the pilot org already has one? Recommended: not in Phase 4.
4. **A BA who is also a Required Reviewer.** The publisher's own comment never counts, so such a BA cannot sign off their own version. Recommended: **keep that rule**; such a person signs off from a second, personal account, or another reviewer takes the role. Alternative: allow it, which weakens the anti-forgery rule.
5. **Live check of auto-merge.** CI is off on this repo by choice. Recommended: **turn on Actions for `continuum-sandbox` only**, with branch protection requiring `continuum/contract-ready`, a read-only Confluence service token and a Jira token as repo secrets, for the one manual SC5 run. Alternative: show SC5 only through the DEV fallback (manual merge plus a host-run Jira transition), and leave auto-merge not shown.
6. **The docx dependency.** Recommended: **approve `docx` 9.16.x, pinned exactly** (MIT; brings `fflate`, `nanoid`, and `@types/node` as a listed dependency). Alternative: a hand-written OOXML writer with `node:zlib` (no new dependency, about 2–3 days more, plainer output).
7. **The page edit restriction account.** Recommended: **the BA's own account** (no shared secret). Alternative: a team service account as publisher, which would also let a BA reviewer sign off from their own account (decision 4), but puts a shared token on every BA machine.
8. **The Jira mirror of Escalations and Defects (HND-02).** Recommended: **plan builder and tests only in Phase 4**; live mirroring is shown in Phases 5 and 6, when those records are actually produced. Alternative: full live mirroring now, on synthetic Escalations.

## Risks

- **Forged Sign-off in the BA's host** (Pitfall 5, CRITICAL). Mitigation: Ready only from a fetch the BA's agent does not control; the publisher's own comments never count; one factory plus the guard test; `status` never shows Ready from pulled comments. Residual: with CI off, protection rests on the DEV doing the fetch before merging. Say so in the manual script and the setup doc.
- **Transcription by the model.** In-host captures (comments, page versions) pass through the model. Mitigation: they are bookkeeping only; re-pull is idempotent; nothing trusted depends on them.
- **mcp-atlassian drift.** A tool or argument rename breaks the wiring. Mitigation: abstract ops; one mapping file; `v0.24.8` pinned in the setup doc; `SPIKES.md` (a) records the contract.
- **Lossy and destructive MCP calls (W0).** MCP comment output drops the username and comment version, and caps at 200 comments. `set_page_restrictions` wipes any list not passed. Mitigation: the in-host comment path is advisory only; `page.restrict` reads before it writes; a truncated read is refused rather than half-recorded.
- **Storage format round-trip.** Confluence rewrites XHTML on save, so a naive comparison flags false edits. Mitigation: detect edits by page version number, and compare only two texts from the same converter.
- **Edit restrictions do not stop space admins.** Mitigation: direct-edit detection runs on every pull, whatever the restriction.
- **Inline comment anchors.** The selected text may appear in several items, or the anchor goes `dangling` after a re-publish. Mitigation: an ambiguous anchor is `null` and the BA is asked; footer comments are the documented default for reviewers.
- **The DC end of life (2029-03-28).** Mitigation: the edition seam; Cloud after the pilot.
- **docx quality** (Pitfall 12). "Professional" is a human judgement. Mitigation: the export is reviewed in the manual script against a hand-made BA document; the template is iterated there, not in code review.
- **Private content.** Comment text and reviewer usernames land in the org's repo, which is intended. This repo's fixtures and docs use invented names and `confluence.example.invalid`-style placeholders only; `check-anonymised.ts` runs on every new fixture and doc.
- **Merge friction with Phase 3.** Mitigation: the table above; the generated file is regenerated, never merged by hand; rebase before W2.
- **Nothing is live-proven at close-out.** Every network part is not shown until the manual script runs. Mitigation: the SC table states this per criterion; STATE records it as an open TODO, as with Phase 1 CI.
