# Setting up the Tester Workflow

**For:** the Tester who installs Continuum on their machine, and the person who merges the Tester's pull request (a lead or a DEV, never the Tester's agent).
**Decision behind it:** [ADR-0010](../adr/0010-the-tester-designs-from-the-contract-alone.md). **Formats and rule codes:** [formats.md](../formats.md), especially [Tester Workflow](../formats.md#tester-workflow) and [Known limits of the Tester Workflow](../formats.md#known-limits-of-the-tester-workflow).

Phase 6 supports **Claude Code** for the Tester Workflow. Kiro gets the Tester skills and host text with no read hook; that text has not been run in Kiro yet. Codex and Antigravity come later.

## 1. Install for a Tester

Use **your own clone** of the repo, never a checkout where a DEV works: the read hook also refuses a DEV's reads of the source.

A repo that already has `.continuum/config.yaml` is set up: do not run `init`. Only when the repo is being set up for the first time, run `continuum init --language vi` (or `--language en`) once at the repo root, before `install`.

From the repo root, with `continuum` on your `PATH`:

```sh
continuum install claude-code --role tester
```

It writes the Tester skills (`continuum-tester`, `continuum-test-design`, `continuum-test-automate`) with the BA and DEV ones, and one PreToolUse hook in **`.claude/settings.local.json`**: matcher `Read|Grep|Glob|NotebookRead`, command `continuum hook pre-read --host claude-code`. The hook refuses a read outside `.continuum/`, the Tester tests folder, the installed skills in `.claude/skills/` and the files at the top of the repo. It never adds the DEV edit hook. Other entries stay, a second run changes nothing, and a file that is not valid JSON, or is a symlink, is refused. `.claude/settings.json` is never touched.

**The hook is early feedback only.** It does not see `Bash`, it fails open on input it cannot read, and the CLI cannot prove what the agent read. Keep to the rule: never open the source.

Your GitHub login must be in `dev.testerTests.testers` of `.continuum/config.yaml` on the base branch (see [dev.md](dev.md)); `verify` checks it against the pull request author.

## 2. What the Tester does

In Claude Code, in your clone, say "design tests for `<feature>`" or type `/continuum-tester <feature>`. The skill:

1. runs `continuum tester start <feature>` and carries out the sync plan (branch `tester/<feature>` from the base branch);
2. designs the Test Spec from the Contract Version and its Decisions, and records it with `continuum tester spec` once every AC has a case;
3. writes the automated tests in the Tester folder, each test name holding its `TC-` ID, and checks them (`tester spec --check-tests`);
4. opens the **Tester pull request** from `tester/<feature>`;
5. when the DEV pull request on `dev/<feature>` is `OPEN`, runs the cases against it, asks you for manual steps and for any classification it is unsure of, and records the run with `continuum tester results`. Failed cases become Defects: `code-fault` to the DEV, `requirement-gap` to the BA, `wrong-test` to you.

Start once the BA's pull request is merged to the base branch: the skill takes the Contract Version from there, and `ba/<feature>` is never merged into your branch.

## 3. The merger's commands for a Tester pull request (CI is off)

Without CI, nothing runs `continuum verify` by itself. On their own machine, in a checkout of the pull request head (`git switch --detach origin/tester/<feature>`), the merger runs:

```sh
git fetch origin
git worktree add --detach ../continuum-base origin/HEAD
git diff --no-renames --name-status origin/HEAD...origin/tester/<feature> > /tmp/changed.txt
continuum verify --base-dir ../continuum-base \
  --trusted-config ../continuum-base/.continuum/config.yaml \
  --changed-files /tmp/changed.txt --branch tester/<feature> --pr-author <login of the pull request author>
```

Merge only on exit 0. `--branch tester/<feature>` runs `verify/tester-scope` and `verify/test-spec-not-ready` instead of the DEV rules. Run the repo's Tester test command by hand **after** `verify` has reported: it runs the pull request's own code. Remove the worktree with `git worktree remove ../continuum-base`.

A DEV pull request is merged the same way ([dev.md](dev.md) section 3). It fails `verify/defect-open` while a `code-fault` or `requirement-gap` Defect is open on the base branch; the Tester's later passing run closes it.

## 4. Known limits

See [Known limits of the Tester Workflow](../formats.md#known-limits-of-the-tester-workflow). Nothing here is proven live until [the manual check](../validation/phase6-manual-check.md) is run with [its script](../ba-test/kiem-tra-tester.md).
