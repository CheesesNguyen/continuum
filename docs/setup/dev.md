# Setting up the DEV Workflow and the merge check

**For:** the DEV who installs Continuum on their machine, and the person who merges a DEV's pull request (a lead or a second DEV, never the DEV's agent).
**Decision behind it:** [ADR-0009](../adr/0009-verify-trusts-only-the-base-branch-and-the-forge-the-cli-decides-gate-findings.md). **Formats and rule codes:** [formats.md](../formats.md), especially [DEV Workflow](../formats.md#dev-workflow) and [Known limits of the DEV Workflow](../formats.md#known-limits-of-the-dev-workflow).

Phase 5 supports **Claude Code** for the DEV Workflow. Kiro gets the DEV skills and a same-session fallback for the reviewer, with no hook; that text has not been run in Kiro yet. Codex and Antigravity come later.

## 1. Install for a DEV

**Setting up a repo for the first time:** `init` runs once per repo, at the repo root, before any `install`. Without it `install` refuses.

```sh
continuum init --language vi    # or --language en: the language Contracts are written in
```

A repo that already has `.continuum/config.yaml` is set up: do not run `init` again.

From the repo root, with `continuum` on your `PATH`:

```sh
continuum install claude-code --role dev
```

Without `--role dev` you get the BA skills and the DEV skills (`continuum-dev`, `continuum-plan`, `continuum-implement`) but no reviewer agent and no hook. With `--role dev` it also writes:

- `.claude/agents/continuum-gate-reviewer.md`: the read-only subagent that reviews each phase in a fresh context. Its `tools` line is `Read, Grep, Glob`. If you edit that file, a later install refuses to replace it (`install/user-content`).
- One PreToolUse hook in **`.claude/settings.local.json`** (matcher `Edit|Write|MultiEdit|NotebookEdit`, command `continuum hook pre-edit --host claude-code`). The file is personal and is not committed, so only DEV machines block edits of Tester tests, and a Tester's machine does not. The command adds only its own entry: your other hooks and settings stay as they are, and a second run changes nothing. A file that is not valid JSON, or is a symlink, is refused and nothing is written. `.claude/settings.json` is never touched.

The command only writes files; it makes no network call. For Kiro, `continuum install kiro` installs the same skills and the Kiro host text; there is no `--role` option there.

Then add the DEV keys you want to `.continuum/config.yaml` (see [Config](../formats.md#config)). The ones that matter most:

```yaml
dev:
  testerTests:
    dir: tests/continuum/
    testers: [minh-le]
  exemptPaths: [docs/]
```

`testers` are the GitHub logins of the Testers who may change the protected folder. **Change `dev` config in its own pull request**, merged first: `verify` reads it from the base branch, and a code pull request that loosens it fails `verify/gate-loosened`.

## 2. What the DEV does

In Claude Code, in the repo, say "implement `<feature>`" or type `/continuum-dev <feature>`. The skill:

1. runs `continuum dev start <feature>` and carries out the sync plan (merging the base branch into `dev/<feature>`);
2. has the Plan skill split the work into phases and records the plan (`continuum dev plan`), which the CLI refuses unless every AC is covered;
3. per phase, implements, runs the Tester tests, has the fresh-context reviewer judge the phase and records the result (`continuum gate record`). A pass moves on with no question to you;
4. stops only on an Escalation, a refusal it cannot fix, or `finish`, where it pushes, runs an advisory `continuum verify`, opens the pull request and prints the merger's commands from section 3.

Start once the BA's pull request is merged to the base branch: the skill takes the Contract Version from there, and `ba/<feature>` is never merged into your branch.

When it stops on an Escalation, tell the BA; the BA answers in their own host (see [the formats reference](../formats.md#escalation-round-trip)). After the BA's pull request is merged to the base branch, run the skill again: it resumes at the same phase.

## 3. The merger's commands (CI is off)

GitHub Actions is off, so nothing runs `continuum verify` on a pull request by itself. **Without CI, the merge is only as safe as the person who merges.** The merger runs these commands on their own machine, in a checkout of the pull request head (`git switch --detach origin/dev/<feature>`, which `verify` reads only as data), and merges only on exit 0:

```sh
git fetch origin
git worktree add --detach ../continuum-base origin/HEAD
git diff --no-renames --name-status origin/HEAD...origin/dev/<feature> > /tmp/changed.txt
continuum verify --base-dir ../continuum-base \
  --trusted-config ../continuum-base/.continuum/config.yaml \
  --changed-files /tmp/changed.txt --branch dev/<feature> --pr-author <login of the pull request author>
```

- **Run it from the repo root**, where the head is checked out. The base worktree is the trusted side: its `.continuum/config.yaml` gives the Tester list, the exempt paths and the extra Gates. The head is data.
- **`--pr-author`** is the author's GitHub login as shown on the pull request, not the git author name in a commit.
- **`--no-renames` matters.** A file moved into the Tester folder then shows both paths.
- A real symlink at the base directory or under either tree's `.continuum/` stops `verify` with exit 2. Use the real path of the worktree.
- Each failing rule prints a code and how to fix it; the codes are in [Rule codes](../formats.md#verify-the-pull-request-check-phase-5). Remove the worktree afterwards with `git worktree remove ../continuum-base`.
- **The Tester tests are not run by `verify`.** The merger runs the repo's Tester test command themselves before merging. It runs the pull request's own code, so run it **after** `verify` has reported, never before.
- **Before a hand merge, run the Tester tests** with the repo's own test command, after `verify`, so tests the Tester merged since your last Phase Gate also run. Tester pull requests follow [setup/tester.md](tester.md).
- **A Contract-only pull request** (for example the BA's answer to an Escalation) follows the Phase 4 rule: the DEV runs `continuum ready --evidence --trusted-config` before merging by hand (see [Setting up Confluence and Jira](atlassian.md)). A Decision-only pull request with no new Contract Version passes that check on the unchanged Ready version.

## 4. The CI template

`templates/ci/github/continuum-verify.yml` runs the same command with the same inputs, taken from the base SHA and from GitHub's own facts. **It is not active**: it ships as a template, and Actions is off for this project by choice. To use it later:

1. Copy it to `.github/workflows/continuum-verify.yml` and merge it to the default branch first.
2. Set the repository variables `CONTINUUM_BINARY_URL` and `CONTINUUM_BINARY_SHA256` (the Linux x64 binary and its SHA-256), and `CONTINUUM_TESTER_TEST_COMMAND` (set by an administrator; unset means the Tester tests are skipped with a warning).
3. Require the status check **`continuum/verify`** in branch protection.

The job holds no secrets and a read-only token. It uses `pull_request`, never `pull_request_target`, and passes the branch, the author and the test command through `env:`.

### The `.github/**` ruleset

On `pull_request`, GitHub runs the workflow file **of the pull request itself**, so a pull request that edits the template runs its edited copy, which can skip the check. `verify/ci-changed` refuses such a pull request only when an unedited copy runs, and CODEOWNERS does not stop that run. Block it with a **push ruleset** that refuses `.github/**` changes from the DEVs' accounts and their agents' tokens, so only a lead changes CI. The same advice applies to the Phase 4 handoff template.

## 5. Known limits

Listed in full in [Known limits of the DEV Workflow](../formats.md#known-limits-of-the-dev-workflow). The ones you will meet first:

- With `dev.planApproval` or `dev.extraChecks` set, `verify` reports `verify/gate-missing` until a command can record those results. Both are off by default. Do not hand-edit `state/dev.yaml`.
- The reviewer is a model: an agent can submit empty findings, and the CLI cannot judge meaning.
- Deleting an Escalation file in the head hides it from `verify`; a symlink in the head into the Tester folder is not seen by `verify` (the hook still blocks an edit through it).
- Nothing here is proven live until [the manual check](../validation/phase5-manual-check.md) is run, with [its script](../ba-test/kiem-tra-dev.md).
- Confluence and Jira follow Phase 4: Data Center first, Cloud later.
