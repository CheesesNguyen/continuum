# Carrying out git plans

The CLI never runs git. Where git work is needed, `continuum start`, `continuum step … update`
and `continuum publish` emit a plan, and you carry it out. A plan limits what an honest agent
does; it enforces nothing, so follow it exactly. You never run a git command that no plan
lists.

## The plans

- **No remote: no plan.** When the repo has no `origin` remote, `start` and `step … update`
  emit no sync plan. They write at once and return `data.syncSkipped: "no-remote"`. Tell the BA
  in one sentence that you are working locally, with nothing to sync, and carry on. A publish
  plan in such a repo stops at `push`; explain that the edits are recorded on this computer
  only.
- **Sync plan**, in `data.sync` (`kind: sync`), from `continuum start <feature> --json` when no
  BA state exists yet, and from `continuum step <feature> update --json`. The command wrote
  nothing. Run the plan, then repeat the same command with `--synced`, which writes. Steps:
  `fetch`, `branch` (with `ifFails`), `merge`.
- **Publish plan**, in `data.plan` (`kind: publish`), from `continuum publish <feature> --json`,
  also when the draft was unchanged (`data.unchanged: true`), so a failed push can be retried.
  Steps: `branch` (with `ifFails`), `stage`, `commit` (with `skipIf`), `push`, `auth`, `pr`
  (with `ifFails`). It also has `files`, the only files staged, all under `.continuum/`, and
  `messageFiles`.
- **Merge plans**, in `data.plan`, from `start` or `step … update` when they refuse with
  `sync/merge-in-progress` (exit 3) because a merge is unfinished:
  - `data.abortPlan` is always a `merge-abort` plan; its one step, `abort`, cancels the merge.
    `data.plan` is that same plan while `data.conflicts` is not empty. Run it only when the BA
    gives up, or when told below.
  - `kind: merge-finish` once `data.conflicts` is empty. Steps: `stage` (the feature's files,
    listed by the CLI) and `commit`. Run it, then repeat the command with `--synced`.
- Any other refusal (exit 2 or 3) has no plan. Explain the error and stop.

Each step is `{ id, argv, skipIf?, ifFails? }`.

## Rules

1. **Never interpolate plan text into a command.** Never build a command from `messageFiles`
   text, a title, a file name from `data.conflicts` or any other field. The only commands you
   run are the `argv`, `skipIf` and `ifFails` arrays, element by element, in the order given.
2. **Check the characters first.** Every element must match `^[A-Za-z0-9._/@:=-]+$`, with one
   exception: the exact element `credential.helper=!gh auth git-credential`. If any other
   element fails, stop and report it; run no step.
3. **Type each element as one word.** No element except the exception needs quoting. Write the
   exception in single quotes: `'credential.helper=!gh auth git-credential'`. Add nothing: no
   `&&`, `;`, `|`, redirection, `cd`, `$(…)` or environment variable.
4. **Never write the message files.** The CLI has already written every `messageFiles` entry
   (`written: true`) at its `path`, inside the git dir (for example `.git/continuum/pr-body.md`),
   and the steps read them from there. Do not create, edit or open those files. The only files
   you write in `.continuum/.work/` are a Decision draft and the review inputs (`review-plans.md`). If a command refuses with
   `plan/unsafe-path`, see the failure section below.
5. **One command per call**, run from the repo root.
6. **Never** add `-u`, `--force`, `--no-verify` or any other option, never run a git or gh
   command that is not in a plan, and never ask the BA to run one.

## Running a plan

1. Check the characters (rule 2).
2. Publish plan only: run the step with `id: auth` (`gh auth status`) first. If it fails, see "Login and sandbox" and stop.
3. For each step in order:
   1. If it has `skipIf`, run it. Exit 0 means skip this step and go on.
   2. Run `argv`.
   3. If `argv` failed and the step has `ifFails`, run `ifFails` once.
   4. If the step still failed, stop.
4. On success:
   - Sync plan: repeat the command with `--synced`.
   - Merge-finish plan: repeat the command that refused, with `--synced`, because the sync is
     now complete. It gives its usual result.
   - Publish plan: give the BA the pull request URL. It is the output of the `pr` step's `argv`
     or, when `argv` failed, the `url` its `ifFails` printed, but only if that output's `state`
     is `OPEN`; the new commits are then on that open pull request. Any other state (`CLOSED`,
     `MERGED`) means the pull request could not be opened: treat the step as failed, explain it
     in business terms, and never give the BA an old pull request's URL.

The `auth` step comes up again in the plan's own order; running it twice is harmless.

## Explaining a failure in business terms

Stop at the first failure. Tell the BA in one or two sentences, in the configured language,
what did not happen and what it means for their work. Show raw git output only if the BA asks.

**Never hand a failing step to the BA (D31).** When any plan step fails, never ask the BA to run
that command, or any other git or gh command, in this session or in their own terminal, inside
or outside the sandbox. A sandbox failure is not a reason to move the command elsewhere. Do
this instead, every time:

