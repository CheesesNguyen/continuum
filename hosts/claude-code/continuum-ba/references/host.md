# Host: Claude Code

What differs by host: how the BA logs in, which permission rules to suggest, and what a failure
of the assistant's safety box (the sandbox) looks like. Everything else is the same on every host.

## Rules

- **The only `!` command you may suggest is `! gh auth login`.**
- When a plan step fails, never hand it to the BA. The one exception is `! gh auth login` for a
  login failure (below).
- Triage it: `x509` or `OSStatus` in the output points to the sandbox note; a login failure gets
  `! gh auth login`.

**When `gh auth status` or a sync plan's `fetch` fails** (the same triage for both):

- The output mentions `x509` or `OSStatus`: the assistant's safety box (the sandbox) is
  blocking the connection to GitHub; the login is fine. Tell the BA that, and point them to
  the macOS note below. Never tell them to log in again, and never edit settings yourself.
- The output points to the login (not logged in, authentication failed, no username): offer
  `! gh auth login`, then repeat the command that emitted the plan and run the new plan.
- Still failing: stop. Tell the BA the Contract edits are saved in the working folder but not
  sent yet, and give the branch name `ba/<feature>` for a DEV.

## Login and sandbox

Apply this triage when the publish plan's `auth` step (`gh auth status`) fails, and when a sync
plan's `fetch` fails. Fetch logs in through `gh` as well, so the same two causes apply; the sync
plan has no `auth` step of its own, and you never run `gh auth status` outside a plan. Tell the
causes apart by the text:

- **`x509` or `OSStatus` in the output:** the assistant's safety box (the sandbox) is blocking
  the connection to GitHub. The message may say the token is invalid; it is not. Tell the BA
  that the safety box is blocking GitHub and that they or their DEV must add one setting, and
  point to "macOS sandbox note" below. Never tell them to log in again, and never edit settings
  yourself.
- **The text points to the login** (not logged in, the token is invalid without `x509`,
  authentication failed, could not read a username): the login is missing or expired. Ask the
  BA to type `! gh auth login` and follow its prompts. This is the only `!` command you may ever
  suggest. Then repeat the command that emitted the plan and run the new plan from the start.
- **Any other `fetch` failure** (for example the remote cannot be reached): explain it with the
  table in [git-plans.md](git-plans.md), stop, and hand it to a DEV. Never ask the BA to fetch it themselves.
- **Still failing after a login:** stop. Tell the BA the Contract edits are saved in the
  working folder but not sent yet, and give them the branch name `ba/<feature>` to pass to a
  DEV.

## Suggested permission rules (D29)

Neither `continuum install claude-code` nor any skill writes settings. A BA or DEV who wants
fewer permission prompts can add rules like these to their own `.claude/settings.local.json`.
They allow the CLI and ask before anything leaves the computer:

```json
{
  "permissions": {
    "allow": ["Bash(continuum *)"],
    "ask": [
      "Bash(git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push *)",
      "Bash(gh pr create *)"
    ]
  }
}
```

The push rule names the full prefix: the plan's push command starts with the credential-helper
options, so a plain `git push *` rule would not match it. It matches only the exact text you
type, with the exception element in single quotes as rule 3 in [git-plans.md](git-plans.md) says. Fetch is deliberately left
unprompted: it only reads. Clicking a permission prompt is not typing a command.

## macOS sandbox note

This matters only on macOS, and only when the sandbox is turned on in Claude Code. With the
sandbox on, `gh` cannot check GitHub's certificate, because the sandbox blocks the macOS trust
service; `gh auth status` then fails with `x509: OSStatus -26276`. Push worked in the local
test, because the plan uses `gh` only as its credential helper; fetch uses the same helper and
was not tested under the sandbox, so it gets the same triage.

Two options, both added by the BA or DEV to their own `.claude/settings.local.json`, in this
order:

1. **Let only the three `gh` commands run outside the sandbox, and ask each time:**

   ```json
   {
     "sandbox": {
       "excludedCommands": ["gh auth status", "gh pr view *", "gh pr create *"]
     },
     "permissions": {
       "ask": ["Bash(gh auth status)", "Bash(gh pr view *)", "Bash(gh pr create *)"]
     }
   }
   ```

   A command stays sandboxed if it is chained, redirected or wrapped, which is one more reason
   to run each plan step as a bare command.

2. **Only if option 1 does not work, or on a network with a TLS-inspecting proxy:**

   ```json
   { "sandbox": { "enableWeakerNetworkIsolation": true } }
   ```

   Trade-off: this opens the macOS trust service to every sandboxed command, a possible path for
   data to leave the computer.

The local evidence for this note is from macOS only. Linux, Windows and setups that log `gh` in
with `GH_TOKEN` are untested.
