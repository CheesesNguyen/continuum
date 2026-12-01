# Host: Claude Code

What differs by host for the Tester Workflow: the read hook that keeps you out of the source,
how the Tester starts a session, and what a login or sandbox failure looks like. Everything else
is the same on every host.

## The read hook

`continuum install claude-code --role tester` adds one hook to the Tester's
`.claude/settings.local.json`. Before every Read, Grep, Glob or NotebookRead it runs
`continuum hook pre-read --host claude-code`. The hook refuses (the tool call is blocked and you
see `hook/read-outside`):

- a read of a path outside `.continuum/`, the Tester tests folder, the installed skills in
  `.claude/skills/` and the files at the top of the repo;
- a top-level folder (for example `src`): only top-level files are allowed;
- a Grep or Glob with no path, because it searches the whole repo;
- a path that reaches the source through a symlink or `..`.

What to do:

- A refused read is the guard working. Never retry it another way: not with a shell command,
  another path spelling, a symlink or a subagent. If you need something from the code (a
  locator, an entry point), raise an Escalation to the DEV as [steps.md](steps.md) says.
- Always give Grep and Glob a path inside `.continuum/` or the Tester tests folder.
- Never edit any settings file to remove, change or get past the hook.

Its limits, which leave the rule in SKILL.md as the real guard:

- **It does not see shell reads.** `cat`, `grep`, `ls` or `git show` run through Bash are not
  checked. That is no permission: never open the source by any tool.
- **It fails open.** When `continuum` is not on the path, or the hook input cannot be read, the
  read goes ahead with a warning.
- It allows paths outside the repo, and it guards only the checkout it was installed in.
- Hooks also run inside subagents, so a Slot skill you dispatch is checked the same way.

## Starting the Tester session

1. The Tester works in their own clone of the repo, never in a checkout where a DEV works: the
   read hook would also refuse the DEV's reads of the source there.
2. Once, in that clone, the Tester runs `continuum install claude-code --role tester`. It adds the
   skills and the read hook entry and keeps every other entry of `.claude/settings.local.json`.
   It never adds the DEV's edit hook, and never touches `.claude/settings.json`.
3. The Tester starts Claude Code in the repo root and asks, for example, "design tests for
   <feature>". If the hook entry is missing from `.claude/settings.local.json`, tell the Tester
   to run the install above, and go on without opening the source.

## Login and sandbox

Apply this triage when a plan's `fetch` or `push` fails, and when `gh pr view`, `gh pr create` or
`gh api user` fails. Fetch and push log in through `gh` as their credential helper, so the same
two causes apply to all of them. Tell the causes apart by the text:

- **`x509` or `OSStatus` in the output:** the assistant's safety box (the sandbox) is blocking
  the connection to GitHub. The message may say the token is invalid; it is not. Tell the
  Tester that the sandbox is blocking GitHub, and point them to "macOS sandbox note" below. Never
  tell them to log in again, and never edit settings yourself.
- **The text points to the login** (not logged in, the token is invalid without `x509`,
  authentication failed, could not read a username): ask the Tester to type `! gh auth login`
  and follow its prompts. Then run the failed command again; for a plan step, repeat the command
  that emitted the plan and run the new plan from the start.
- **Any other failure** (for example the remote cannot be reached, or a push is rejected):
  stop, say in one sentence what did not happen, and give the branch `tester/<feature>`.
- **Still failing after a login:** stop. The work is committed on `tester/<feature>` and not
  sent yet; say so.

The only `!` command you may suggest is `! gh auth login`.

## macOS sandbox note

This matters only on macOS, and only when the sandbox is turned on in Claude Code. With the
sandbox on, `gh` cannot check GitHub's certificate, because the sandbox blocks the macOS trust
service; `gh` then fails with `x509: OSStatus -26276`. The Tester adds one of these to their own
`.claude/settings.local.json`, in this order:

1. **Let only the `gh` commands the Workflow runs leave the sandbox, and ask each time:**

   ```json
   {
     "sandbox": {
       "excludedCommands": ["gh api user *", "gh pr view *", "gh pr create *"]
     },
     "permissions": {
       "ask": ["Bash(gh api user *)", "Bash(gh pr view *)", "Bash(gh pr create *)"]
     }
   }
   ```

   A command stays sandboxed if it is chained, redirected or wrapped, which is one more reason
   to run each command bare.

2. **Only if option 1 does not work, or on a network with a TLS-inspecting proxy:**

   ```json
   { "sandbox": { "enableWeakerNetworkIsolation": true } }
   ```

   Trade-off: this opens the macOS trust service to every sandboxed command, a possible path for
   data to leave the computer.

The evidence for this note is from macOS only, from the BA Workflow's local test. Linux, Windows
and setups that log `gh` in with `GH_TOKEN` are untested.
