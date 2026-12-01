# Phase 4 spikes (W0)

Written 2026-12-01 on branch `CheesesNguyen/phase4`. No live Confluence, Jira or MCP call was made in any spike.

## (a) mcp-atlassian contract (P4-01)

**Pinned:** release `v0.24.8` (2026-11-23), commit `29518e3a438c1f92ad71bd78e7f02bdd0d3ee06c`, MIT. Read from a shallow clone; nothing was installed or run. Paths are under `src/mcp_atlassian/`.

### Tools in the op table

| Op | Tool | Arguments (exact names) | Returns | Source |
| --- | --- | --- | --- | --- |
| `page.upsert` (create) | `confluence_create_page` | `space_key`, `title`, `content` or `content_file` (exactly one), `parent_id?`, `content_format` (`markdown` default, `wiki`, `storage`, `xhtml`; `xhtml` = `storage`), `include_content` (default false), `emoji?`, `page_width?`, `table_layout?`, `subtype?` (Cloud only). **No `version_comment`.** | `{message, page: {id, title, type, created, updated, url, space, author, version?, version_author?, version_date?, attachments}}`; `content` removed unless `include_content` | `servers/confluence.py:751-938`; `models/confluence/page.py:263-300` |
| `page.upsert` (update) | `confluence_update_page` | `page_id`, `title` (required), `content` or `content_file`, `is_minor_edit`, `version_comment?`, `parent_id?`, `content_format`, `include_content`, `emoji?`, `page_width?`, `table_layout?` | same shape as create | `servers/confluence.py:939-1117` |
| `page.restrict` | `confluence_set_page_restrictions` | `page_id`, `read_users?`, `read_groups?`, `edit_users?`, `edit_groups?` | `{message, restrictions: {read: {users, groups}, update: {users, groups}}}` (echo of the input, not a re-read) | `servers/confluence.py:3039-3120`; `confluence/restrictions.py:86-172` |
| `page.label` | `confluence_add_label` | `page_id`, `name` | list of label objects | `servers/confluence.py:698-749` |
| `page.version` | `confluence_get_page` | `page_id` (ID, URL or tiny link) or `title` + `space_key`, `include_metadata` (default true), `convert_to_markdown` (default true) | `{metadata: {id, title, ..., version, version_author, version_date, ...}, content?}` | `servers/confluence.py:330-465` |
| `page.text` | `confluence_get_page_history` | `page_id`, `version` (int ≥ 1), `convert_to_markdown` (default true) | page JSON for that version (`to_simplified_dict`) | `servers/confluence.py:1742-1824`; `confluence/pages.py:1574` |
| `comments.fetch` | `confluence_get_comments` | `page_id` | JSON list of comments (footer and inline together, replies included); a final `{truncated: true, message}` element when capped | `servers/confluence.py:624-663`; `confluence/comments.py:130` |
| `comments.fetch` (inline only) | `confluence_get_inline_comments` | `page_id` | `{success, page_id, count, comments[]}` (+ `truncated`, `hint`) | `servers/confluence.py:1488-1538`; `confluence/comments.py:416` |
| `jira.transition` (list) | `jira_get_transitions` | `issue_key`, `expand_fields` (default false) | list of `{id, name, to: {id, name, statusCategory}}` | `servers/jira.py:1389-1414`; `jira/transitions.py:20-100` |
| `jira.transition` (do) | `jira_transition_issue` | `issue_key`, `transition_id` (**an ID or a case-insensitive name**), `fields?`, `comment?`, `update_data?` | `{message, issue}` | `servers/jira.py:3296-3380`; `servers/helpers.py:41` |
| `jira.issue.upsert` | `jira_create_issue` / `jira_update_issue` | create: `project_key`, `summary`, `issue_type`, `assignee?`, `description?`, `components?`, `additional_fields?`; update: `issue_key`, `fields`, `additional_fields?`, `components?` | issue JSON | `servers/jira.py:1998`, `2283` |

### Answers to the plan's questions

