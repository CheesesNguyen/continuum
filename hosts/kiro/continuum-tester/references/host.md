# Host: Kiro

What differs by host for the Tester Workflow: what keeps you out of the source here, how the
Tester starts a session, and what to do when a login fails or a command is blocked. Everything
else is the same on every host.

<!-- Written without a live Kiro run: the whole Tester Workflow on Kiro waits for the manual
script. -->

## No read hook

There is no hook on this host: nothing refuses a read of the source before it happens. The rule
in SKILL.md is the only guard. Read only `.continuum/`, the Tester tests folder and the files at
the top of the repo, and never open, search or list a source folder, by any tool, shell
included. If you need something from the code (a locator, an entry point), raise an Escalation
to the DEV as [steps.md](steps.md) says.

Nothing in Continuum can tell afterwards what you read, so this rule rests on you alone here.

## Starting the Tester session

1. The Tester works in their own clone of the repo, never in a checkout where a DEV works.
2. Once, in that clone, the Tester runs `continuum install kiro`. It adds the skills; it adds no
   hook and no permission file.
3. The Tester opens the repo in Kiro and asks, for example, "design tests for <feature>".

## Login

Apply this triage when a plan's `fetch` or `push` fails, and when `gh pr view`, `gh pr create` or
`gh api user` fails. Fetch and push log in through `gh` as their credential helper.

- **The text points to the login** (not logged in, the token is invalid, authentication failed,
  could not read a username): ask the Tester to type `gh auth login` in Kiro's terminal and
  follow its prompts. Then run the failed command again; for a plan step, repeat the command
  that emitted the plan and run the new plan from the start.
- **Kiro blocked the command** (it could not check it against the permission rules, or a rule
  denies it): never change the command to get past the check. Stop and tell the Tester which
  command was blocked.
- **Any other failure** (for example the remote cannot be reached, or a push is rejected):
  stop, say in one sentence what did not happen, and give the branch `tester/<feature>`.
- **Still failing after a login:** stop. The work is committed on `tester/<feature>` and not
  sent yet; say so.

The only command you may ask the Tester to type is `gh auth login`.
