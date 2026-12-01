# Host: Kiro

What differs by host: how the BA logs in, which permission rules to suggest, and what to do when
a command is blocked. Everything else is the same on every host.

<!-- Written from Kiro's Permissions page (fetched 2026-12-01; link in the Phase 3 plan).
Not yet run in Kiro: the login line (K-R6) and the push rule's match (K-R5) wait for the
manual script, part A. -->

## Rules

- **The only command you may ask the BA to type is `gh auth login`**, in Kiro's terminal, for a
  login failure (below). Never ask the BA to type any other command.
- When a plan step fails, never hand it to the BA. The one exception is `gh auth login` for a
  login failure.
- Triage it: a login failure gets `gh auth login`; anything else means stop and hand it to a DEV
  with the branch name `ba/<feature>`.

## Login

Apply this triage when the publish plan's `auth` step (`gh auth status`) fails, and when a sync
plan's `fetch` fails. Fetch logs in through `gh` as well. You never run `gh auth status` outside
a plan.

- **The text points to the login** (not logged in, the token is invalid, authentication failed,
  could not read a username): the login is missing or expired. Ask the BA to type
  `gh auth login` in Kiro's terminal and follow its prompts. Then repeat the command that
  emitted the plan and run the new plan from the start.
- **Kiro blocked the command** (it could not check it against the permission rules, or a rule
  denies it): never change the command to get past the check. Stop and hand it to a DEV, with
  the branch name `ba/<feature>`.
- **Any other failure** (for example the remote cannot be reached): explain it with the table in
  [git-plans.md](git-plans.md), stop, and hand it to a DEV. Never ask the BA to fetch it
  themselves.
- **Still failing after a login:** stop. Tell the BA the Contract edits are saved in the
  working folder but not sent yet, and give them the branch name `ba/<feature>` to pass to a
  DEV.

## Suggested permission rules (D29)

Neither `continuum install kiro` nor any skill writes permission rules; Kiro keeps them outside
the repository. A BA or DEV who wants fewer prompts can add rules like these to their own
`~/.kiro/settings/permissions.yaml`. They allow the CLI and ask before anything leaves the
computer:

```yaml
rules:
  - capability: shell
    match: ["continuum *"]
    effect: allow
  - capability: shell
    match:
      - "git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push *"
      - "gh pr create *"
    effect: ask
```

The push rule names the full prefix: the plan's push command starts with the credential-helper
options, so a plain `git push *` rule would not match it. Fetch is deliberately left unprompted:
it only reads. Approving a permission prompt is not typing a command.