1. **Does DC comment output keep the author's `username`?** **No.** `ConfluenceComment.to_simplified_dict` emits `author` as `author.display_name` only (`models/confluence/comment.py:162-195`). `ConfluenceUser.from_api_response` reads `accountId`, `displayName`, `email` and never `username` or `userKey` (`models/confluence/common.py:46-71`), so a DC user's username is lost even inside the server. A display name is not the reviewer's configured `confluenceUser`, and two people can share one. **Consequence:** the in-host "Sign-off seen" display cannot match authors by username through MCP. It uses the paste fallback, or compares display names and says so. The trusted path is unaffected, because it uses raw REST. This is the case the plan already named.
2. **Comment ID, `version`, `createdAt`, `originalSelection`?**
   - The comment `id` is kept (as a string).
   - The comment's `version.number` is **dropped**. Only `created` and `updated` are kept, both taken from `version.createdAt` or `version.when` (`comment.py:103-114`) and **reformatted** by `format_timestamp` to local time as `%Y-%m-%d %H:%M:%S %Z` (`models/base.py:63-82`). The offset depends on the machine running the server, and falls back to the raw string if it cannot parse.
   - `original_selection` and `marker_ref` are kept for inline comments, from `extensions.inlineProperties` (`comment.py:76-90`). So is `resolution_status` (from `extensions.resolution.status`) and `parent_comment_id` (from `container` or `ancestors`).
   - The body is the **view** representation converted to markdown (storage when `CONFLUENCE_SPACES_FILTER` is set), not storage XHTML (`confluence/comments.py:23-46`, `v1 expand`).
   - Each read is capped at **200 comments** (`confluence/v2_adapter.py:34`); the cap shows as `truncated`.
3. **What `create_page` and `update_page` return.** The page's simplified dict, with the new page ID in `page.id` and `page.version` as a number **only if** the server's response carried a `version` object (`page.py:285-293`). `update_page` is expected to; whether `create_page` does is **not proven from source** (gap G1). Fallback: record the version with a following `confluence_get_page`, which the plan already has as `page.version`.
4. **`content_file` and `MCP_ATLASSIAN_FILES_DIR`.** The path is resolved by `validate_safe_path` against `get_file_root()`: the variable if set, otherwise the **server process's current working directory**; a relative path is resolved against that root; anything outside it, including through a symlink, raises "Path traversal detected" (`utils/io.py:59-80`, `179-215`). The file is then read with `open_confined`, which refuses symlinks along the path (`utils/io.py:255`). `confluence.py:148-190`.
5. **Does `set_page_restrictions` take usernames on DC?** **Yes.** On DC each entry becomes `{"type": "known", "username": <value>}`, on Cloud `accountId` (`restrictions.py:126-130`). It sends `PUT {base}/rest/api/content/{id}/restriction` with a two-element array for operations `read` and `update` (`restrictions.py:135-159`).

### Findings that change the plan

- **F1. `page.restrict` replaces all restrictions.** The tool "replaces all existing restrictions with the provided lists" and an omitted list becomes `[]` (`restrictions.py:121-124`), so `edit_users: [publisher]` alone **clears any view restriction**. The plan says view restrictions stay unchanged. Fix in P4-11: the op first reads them (`confluence_get_page_restrictions`) and passes the current `read_users` and `read_groups` back, or the plan states that the page becomes space-visible. Also, `edit_groups` is emptied, which is wanted.
- **F2. The body file path.** The plan writes the body under `<gitdir>/continuum/review/`. In a linked worktree the git dir is outside the working directory, so `content_file` there is rejected unless `MCP_ATLASSIAN_FILES_DIR` is set to it. Fix in P4-11 and P4-18: either write the body under `.continuum/.work/` (inside the working directory, ignored by git; check the D36 refusals still hold), or require `MCP_ATLASSIAN_FILES_DIR` in the setup doc and have `review publish` print the directory it needs.
- **F3. `confluence_create_page` has no `version_comment`.** The plan's `page.upsert` table row lists it for both. Only the update has it. The create op carries no comment; the first version is the one the `review record` page version 1 refers to.
- **F4. `jira_transition_issue` accepts the transition name.** `jira_get_transitions` is optional, and the "by name from config" rule can be one call. Keep the listing as a check that the name exists, so a missing transition gives a clear message.
- **F5. In-host comment capture is lossy** (answers 1 and 2): no username, no comment version, local-time strings. `ReviewCommentsInput` should not require `username` or `version`; when absent, the Sign-off comment is shown as "seen, author unconfirmed". This only affects the advisory path.
- **F6. Direct-edit detection needs the page version history.** `confluence_get_page_history(page_id, version)` returns a page's simplified dict; whether its `content` holds the text of that version (as markdown) is assumed from the call chain (`pages.py:1574-1640`, `expand=body.storage,version,...`), not proven (gap G3).

### Gaps that need the manual script (P4-19)

