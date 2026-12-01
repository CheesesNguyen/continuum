# Phase 5 spikes: Claude Code facts from the docs (P5-01)

Docs only, no live run. Read on 2026-12-01 from `code.claude.com`. Each row has the doc page, the section, and a quoted line. Anything the docs did not state is listed under **Gaps**; nothing is guessed. The hooks page is about 300,000 characters and was read in chunks covering characters 0 to 200,000; the last 100,000 were not read.

Docs: [hooks](https://code.claude.com/docs/en/hooks) · [sub-agents](https://code.claude.com/docs/en/sub-agents) · [settings](https://code.claude.com/docs/en/settings) · [tools-reference](https://code.claude.com/docs/en/tools-reference)

## 1. PreToolUse input JSON

| Fact | Doc, section | Quoted line |
| --- | --- | --- |
| Event fields on top of the common ones | hooks, PreToolUse input | "In addition to the common input fields, PreToolUse hooks receive `tool_name`, `tool_input`, and `tool_use_id`." |
| Common fields | hooks, Common input fields | Fields include `session_id`, `transcript_path`, `cwd`, `permission_mode`, `hook_event_name`, `agent_id`, `agent_type`. |
| Path is absolute for Write and Edit | hooks, PreToolUse input | "For the file tools `Write`, `Edit`, and `Read`, `tool_input.file_path` is always absolute" |
| `~` and relative spellings are expanded first | hooks, PreToolUse input | "Claude Code expands `~` and relative paths before hooks run, so a hook that matches on paths can't be bypassed via `~` or a relative spelling of the same path" |
| Windows paths use backslashes | hooks, PreToolUse input | "On Windows, the path arrives with backslash separators, even when your hook runs under Git Bash" |
| `Write` input | hooks, PreToolUse input, Write | Fields `file_path` ("Absolute path to the file to write") and `content` ("Content to write to the file"). |
| `Edit` input | hooks, PreToolUse input, Edit | Fields `file_path`, `old_string`, `new_string`, `replace_all` (boolean). |
| `NotebookEdit` exists, targets a cell by `cell_id`, modes `replace`, `insert`, `delete` | tools-reference, NotebookEdit tool behavior | "NotebookEdit modifies a Jupyter notebook one cell at a time, targeting cells by their `cell_id`." |
| `Edit(...)` permission rules also cover `NotebookEdit` | tools-reference, NotebookEdit tool behavior | "Permission rules use the `Edit(...)` path format. A rule like `Edit(notebooks/**)` covers NotebookEdit calls on files in that directory." |
| Matcher names | hooks, Matcher patterns | "`Edit\|Write` and `Edit, Write` each match either tool exactly" ; "`Edit.*` matches both `Edit` and `NotebookEdit`; wrap the pattern in `^` and `$`, as in `^Edit$`, when you need a whole-string match." |
| Matcher with other characters is a regex | hooks, Matcher patterns | "Contains any other character: JavaScript regular expression, unanchored" |
| A hook can change NotebookEdit calls | hooks, PreToolUse | "a `command` hook in settings or a plugin's hooks file can change Bash, PowerShell, Monitor, Edit, Write, and NotebookEdit calls" |

## 2. Exit code 2 and decisions

| Fact | Doc, section | Quoted line |
| --- | --- | --- |
| Exit 2 blocks PreToolUse | hooks, Exit code 2 behavior per event | "`PreToolUse` \| Yes \| Blocks the tool call" |
| Definition of a blocking error | hooks, Exit code output | "**Blocking error**: your hook exits 2. On events that can block, Claude Code stops the action." |
| Stderr reaches the agent | hooks, PreToolUse decision control | "A hook that blocks by exiting 2 routes the same way as `"deny"`: Claude sees the stderr message as the denial reason." |
| Exit 1 does not block | hooks, Other exit codes | "Exit code 1 without valid JSON output is a non-blocking error ... If your hook is meant to enforce a policy, use `exit 2`." |
| Any other failure (not starting, bad JSON) lets the action go ahead | hooks, Exit code output | "**Non-blocking error**: your hook exits with any other code, or fails in some other way, such as not starting or printing invalid JSON. The action goes ahead" |
| A timeout does not block | hooks, Timeouts | "On `PreToolUse`, a timed-out `command`, `http`, or `mcp_tool` hook doesn't block the tool call" |
| Opt-in to block on failure | hooks, Block the action when a hook fails | "set `"onFailure": "block"` on a `command`, `http`, or `mcp_tool` hook. Requires Claude Code v2.1.295 or later." |
| Exit 2 beats an `allow` | hooks, Exit code 2 | "Even a `permissionDecision` of `"allow"` doesn't let the action through." |
| JSON deny form | hooks, PreToolUse decision control | `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"..."}}` |
| Several hooks, several decisions | hooks, PreToolUse decision control | "When multiple PreToolUse hooks return different decisions, precedence is `deny` > `defer` > `ask` > `allow`." |
| Silence does not approve | hooks, How a hook resolves | "Exit code 0 with no output means the hook has no decision to report" |

## 3. Merge of `settings.local.json` and `settings.json` hooks

| Fact | Doc, section | Quoted line |
| --- | --- | --- |
| Hook entries merge, not replace | hooks, Hook locations | "Hook entries merge across settings levels rather than replacing each other: user, project, and local settings add their own hooks without removing managed ones" |
| Matching hooks run in parallel | hooks, Hook handler fields | "When an event fires, its matching hooks run in parallel." |
| Same handler in two files runs once | hooks, Hook handler fields | "If you define the same handler in more than one settings file, it runs once." |
| Lists merge across files (permissions example) | settings, Lists merge instead of overriding | "Claude Code combines the lists instead of picking one, so each file can add entries without removing another file's." |
| Local sits above shared project | settings, Settings precedence | "Project local settings (`.claude/settings.local.json`): your personal settings for this project." listed above "Shared project settings (`.claude/settings.json`)". |
| `settings.local.json` is personal and kept out of git | settings, Settings files and who they affect | "Claude Code keeps it out of git when it creates the file; if you create it by hand, add it to `.gitignore` yourself" |
| Hooks reload while running | settings, When edits take effect | "it applies most edits to the running session without a restart, including edits to `permissions`, `hooks`, and credential helpers" |
| Broken JSON skips the whole file | settings, Fix a broken settings file | "These settings did not load, so nothing in them is in effect, including hooks, permission rules and sandbox settings" (the `-p` stderr text for a file with a rejected value). |
| Hooks also run inside sub-agents | hooks, Hook locations | "Hooks from settings files, managed policy settings, and plugins also run inside subagents" |

## 4. `$CLAUDE_PROJECT_DIR`

| Fact | Doc, section | Quoted line |
| --- | --- | --- |
| Meaning | hooks, Reference scripts by path | "`${CLAUDE_PROJECT_DIR}`: the project root where the session started." |
| Exported to the process | hooks, Exec form and shell form | "both export them as the environment variables `CLAUDE_PROJECT_DIR`, `CLAUDE_PLUGIN_ROOT`, and `CLAUDE_PLUGIN_DATA` on the spawned process" |
| In a worktree | hooks, worktrees note | "`${CLAUDE_PROJECT_DIR}` stays put: it still points at the project root where the session started" ; "`cwd` follows Claude: the `cwd` field in the hook's input JSON is the worktree root after Claude enters a worktree" |

## 5. Sub-agents: file format, `tools`, fresh context

| Fact | Doc, section | Quoted line |
| --- | --- | --- |
| File format | sub-agents, file format | "Subagents are Markdown files with YAML frontmatter." ; "The body becomes the system prompt that guides the subagent's behavior." |
| Required fields | sub-agents, frontmatter | "Only `name` and `description` are required." |
| Example frontmatter | sub-agents | `name: code-reviewer`, `description: ...`, `tools: Read, Glob, Grep`, `model: sonnet` |
| Unknown fields are ignored silently | sub-agents, frontmatter | "Claude Code ignores a field it doesn't recognize without reporting an error." (a misspelt `tools` would be silent) |
| `tools` allowlist | sub-agents, frontmatter table | "Tools the subagent can use, as a comma-separated string such as `Read, Grep, Bash` or a YAML list. Inherits every tool available to subagents if omitted." |
| `disallowedTools` | sub-agents, frontmatter table | "If both are set, `disallowedTools` is applied first, then `tools` is resolved against the remaining pool. A tool listed in both is removed." |
| Fresh context | sub-agents | "Each subagent starts with a fresh, isolated context window. It doesn't see your conversation history, the skills you've already invoked, or the files Claude has already read." |
| What it does get | sub-agents | A system prompt, the task message, "CLAUDE.md files: every level of the CLAUDE.md hierarchy the main conversation loads", a git status snapshot, and preloaded skills. Explore, Plan and `web-fetch` skip CLAUDE.md. |
| Fork is not fresh | sub-agents | "a fork, which inherits the parent conversation instead of starting fresh" |
| Files reload without restart | sub-agents, loading | "When you add or edit a subagent file on disk ... Claude Code detects the change within a few seconds and the next delegation uses the updated definition, with no restart needed." |
| Project scope and priority | sub-agents, scope table | `.claude/agents/` is "Current project", priority 3 (managed 1, `--agents` flag 2, `~/.claude/agents/` 4, plugin 5). Same name: "uses the one from the higher-priority location." |
| Commit project agents | sub-agents | "Check them into version control so your team can use and improve them collaboratively." |

## Gaps (feed to manual script part D, and to P5-12 and P5-17)

1. **`MultiEdit` is not documented.** The tools-reference page has no `MultiEdit` entry and the hooks page has no `tool_input` shape for it. Do not assume the tool exists or what its input looks like. Part D: in a live session, edit two places in one file and watch which tool name the hook receives.
2. **`NotebookEdit` `tool_input` field names are not documented** on the hooks page. The tools page names `cell_id`, the modes `replace`, `insert`, `delete`, and `cell_type`, but not the path field (`notebook_path` is a guess, not a fact). Part D: log the raw hook input for one notebook edit.
3. **Which path field to read.** The docs promise an absolute `file_path` only for `Write`, `Edit` and `Read`. P5-12 should read `file_path`, use `notebook_path` only after part D confirms it, and fail open (exit 0) when no path field is found, as the plan already says.
4. **Shell writes.** There is no explicit statement that `Edit|Write` hooks see shell writes. The nearest line (PostToolUse) says a hook matching `Edit|Write` does not run "when a `Bash` command or a process outside Claude Code rewrites the same file". This is consistent with the plan's known limit (shell edit lands, `verify` fails). Part D must show it live.
5. **Sub-agents and the hook.** Hooks "also run inside subagents", and the input has `agent_id` and `agent_type`. Not documented: whether a sub-agent's Edit is blocked the same way. Part D can check it if cheap.
6. **Missing `continuum` binary.** The docs say a hook that fails to start is a non-blocking error, so the edit goes ahead. This matches "fails open", but part D should record it.
7. **`$CLAUDE_PROJECT_DIR` inside a command string.** The variable is described and exported to the process. Quoting advice for a path with spaces was not read in the covered range. Part D: install into a project path with a space and check the hook runs.
8. **Hooks page not fully read.** Characters 200,000 to 301,913 were not read. Anything there (for example, extra input fields for file tools) is unconfirmed.
9. **Sub-agents page tail not read.** Characters 100,000 to 114,123 were not read.
10. **A misspelt `tools` key is silent.** Unknown fields are ignored and omitted `tools` "Inherits every tool", so a typo could give the reviewer all tools. P5-17's golden test must check the exact line `tools: Read, Grep, Glob`, and part D should confirm in a live session that the reviewer cannot Edit.
11. **Version dependence.** `onFailure: "block"` needs v2.1.295 or later. The docs do not give minimum versions for the other fields; record the Claude Code version used in part D.
12. **`settings.local.json` in a worktree.** Docs say Claude Code reads and writes it "at the repository root" and, in a worktree, "at the main checkout's root", but that is about the file Claude Code writes. Which copy a session reads for a hand-written file in a worktree is not stated. Part D runs in a worktree, so check it.