1. Explain it in business terms, with the table below.
2. Triage it: `x509` or `OSStatus` in the output means the sandbox (see "Login and sandbox"); a
   login failure means offer `! gh auth login`, the only `!` command you may ever suggest;
   anything else means stop and hand it to a DEV, with the branch name `ba/<feature>`.
3. Leave the work in the working folder. Never undo, delete or move the BA's edits.

Wrong: telling the BA the `branch` step failed inside the sandbox and asking them to run a git
command to create the branch themselves, in a terminal, then report back.

Right: "I could not open your working copy for this requirement, so nothing changed. Your edits
are safe in the folder. A DEV needs to look at this." Then give the branch name, for example
ba/room-booking in plain text, outside the quoted sentence.

| What failed                | Say, in substance                                                         |
| -------------------------- | ------------------------------------------------------------------------- |
| `fetch`                    | First apply "Login and sandbox"; otherwise: "I could not get the team's latest copy from GitHub, so nothing changed." |
| `branch` and its `ifFails` | "I could not open your working copy for this requirement."                |
| `merge` with a conflict    | Use "Merge conflicts" below.                                              |
| `commit`                   | "Your edits are saved in the folder but could not be recorded."           |
| `push`                     | "Your edits are recorded on this computer but not sent to GitHub yet."    |
| `pr`                       | "Your edits are on GitHub, but the pull request could not be opened."     |

In every case the Contract edits stay in the working folder. Nothing is lost.

**`plan/unsafe-path` from `start`, `step`, `publish` or `decision add`:** a working file
Continuum uses is a link, a folder or tracked by git, either in `.continuum/.work/` or in the
git dir's `continuum/` folder (for `publish`, the message files), so the CLI refused and wrote
nothing. Tell the BA, in substance: "A working file Continuum uses is set up in a way that is
not safe, so I stopped. Your edits are safe in the folder. A DEV must clean up the folder named
in the message." Then stop. The DEV removes the link, or takes the tracked file out of git; never
ask the BA to do either, never delete, move or replace anything in either folder yourself, and
never run a git command for it.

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
  table above, stop, and hand it to a DEV. Never ask the BA to fetch it themselves.
- **Still failing after a login:** stop. Tell the BA the Contract edits are saved in the
  working folder but not sent yet, and give them the branch name `ba/<feature>` to pass to a
  DEV.

## Merge conflicts

A sync plan's `merge` step can stop on a conflict when someone edited the same Contract item on
the team's main line. You never resolve it with git; the CLI gives you the plans. Every hand-over
to a DEV below follows "Never hand a failing step to the BA": never ask the BA to merge, abort or
run any git command themselves.

1. Repeat the command that emitted the sync plan, with `--json`. It refuses with
   `sync/merge-in-progress` (exit 3). `data.conflicts` lists the feature's files that still hold
   conflict markers; `data.plan` is a `merge-abort` plan.
2. If `data.outsideFeature` is true, never edit any listed file: tell the BA that files
   outside this feature are in conflict and someone with git access, a DEV, must finish the
   merge, offer to carry out `data.abortPlan`, and stop. Resolve only
   `.continuum/config.yaml` and `contract.yaml` yourself. If `data.conflicts` lists
   any other file (a state, version or Decision file), never edit it: carry out
   `data.abortPlan`, tell the BA a DEV must finish this merge, and stop.
3. Read each listed file. Each conflict sits between a line starting `<<<<<<<` and one starting
   `>>>>>>>`, split by `=======`: the first half is the BA's copy, the second the team's copy.
   Find the item each conflict belongs to, the nearest `id:` above it, such as `REQ-002.AC-01`
   or `MSG-003`. The CLI cannot read a file that still holds markers, so take both values from
   the markers themselves.
4. Explain each conflict to the BA by item ID and both values, one at a time, and ask with a
   `[C<n>]` block (see `language.md`):

   ```text
   [C1]
   Question: REQ-002.AC-01, the cancel deadline: your copy says 1 hour before the meeting; the team's copy says 2 hours. Which holds?
   Recommended: 2 hours, the team's copy.
   Reason: It is the newer published decision on the main line.
   ```

5. Write the chosen value with the edit tool and remove every marker line. Keep the provenance
   the chosen side had.
6. Repeat the command. While `data.conflicts` is not empty, go back to step 3.
7. When `data.plan` is a `merge-finish` plan, carry it out (stage, then commit), then repeat the
   command once more, with `--synced` because the sync is now complete. It now gives its usual
   result: run `continuum check <feature> --json` and continue. If a merge-finish step fails,
   carry out `data.abortPlan` from the same output, tell the BA that someone with git access, a
   DEV, must finish the merge, and stop.
8. **If the BA wants to give up** at any point, carry out `data.abortPlan` from the latest
   output. Tell the BA their copy is back as it was before the sync, and that the team's edits
   are not in it yet.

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
type, with the exception element in single quotes as rule 3 says. Fetch is deliberately left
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