- G1. Does `confluence_create_page` return `page.version` on DC?
- G2. Does a footer comment keep its text and `history.createdBy` through the tool with `CONFLUENCE_SPACES_FILTER` unset and set? (The body switches between view and storage.)
- G3. Does `confluence_get_page_history` return the body text for an old version on DC?
- G4. Does `content_file` work when the server is started by the Host Agent (its working directory is the repo root, or not)?
- G5. Does the DC server accept `edit_users` for a user that is not a space member, and what error does it give?
- G6. Is the tool name set the same on the version the founder installs? Setup doc pins `v0.24.8`.
- Setup note for P4-18: `ENABLED_TOOLS` takes the names without the `mcp__…__` prefix (`confluence_get_page`, `jira_transition_issue`); toolsets exist as an alternative (`docs/configuration.mdx:246`, `411`).

## (b) docx spike (P4-03)

**Method.** Scratch copy in `/tmp`, not this repo. `docx@9.16.2` installed with `pnpm add --save-exact`, plus `tsx@4.23.15` and `vitest@3.2.7` (the repo's versions). One script builds a document with a title, a TOC field, heading 1 and 2 styles, a numbered list (two ACs, one Vietnamese, one with `& <1>`), and a three-column table with a shaded header row (the Sign-off table shape).

| Check | Result |
| --- | --- |
| Node 22.22.3 with `tsx` | Builds. 10,467-byte file with 17 entries, no folder entries. |
| `vitest` 3.2.7 | A test that builds the file and checks the `PK` header passes. |
| `bun build --compile` (bun 1.3.11) | Builds, and the binary writes the same bytes as the Node run. |
| Binary size delta | Hello-world compile: 61,069,216 bytes. The same compile with `docx` and `node:fs`: 61,531,552 bytes. **Delta: +462,336 bytes (about 0.45 MiB).** |
| Dependencies | `fflate` 0.8.3 (828 KB on disk), `nanoid` 6.0.2 (48 KB), and `@types/node` ^26 as a runtime dependency (types only; no run-time cost). `node_modules/docx` is 20 MB on disk, which is not shipped in the binary. |
| XML well-formed | Every `.xml` and `.rels` entry parses. `pandoc -t plain` reads the headings, both list items (Vietnamese and the escaped `& <1>` intact) and the table. |
| Visual render | **Not done.** No LibreOffice (`soffice`) on this machine, so the skill's convert-to-PDF-and-look step was not possible. The TOC is a field marked dirty with `updateFields`, so Word asks to update it when opened; pandoc shows no TOC text. P4-15 or the manual script must open it in Word. |

**Determinism: the library alone is not stable.** With `creator` and `lastModifiedBy` set and no other change, two runs two seconds apart differ. `docx` 9.16.2 has no `created` or `modified` option: `docProps/core.xml` takes `new Date()` (`dist/index.mjs:17878`) and fflate stamps each zip entry from `Date.now()` (`index.mjs:23855`). **Fix that works:** freeze the clock around `Packer.toBuffer` by swapping `globalThis.Date` for a subclass that returns a fixed instant, then restore it in `finally`. With it, two runs are byte-identical (same SHA-1), also through the compiled Bun binary, and `core.xml` shows the fixed date and the zip entries show 2026-01-01. P4-15 must use this (or pass the fixed instant to a thin wrapper), and the test must compare bytes, not only text. The swap is in one function in `src/export/docx.ts`, and is not reentrant, so the build stays synchronous in effect (single call, no concurrent exports).

**Use of the docx skill** (`document-skills/docx/SKILL.md`, read as reference only; nothing copied, no script used or added):
- Heading styles: set a font, `before`/`after` spacing and `keepNext` for every level used (applied to heading 1 and 2).
- Tables: `columnWidths` plus a cell width in `DXA`, `ShadingType.CLEAR` for the header fill (never `SOLID`).
- Lists: a `numbering` config, never a literal bullet or number.
- TOC: needs built-in `HeadingLevel.*` styles.
- `PageBreak` inside a `Paragraph`; one `Paragraph` per line, no `\n`.
- A4 is the default page size, which suits a bank in Vietnam, so no page-size change.
- Verify step (zip folder entries, convert to PDF, view pages): the folder-entry check was done (none); the PDF render was not possible (no LibreOffice).

**Verdict.** Go: `docx` 9.16.2 builds under Node 22, `tsx`, `vitest` and `bun build --compile`, adds about 0.45 MiB, and is byte-stable once the clock is frozen. The fallback (hand-written OOXML) is not needed. Open points for P4-15: a Word or LibreOffice render check, and a note that `@types/node` ^26 is declared as a runtime dependency of `docx` (the repo uses `@types/node` 22).
