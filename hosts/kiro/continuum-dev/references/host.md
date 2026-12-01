# Host: Kiro

What differs by host for the DEV Workflow: how to start the fresh-context reviewer, what guards
the Tester tests folder here, and what to do when a login fails or a command is blocked.
Everything else is the same on every host.

<!-- Written without a live Kiro run: the fallback review and the login lines wait for the
manual script. -->

## Fresh-context reviewer

`continuum install kiro` installs no reviewer agent, so the review is a fallback: a fresh
reading in the same session. It is weaker than a separate reviewer, because you wrote the code
you now review.

1. Set the phase aside: do not reuse what you remember of the code, the plan or your reasons.
2. Read the instructions in [gate-review.md](gate-review.md), then the gate brief, unchanged,
   then each changed file from disk with read-only tools. Change nothing while you review: no
   file edit, no command other than reading.
3. Write the findings exactly as gate-review.md asks, and copy them into the findings file as
   [steps.md](steps.md) says. When in doubt whether a finding is serious, follow gate-review.md;
   never lower one because you wrote the code.

## The Tester tests guard

There is no hook on this host: nothing blocks an edit inside the Tester tests folder before it
happens. The rule in SKILL.md is the only guard while you work, and `continuum verify` fails a
pull request that changes the folder. Never write there, by any tool.

## Login

Apply this triage when a plan's `fetch` or `push` fails, and when `gh api user`, `gh pr create`
or `gh pr view` fails at Finish. Fetch and push log in through `gh` as their credential helper.

- **The text points to the login** (not logged in, the token is invalid, authentication failed,
  could not read a username): ask the DEV to type `gh auth login` in Kiro's terminal and follow
  its prompts. Then run the failed command again; for a plan step, repeat the command that
  emitted the plan and run the new plan from the start.
- **Kiro blocked the command** (it could not check it against the permission rules, or a rule
  denies it): never change the command to get past the check. Stop and tell the DEV which
  command was blocked.
- **Any other failure** (for example the remote cannot be reached, or a push is rejected):
  stop, say in one sentence what did not happen, and give the branch `dev/<feature>`.
- **Still failing after a login:** stop. The work is committed on `dev/<feature>` and not sent
  yet; say so.

The only command you may ask the DEV to type is `gh auth login`.
