# Host: Claude Code

What differs by host for the DEV Workflow: how to start the fresh-context reviewer, what guards
the Tester tests folder here, and what a login or sandbox failure looks like. Everything else is
the same on every host.

## Fresh-context reviewer

`continuum install claude-code --role dev` installs a subagent named `continuum-gate-reviewer`
in the project's agents folder. Its tools are `Read, Grep, Glob` only, so it cannot edit a file
or run a command, and it starts with a fresh context: it sees none of this conversation.

1. Delegate to the `continuum-gate-reviewer` subagent by that exact name. Never use a fork or
   any agent that inherits this conversation, and never review the phase yourself.
2. The task message holds two things only: the instructions in
   [gate-review.md](gate-review.md) and the gate brief, unchanged. Add nothing about the phase,
   your code or what you expect it to find.
3. Copy the YAML findings it returns into the findings file as [steps.md](steps.md) says.

If the subagent is missing (the DEV installed without `--role dev`), stop and tell the DEV to
run `continuum install claude-code --role dev`. Never review the phase in this conversation
instead.

## The Tester tests guard

The same install adds one hook to the DEV's `.claude/settings.local.json`. Before every Edit,
Write, MultiEdit or NotebookEdit it runs `continuum hook pre-edit --host claude-code`, which
blocks an edit inside the Tester tests folder.

- A blocked edit is the guard working. Never retry it another way: not with a shell command, a
  symlink, another path spelling or a subagent. Make it a finding at the Gate instead.
- The hook does not see shell writes. That is no permission: the rule in SKILL.md still holds,
  and `continuum verify` fails a pull request that changes the folder.
- Never edit any settings file to remove, change or get past the hook.

## Login and sandbox

Apply this triage when a plan's `fetch` or `push` fails, and when `gh api user`, `gh pr create`
or `gh pr view` fails at Finish. Fetch and push log in through `gh` as their credential helper,
so the same two causes apply to all of them. Tell the causes apart by the text:

- **`x509` or `OSStatus` in the output:** the assistant's safety box (the sandbox) is blocking
  the connection to GitHub. The message may say the token is invalid; it is not. Tell the DEV
  that the sandbox is blocking GitHub, and point them to "macOS sandbox note" below. Never tell
  them to log in again, and never edit settings yourself.
- **The text points to the login** (not logged in, the token is invalid without `x509`,
  authentication failed, could not read a username): ask the DEV to type `! gh auth login` and
  follow its prompts. Then run the failed command again; for a plan step, repeat the command
  that emitted the plan and run the new plan from the start.
- **Any other failure** (for example the remote cannot be reached, or a push is rejected):
  stop, say in one sentence what did not happen, and give the branch `dev/<feature>`.
- **Still failing after a login:** stop. The work is committed on `dev/<feature>` and not sent
  yet; say so.

The only `!` command you may suggest is `! gh auth login`.

## macOS sandbox note

This matters only on macOS, and only when the sandbox is turned on in Claude Code. With the
sandbox on, `gh` cannot check GitHub's certificate, because the sandbox blocks the macOS trust
service; `gh` then fails with `x509: OSStatus -26276`. The DEV adds one of these to their own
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
