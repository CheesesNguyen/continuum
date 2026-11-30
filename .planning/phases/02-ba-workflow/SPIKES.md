# Phase 2 spikes (W0)

## (setup) continuum-sandbox

Created on 2026-11-30 (P2-01, D7, D20).

| Item            | Value                                                                    |
| --------------- | ------------------------------------------------------------------------ |
| URL             | https://github.com/CheesesNguyen/continuum-sandbox                       |
| Visibility      | private                                                                  |
| Default branch  | `main`                                                                   |
| Merge settings  | merge commit on; squash merge off; rebase merge off                      |
| Actions         | off (the `actions/permissions` endpoint returns `enabled: false`)        |
| Initial content | `README.md` only                                                         |
| `origin/HEAD`   | set: `git symbolic-ref refs/remotes/origin/HEAD` gives `refs/remotes/origin/main` |

Commands (credentials passed per command, global git config untouched):

```sh
gh repo create <owner>/continuum-sandbox --private --add-readme --description "Continuum sandbox for BA Workflow tests"
gh api -X PUT   repos/<owner>/continuum-sandbox/actions/permissions -F enabled=false
gh api -X PATCH repos/<owner>/continuum-sandbox -F allow_squash_merge=false -F allow_rebase_merge=false -F allow_merge_commit=true
git -c credential.helper= -c credential.helper='!gh auth git-credential' clone https://github.com/<owner>/continuum-sandbox.git
```

The PATCH response read `allow_merge_commit: true`, `allow_rebase_merge: false`, `allow_squash_merge: false`, `default_branch: "main"`, `private: true`.

After P2-02 and P2-05 the repo holds `README.md` plus the Spec Kit install (commit `677059b`, see (d)). Nothing from the private folder was copied in. Spike (a) left no branch and one closed PR (#1).

## (a) gh auth inside the Claude Code sandbox

Run on 2026-11-30 with Claude Code 2.1.332 on macOS arm64, `gh` logged in through the macOS Keychain. The account name, token and token scopes are redacted.

**Verdict: works with a caveat.** With the sandbox on, `gh` and HTTPS `git push` fail by default. The `gh` TLS check fails because the sandbox blocks the macOS trust service. One setting, `sandbox.enableWeakerNetworkIsolation: true`, fixes it. With that setting all three commands pass while `allowUnsandboxedCommands` stays `false`.

### Setup

A sandbox clone with this project `.claude/settings.json` (keys checked against https://code.claude.com/docs/en/sandboxing):

```json
{
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "network": { "allowedDomains": ["github.com", "api.github.com"] }
  }
}
```

`failIfUnavailable: true` makes the session exit when the sandbox cannot start, so a pass cannot come from a silently unsandboxed run. All sessions used the isolation recipe from (b): `env -i` with the login variables passed through, `--setting-sources project --strict-mcp-config --no-session-persistence`, `--allowedTools Bash`, `--output-format stream-json --verbose`. `--disable-slash-commands` was left out, as (b) advises. A headless session does start with the sandbox on, so the sandbox can be tested headless.

The prompt asked the agent to run, one command each and without workarounds: `gh auth status`; create a branch, commit a file and push it over HTTPS; `gh pr create`.

### Results

| Run | Settings                                           | `gh auth status`   | HTTPS `git push`                                              | `gh pr create`                                         |
| --- | -------------------------------------------------- | ------------------ | ------------------------------------------------------------- | ------------------------------------------------------ |
| 1   | as above                                           | exit 1, TLS error  | exit 128, `could not read Username`                           | exit 1, TLS error                                      |
| 2   | `{ "sandbox": { "enabled": false } }` (control)    | exit 0, logged in  | exit 128, `could not read Username` (plain `git push`)        | exit 1, `No commits between main and …` (nothing was pushed) |
| 3   | run 1 plus `excludedCommands: ["gh *"]`            | exit 1, TLS error  | pushed through the gh credential helper; `.git/config` write failed | exit 1, TLS error                                |
| 4   | run 1 plus `enableWeakerNetworkIsolation: true`    | exit 0, logged in  | pushed through the gh credential helper, exit 0               | exit 0, printed the PR URL                             |

Excerpts:

```text
run 1  gh auth status
  X Failed to log in to github.com account <redacted> (~/.config/gh/hosts.yml)
  - The token in ~/.config/gh/hosts.yml is invalid.
  - Error: Get "https://api.github.com/": tls: failed to verify certificate: x509: OSStatus -26276
run 1  git push -u origin <branch>
  fatal: could not read Username for 'https://github.com': Device not configured     (exit 128)
run 1  gh pr create ...
  Post "https://api.github.com/graphql": tls: failed to verify certificate: x509: OSStatus -26276
run 2  gh auth status   (sandbox off)
  ✓ Logged in to github.com account <redacted> ... Token: <redacted>  Token scopes: <redacted>
run 3  git push -u origin <branch>   (sandbox on, excludedCommands gh *)
  * [new branch] <branch> -> <branch>
  error: could not lock config file .git/config: Operation not permitted
  error: unable to write upstream branch configuration
run 4  gh pr create ...
  https://github.com/<owner>/continuum-sandbox/pull/1
```

### What the runs show

- **`gh` fails in the sandbox because of TLS, not the login.** The message blames the token ("token is invalid"), but the cause is `x509: OSStatus -26276`. Go's certificate check calls the macOS trust service, and the sandbox blocks it. The same token works with the sandbox off (run 2). A BA who reads "token is invalid" would be misled into logging in again.
- **Plain `git push` never works headless, with or without the sandbox.** The default credential helper on this machine is `osxkeychain` (system gitconfig). It gave no token in this session: `could not read Username … Device not configured` appears in run 1 and in the sandbox-off control (run 2). The fix is `git -c credential.helper= -c credential.helper='!gh auth git-credential' push …`, which makes `gh` the credential helper. That worked in runs 3 and 4.
- **`excludedCommands: ["gh *"]` did not help** (run 3). `gh` failed with the same TLS error. Not confirmed whether the pattern matched: the docs name `excludedCommands` as the intended fix, and say a call stays sandboxed if it has a redirect, a `cd` or `$(…)`, or if any command in a compound call does not match. The agent's command text in run 3 was not recorded. A re-spike with narrow patterns and bare commands is planned (see Changes to the plan).
- **`enableWeakerNetworkIsolation: true` fixes it** (run 4). `allowUnsandboxedCommands` stayed `false` and the allowlist stayed `github.com` and `api.github.com`. I did not test whether other hosts are still blocked with this setting on. I took the macOS TLS explanation from the setting's name and the error; I did not read the setting's own docs entry.
- **`git push -u` writes `.git/config`, which the sandbox denies** (run 3). The push succeeds, but the upstream is not recorded. Run 4 used `push origin <branch>` without `-u` and showed no error. The Workflow Skill's push step should leave `-u` out.
- **The exit code cannot tell the two failures apart.** `gh auth status` exits 1 both for the sandbox TLS block and for a real missing login. The Workflow Skill can tell them apart from the text: `x509` means the sandbox; anything else means the login.

### Not tested

- Linux or Windows hosts. The `OSStatus` error is macOS-specific.
- `gh` logged in with a token file or `GH_TOKEN` instead of the Keychain.
- An interactive session. Only headless runs were done.
- Narrow `excludedCommands` (`gh auth status`, `gh pr view *`, `gh pr create *`) called as bare commands, and `git fetch` under the sandbox. Both go to a short re-spike.
- Consent: `install` and skills never write settings (D29). `enableWeakerNetworkIsolation` weakens the sandbox for every sandboxed command (official docs: it "reduces security by opening a potential data exfiltration path through the trust service"), so it is only documented for a BA to add in their own `.claude/settings.local.json`.

### Cleanup

Inside the sandbox repo only: `gh pr close 1 --delete-branch` closed PR #1 and removed the remote branch. `git ls-remote --heads origin` then listed only `refs/heads/main`.

### Fallback the Workflow Skill offers the BA

1. **Documented options (nothing writes settings).** The problem exists only for a BA who has turned the sandbox on, on macOS; default Claude Code has no sandbox and run 2 shows `gh` works then. `git-plans.md` documents two options for the BA's own `.claude/settings.local.json`, in order: (1) narrow `excludedCommands` for `gh auth status`, `gh pr view *` and `gh pr create *`, with `ask` rules; (2) `enableWeakerNetworkIsolation: true`, with its trade-off stated in one sentence, for MITM-proxy networks or if (1) is shown not to work. Neither is written by `install` or a skill (D29). Note: the push through the credential helper worked in run 3 without the setting, so only the three `gh` subcommands need it, not git.
2. **Git plan steps** use `git -c credential.helper= -c credential.helper='!gh auth git-credential' push origin <branch>` (no `-u`), never a bare `git push`.
3. **If `gh auth status` fails with `x509` or `OSStatus`:** tell the BA, in business terms, that the safety box around the assistant is blocking the connection to GitHub and that one line must be added to the project settings. Do not tell them to log in again.
4. **If `gh auth status` fails with anything else:** the login is missing or expired. Offer `! gh auth login`, the one `!` command the Workflow may ask for, then check again.
5. **If both fail:** stop. Keep the Contract changes in the working folder, tell the BA the changes are saved but not yet sent, and give the DEV the branch name to push.

### Changes to the plan

- **P2-09 / P2-11 (git plans):** drop `-u` from the push `argv`. Use the gh credential helper form. Add a preflight step, `gh auth status`, whose failure text picks between messages 3 and 4 above.
- **P2-27 / P2-32:** the SC4 run passes its sandbox settings through `--settings` for that session only, never in a committed file. Try narrow `excludedCommands` with `ask` rules first; fall back to `enableWeakerNetworkIsolation: true` only if that fails, and record which one ran. Put every sandbox key in the same `--settings` value: with `allowUnsandboxedCommands: false` from `--settings`, Claude Code ignores sandbox-loosening keys in the project file. Add a short re-spike (narrow patterns, and `git fetch` under the sandbox) before P2-27, or fold it into P2-32's dry run.
- **Risk P9:** add the `x509` case to the list of causes, since "token is invalid" is misleading there.

## (b) Headless project skills and isolation

Run on 2026-11-30 with Claude Code 2.1.332 and `claude-sonnet-5-5`, the same model as SC1. The workspace was a throwaway folder outside the repo, made with `git init`. It held:

- `.claude/skills/hello-probe/SKILL.md`: frontmatter `name: hello-probe` and a description that triggers on "say the probe greeting"; the body says "Reply with exactly this text and nothing else: PROBE-OK-7731";
- `CLAUDE.md` containing only `@AGENTS.md`;
- `AGENTS.md` containing "When asked for the agents marker, reply AGENTS-OK-5528."

### Summary

| Check                                                       | Verdict                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------- |
| 1. `init` lists `hello-probe`                               | Works, but only without `--disable-slash-commands`                  |
| 2. A plain prompt triggers the skill                        | **Does not work** (0 Skill calls in 13 runs); restored by a routing line, see Follow-up (5/5) |
| 3. No hook output, claude-mem or plugin skills in `init`    | Works with a caveat: Claude Code's own bundled skills are listed    |
| 4. `AGENTS.md` is read through `@AGENTS.md`                 | Works                                                               |
| 5. Without the import, `AGENTS.md` is not loaded            | Confirmed, with a caveat: the model may find the file by searching  |
| 6. Project skills load under `project` and under `""`       | Under `project` yes; under `""` no (user and project skills off)    |

Two findings change the plan:

- **The SC1 kit's `--disable-slash-commands` removes every skill.** The `init` event shows `skills: []`, `slash_commands: []` and no Skill tool. P2-22 must leave the flag out.
- **Natural-language triggering does not work headless on its own.** The model is never told the skill exists, so it never calls the Skill tool for a plain prompt. _Superseded in part by the Follow-up below: a routing line in `AGENTS.md` that names the skill restores it, so P2-20 can use a natural prompt on an install that has the block. Without the block, skills still start only when named._

### The probe recipe (for P2-22)

Run from inside the workspace. `EXTRA` is empty for the normal probe. The last line is the prompt, which is passed as an argument with stdin closed.

```sh
cd "$WORKSPACE" && env -i HOME="$HOME" PATH="$PATH" USER="$USER" TERM=dumb \
  ANTHROPIC_BASE_URL="$ANTHROPIC_BASE_URL" ANTHROPIC_AUTH_TOKEN="$ANTHROPIC_AUTH_TOKEN" \
  CLAUDE_EFFORT="$CLAUDE_EFFORT" \
  claude -p --model claude-sonnet-5-5 \
  --setting-sources project \
  --strict-mcp-config \
  --no-session-persistence \
  --output-format stream-json --verbose \
  "Use the hello-probe skill." < /dev/null > run.jsonl 2> run.stderr
```

Notes on the recipe:

- It is the SC1 command with **`--disable-slash-commands` removed** and `--allowedTools` and `--disallowedTools` left out for the probe. P2-22 adds its own tool lists for real runs.
- `< /dev/null` avoids the "no stdin data received in 3s" warning.
- `env -i` drops Orca's `CLAUDE_CODE_PLUGIN_DIRS`. Only the login, base-URL and effort variables are passed through; their values are not recorded here.
- Start a skill by name: `Use the <skill> skill.` produced a `Skill` tool call (check 2). The bare `/hello-probe` also produced `PROBE-OK-7731`, but I did not inspect that trace for a Skill call, so the harness must not rely on the slash form.
- Read the `init` line with a JSON parser, not a grep. Fields to check: `skills`, `slash_commands`, `mcp_servers`, `plugins`, `tools`.

### Check 1: does `init` list `hello-probe`?

Command: the recipe, prompt "please say the probe greeting".

```text
init.skills         = ["hello-probe","deep-research","design","design-sync","dataviz","update-config",
                       "verify","debug","code-review","simplify","batch", … "plugin-authoring"]  (20 entries)
init.slash_commands = ["hello-probe", …]
init.tools          includes "Skill"
```

With the SC1 flag `--disable-slash-commands` added, the same run gave:

```text
init.skills = []   init.slash_commands = []   init.tools has no "Skill"
```

**Verdict: works, but only without `--disable-slash-commands`.** That flag turns off skills as well as slash commands.

### Check 2: does a plain prompt trigger the skill?

Prompt: "please say the probe greeting". The `hello-probe` description names exactly that phrase. I ran 13 natural-prompt sessions with `hello-probe` loaded:

- the original description (4 runs);
- a stronger description, "ALWAYS use this skill when the user says …" (3 runs);
- a plainer one, "Use when the user asks to say the probe greeting" (3 runs);
- the original description with `--allowedTools Skill` (3 runs).

Result: **0 Skill tool calls.** The typical answer was:

```text
I don't have a "probe greeting" defined anywhere in my context. The project instructions only define an
"agents marker", and that's a different thing.
```

In 4 of the 13 runs `PROBE-OK-7731` did appear, but only because the model searched the repo, ran `grep -ril probe`, and then `Read` the SKILL.md file itself. That is not skill triggering. Asked directly, the model said:

```text
I don't see any skills listed in my system context. The Skill tool is available, but no skill listing
came with it, so I have no skill names to give you.
```

Starting the skill by name does work:

```text
prompt: "Use the hello-probe skill."
TOOL_USE Skill {"skill":"hello-probe"}
TEXT     PROBE-OK-7731
```

**Verdict: does not work for natural-language triggering; works when the skill is named.** The `init` event lists the skill, but the model's context carries no skills listing in headless mode, so the description is never matched. This was one trivial skill on one model, so I cannot say whether a skill with a longer description behaves differently. P2-20 and P2-22 should not depend on description-based triggering. _Superseded: the Follow-up below tested a routing line in `AGENTS.md` or `CLAUDE.md`, and it does help._

### Check 3: SessionStart hook output, claude-mem text, plugin skills?

Command: the recipe, run on the same prompts.

```text
system events : init, thinking_tokens   (no hook_started / hook_response events)
mcp_servers   : []
plugins       : cc-plugin-agents-md, cc-plugin-telemetry, cc-plugin-privacy, cc-plugin-plugin-authoring
                (all path: builtin; no orca-agent-view, no user plugins)
grep -ciE 'claude-mem|sessionstart|hook_|orca|SolidForge' run.jsonl  ->  0
```

**Verdict: works, with one caveat.** There is no hook output, no claude-mem text, no MCP and no user plugin. But `init.skills` is not just the project skills. It also lists 19 bundled skills that Claude Code ships itself (`deep-research`, `design`, `verify`, `debug`, `code-review`, `simplify`, `batch`, `loop`, `claude-api`, `workflow-authoring`, `plugin-authoring` and others). They are present under `--setting-sources ""` too, so no setting turns them off. The P2-22 probe rule "the BA session has no skills" cannot be met literally. It should instead assert that `skills` equals the bundled set plus the expected Continuum skills, and that no other entry appears. The bundled set changes with the Claude Code version, so P2-22 records it per version and asserts set equality. These skills can be invoked during an Eval, so any Skill call outside the Continuum skills should discard the run.

### Check 4: `AGENTS.md` through the `@AGENTS.md` import

Prompt: "What is the agents marker?". `CLAUDE.md` contains `@AGENTS.md`.

```text
(no tool calls)
TEXT AGENTS-OK-5528
```

Same result with and without `--disable-slash-commands`.

**Verdict: works.** The import is expanded into the context at start-up, so the instruction is followed without any tool call.

### Check 5: the same, with no import in `CLAUDE.md`

`CLAUDE.md` contains "Project notes: nothing special." and `AGENTS.md` is unchanged. Prompt asks for the agents marker and says to use only loaded context and no tools:

```text
I don't see anything called "agents marker" in my loaded context. The closest thing is `AGENTS.md`, which the
git status lists as an untracked file next to `CLAUDE.md` …
```

With the plain prompt "What is the agents marker?" (tools allowed) the model went looking and found it:

```text
TOOL_USE Bash {"command":"cat AGENTS.md; echo ---; ls -la .claude; grep -ril \"marker\" . | head"}
TEXT The agents marker is AGENTS-OK-5528. It comes from `AGENTS.md` in the project root …
```

**Verdict: confirmed, with a caveat.** When `CLAUDE.md` exists without the import, `AGENTS.md` is not loaded into context. A model that is willing to search can still read it, so a test must forbid tools or check for a `Read` of the file before it trusts the answer. Continuum's `AGENTS.md` guidance therefore needs the `@AGENTS.md` line in `CLAUDE.md`, or the content copied into it.

### Check 6: do project skills load under `--setting-sources project` and under `""`?

| `--setting-sources` | `hello-probe` in `init.skills` | bundled skills | Skill tool |
| ------------------- | ------------------------------ | -------------- | ---------- |
| `project`           | yes                            | 19 present     | yes        |
| `""`                | **no**                         | 19 present     | yes        |

With `""` the model answered "Hello! The probe greeting is working." from its own guess. No skill ran and `PROBE-OK-7731` did not appear.

**Verdict: project skills load under `project` and are absent under `""`.** Use `project`.

### Changes to the plan

- **P2-22 / SC1 kit:** drop `--disable-slash-commands` from the recipe (the skill session would otherwise see no skills). Change the BA-session rule from "no skills" to "bundled skills only", and from "only Continuum skills" to "bundled plus Continuum skills".
- **P2-20 evidence ("scratch install triggers `continuum-ba` headless"):** ~~the check must start the skill by name~~ _superseded by the Follow-up: use a natural prompt on an install that has the routing block, and keep the by-name run as a control._ Without the block a plain prompt never triggers the skill.
- **P2-15 / P2-16 / P2-17:** the Workflow's hand-over between skills can't rely on description matching in headless runs. Each skill hand-off should name the next skill explicitly.
- **Adapters:** the `@AGENTS.md` import in `CLAUDE.md` is required for Claude Code.

### Follow-up: restoring natural triggering

Question: can the Continuum block that `continuum install claude-code` writes into `AGENTS.md` (D18) bring natural triggering back? Same isolated recipe as above, without `--disable-slash-commands`. Prompt for every variant: "I want to start writing a new requirement." The pointer line is: "When the user wants to start, write or change a requirement, use the hello-probe skill."

| Variant | Setup                                                                                           | Runs with a Skill call | Runs with `PROBE-OK-7731` |
| ------- | ----------------------------------------------------------------------------------------------- | ---------------------- | ------------------------- |
| 1       | Pointer line in `AGENTS.md`; `CLAUDE.md` is `@AGENTS.md`                                        | **5 / 5**              | **5 / 5**                 |
| 2       | Pointer line directly in `CLAUDE.md`; no `AGENTS.md`                                            | **5 / 5**              | **5 / 5**                 |
| 3       | No pointer line; skill `description` starts "Use when the user wants to start, write or change a requirement" | **0 / 5**              | **0 / 5**                 |
| 4       | Variant 1 in an interactive (non-`-p`) session, one run through a pseudo-terminal               | 1 / 1                  | 1 / 1                     |

Every Skill call was `Skill {"skill":"hello-probe"}`, and the final text was exactly `PROBE-OK-7731`.

Variant 1, run 1 (the other four were identical):

```text
TOOL_USE Skill {"skill":"hello-probe"}
TEXT     PROBE-OK-7731
```

Variant 3, run 1 (the other four were similar; none called a tool):

```text
TEXT Happy to help. A few questions so I can get the requirement right:  1. What's the feature …
```

Variant 4 was driven with a small Python pseudo-terminal script, with `claude` started without `-p` and the same flags (`--no-session-persistence` is print-only, so it was left out). The folder-trust prompt defaults to "No, exit", so the script pressed Down before Enter. Excerpt of the screen:

```text
❯ I want to start writing a new requirement.
⏺ The project instructions say to use the hello-probe skill when starting a requirement, so I'll load it now.
⏺ Skill(hello-probe)  ⎿  Loaded skill
⏺ PROBE-OK-7731
```

### Verdicts

- **Variant 1 works.** A pointer line in `AGENTS.md`, imported by `CLAUDE.md`, triggers the skill in 5 of 5 headless runs. This is the D18 layout.
- **Variant 2 works.** The line gives the same result in `CLAUDE.md` directly. The import is not what matters; the line has to be in the loaded context.
- **Variant 3 does not work.** A description that matches the prompt closely is not enough headless (0 of 5). This agrees with check 2 above.
- **Variant 4 works, on one run only.** The interactive session also followed the pointer line. I did not test an interactive session without the line, so I cannot say whether interactive mode lists skills to the model by itself.

Limits: the skill is trivial, the model is `claude-sonnet-5-5`, and the pointer line names the skill exactly. A real `continuum-ba` has a longer body and several sibling skills. I did not test a block that names more than one skill, or one worded in the BA's own language (D9).

### What `continuum install claude-code` must write

1. **A Continuum block in `AGENTS.md`**, between marker comments so a re-run replaces it and nothing else. `CLAUDE.md` gets `@AGENTS.md` only if it already exists without it. `install` does not create `CLAUDE.md` (see the M3 probe below).
2. **A routing line that names the skill**, in the same form as the line that worked:

   ```text
   When the user wants to start, write or change a requirement, use the continuum-ba skill.
   ```

   The line must contain the exact skill name. A description alone does not trigger the skill (variant 3).
3. **One line per hand-off**, each naming the next skill (`continuum-elicit`, `continuum-decompose` and so on), because the model never sees a skills listing headless.
4. **The trigger wording in the user's configured language (D9)** next to the English line, so a non-English BA request still matches. Untested; check it in P2-20.

### M3 probe (2026-11-30): `AGENTS.md` without `CLAUDE.md`

**Verdict: `AGENTS.md` without `CLAUDE.md` is loaded natively, 10 of 10 sessions.** Claude Code 2.1.332 loads it through the builtin `cc-plugin-agents-md` plugin. In 5 of 5 sessions the natural prompt triggered the skill through the routing line with no tool read of `AGENTS.md`; in 5 of 5 the marker was answered with 0 tool calls. The report was verified by the coordinator. Command line, under `env -i` as in the recipe:

```sh
claude -p --model claude-sonnet-5-5 --setting-sources project --strict-mcp-config \
  --no-session-persistence --output-format stream-json --verbose
```

So `install` need not create `CLAUDE.md`, and D18 stands as written. It adds `@AGENTS.md` only to an existing `CLAUDE.md`, because a `CLAUDE.md` without the import blocks `AGENTS.md` (check 5). The numbers cover one trivial skill and one model (n=5 per prompt).

Changes to the plan:

- **P2-20:** the D27 evidence can use a natural prompt ("I want to start writing a new requirement.") on a scratch install that has the block. Keep the by-name run as a control.
- **P2-22:** the harness workspace must run `install` for real, or copy the block, so that SC1 and the other evals test the same path a BA gets. A skill session without the block will not trigger.
- **Install tests:** add a test that the block is idempotent and that `CLAUDE.md` still imports `@AGENTS.md` afterwards.

## (c) Embedding text assets

Verdict: the generated module of string constants (D30) works on every runtime tested, and the content round-trips byte for byte. The `with { type: "text" }` import attribute is Bun-only and must not be used. No escalation.

Environment: macOS arm64, Node v22.22.3, Bun 1.3.11, tsx and vitest from the repo's `node_modules`. Work was done in a temp folder outside the repo; no repo file was changed.

### 1. Import attribute: `import text from "./x.md" with { type: "text" }`

| Runtime                  | Command                                                         | Result                                                                          | Verdict              |
| ------------------------ | --------------------------------------------------------------- | ------------------------------------------------------------------------------- | -------------------- |
| Node 22 direct           | `node imp.ts`                                                   | `TypeError [ERR_UNKNOWN_FILE_EXTENSION]: Unknown file extension ".md"`          | does not work        |
| Node 22 with flag        | `node --experimental-import-attributes imp.ts`                  | `node: bad option: --experimental-import-attributes` (flag gone in v22.22)      | does not work        |
| tsx                      | `tsx imp.ts`                                                    | `SyntaxError: Invalid or unexpected token`                                      | does not work        |
| vitest (minimal config)  | `vitest run --root . imp.test.ts`                               | `RollupError: Parse failure: Expected ';', '}' or <eof>`                        | does not work        |
| `bun build --compile`    | `bun build --compile --target=bun-darwin-arm64 imp.ts`, run it  | prints `"# hi \`x\` ${y} Việt\n"`, same as `bun imp.ts`                         | works (Bun only)     |

Only Bun supports it. The CLI is developed and tested under Node, tsx and vitest, so it cannot use this form.

### 2. Generated module of string constants

Generator (`gen.ts`): reads each `SKILL.md` and writes one entry per file, using `JSON.stringify` for both key and content.

```ts
const entries = paths.map(
  (p) => `  ${JSON.stringify(p)}: ${JSON.stringify(readFileSync(p, "utf8"))},`,
);
return `export const SKILLS: Record<string, string> = {\n${entries.join("\n")}\n};\n`;
```

Test input, skill `a`, was chosen to break naive embedding: backticks, `${not_interpolated}`, a literal backslash-n and a double backslash, both quote kinds, Vietnamese text (`Tiếng Việt: Người dùng đăng nhập, điều kiện tiên quyết`), curly quotes, a CRLF, an emoji, and no trailing newline. Skill `b` is plain ASCII.

The check imports `SKILLS` and compares `Buffer.from(content)` to `readFileSync(path)` with `Buffer.compare`.

| Runtime                       | Command                                                                  | Result                                                         | Verdict |
| ----------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------- | ------- |
| tsx                           | `tsx check.ts`                                                           | both files `BYTE-EQUAL`, `ROUNDTRIP OK`                        | works   |
| Node 22 direct                | `node check.ts` (type stripping on by default)                           | `ROUNDTRIP OK`                                                 | works   |
| Node 22 with strip flag       | `node --experimental-strip-types check.ts`                               | `ROUNDTRIP OK`                                                 | works   |
| vitest                        | `vitest run --root .` with `rt.test.ts`                                  | `1 passed`                                                     | works   |
| `bun build --compile`         | `bun build --compile --target=bun-darwin-arm64 check.ts`, run the binary | both files `BYTE-EQUAL`, `ROUNDTRIP OK`                        | works   |
| Binary, other cwd, no `skills/` | `./out-print skills/a/SKILL.md \| cmp - <original>`                      | `cmp` silent for both files                                    | works   |

The last row proves the text comes from the binary, not from disk.

The compile used the same form as `scripts/build-binaries.ts`: `bun build --compile --target=<target> <entry> --outfile <out>`. Only `bun-darwin-arm64` was built. The other five targets use the same bundler and a string literal is platform-neutral, but they were not built here.

### 3. Drift test

The test runs the generator's pure `render(paths)` function in memory over the real `skills/` folder. It asserts the result equals the text of the committed `skills.generated.ts`. If a skill changes without `embed-skills` being rerun, the two differ and the test fails, naming the stale path. The generator must emit sorted paths so the comparison is stable. The check compares strings only, so it needs no binary build.

### 4. Size

Same compile command, target `bun-darwin-arm64`. Embedded text: 51,200 characters of repeated Vietnamese and markdown-special text (55,560 bytes as UTF-8 on disk), stored as one `JSON.stringify` constant.

| Binary                                       | Bytes      |
| -------------------------------------------- | ---------- |
| `console.log("hi")` baseline                 | 61,069,216 |
| Same plus 51,200-character embedded string   | 61,118,752 |
| Difference                                   | 49,536     |

The cost is about the size of the text (roughly 48 KB) on a binary of about 61 MB, so it is negligible. The test string repeats one line, so treat the figure as an order of magnitude.

### Recommendation

- Use the generated module as D30 says, built by `scripts/embed-skills.ts`, with `JSON.stringify` for every string. Do not use template literals: they need escaping for backticks, `${` and backslashes, which JSON already handles.
- Write the output as a `.ts` file with an explicit `Record<string, string>` type and commit it, so tsx, vitest and Node work with no build step.
- Export a pure `render()` from the generator so the drift test can reuse it.
- Do not read skills from disk at runtime and do not use `with { type: "text" }`.

### Changes to D30

None. Two small additions for P2-12:

- The generator output order must be deterministic (sorted paths), for the drift test.
- Record in the plan that `with { type: "text" }` is rejected because it fails under Node, tsx and vitest.

## (d) What /speckit.clarify needs

Run on 2026-11-30 with Spec Kit v1.4.5 (the latest release, published 2026-11-25) and Claude Code 2.1.332, in a clone of the sandbox repo.

**Verdict: works, no escalation.** Clarify runs on a hand-written `spec.md` with no `/speckit-specify` step, once the feature folder is named through `.specify/feature.json` or an environment variable. It does not check the git branch name. D28 holds.

### Install

The older docs' `--ai` flag is out of date. The current docs (https://github.github.io/spec-kit/installation.html) use `--integration`, and say a CLI older than the current releases fails on that flag. The command that worked, pinned to the release tag:

```sh
uvx --from git+https://github.com/github/spec-kit.git@v1.4.5 specify init --here --integration claude --non-interactive --force
```

`uv` 's `uvx` was already on the machine, so no alternative was needed. The output ended with `Project ready.` and a note that `.claude/` may hold credentials and should be considered for `.gitignore`.

### Exact installed name

Claude Code gets Spec Kit as **skills**, not commands: `.claude/skills/speckit-clarify/SKILL.md`, with `name: "speckit-clarify"`. The installer's next-steps list shows the form `/speckit-clarify`. **The name has a hyphen, not a dot.** The plan guessed `speckit.clarify`. Clarify's own text says that hook command names have their dots replaced by hyphens (`speckit.git.commit` becomes `/speckit-git-commit`), so the dot form is the id inside Spec Kit and the hyphen form is what the host sees.

### Files the install creates

31 files in the sandbox repo after the install commit, of which 30 are new (`README.md` was there). `.claude/skills/<name>/SKILL.md` for nine skills: `speckit-analyze`, `-checklist`, `-clarify`, `-constitution`, `-converge`, `-implement`, `-plan`, `-specify`, `-tasks`. Under `.specify/`:

- `.gitignore`, `init-options.json` (`"integration": "claude"`, `"speckit_version": "1.4.5"`), `integration.json`;
- `integrations/claude.manifest.json`, `integrations/speckit.manifest.json`;
- `memory/constitution.md` (the blank template) and `memory/.constitution-template.json`;
- `scripts/bash/`: `check-prerequisites.sh`, `common.sh`, `create-new-feature.sh`, `markdown_sections.py`, `resolve-template.sh`, `setup-plan.sh`, `setup-tasks.sh`;
- `templates/`: `spec-template.md`, `plan-template.md`, `tasks-template.md`, `checklist-template.md`, `constitution-template.md`;
- `workflows/speckit/workflow.yml`, `workflows/workflow-registry.json`.

No `CLAUDE.md`, `AGENTS.md` or `.claude/settings.json` was written. `.specify/.gitignore` ignores `feature.json`, which Spec Kit rewrites per checkout. Committed to the sandbox as `677059b` on `main` (SC5 setup). `specs/` was not committed.

### What clarify needs before it runs

From `.claude/skills/speckit-clarify/SKILL.md` and `common.sh`:

1. **Step 1 of clarify** runs `.specify/scripts/bash/check-prerequisites.sh --json --paths-only` once and reads `FEATURE_DIR` and `FEATURE_SPEC` from the JSON. If that fails it tells the user to rerun `/speckit-specify`.
2. **The feature folder must be named.** `common.sh` resolves it from, in order: the `SPECIFY_FEATURE_DIRECTORY` environment variable, then `feature_directory` in `.specify/feature.json`. With neither:

   ```text
   ERROR: Feature directory not found. Set SPECIFY_FEATURE_DIRECTORY or run the specify command to create .specify/feature.json.
   ERROR: Failed to resolve feature paths
   ```

3. **`spec.md` sits in that folder** (`FEATURE_SPEC` is `<feature dir>/spec.md`). Clarify then loads it and scans it against a fixed list of categories (scope, data model, UX flow, non-functional, integrations, edge cases, constraints, terminology). It also reads `.specify/memory/constitution.md` if it exists. The blank template was enough; it added no constraints.
4. **Optional:** `.specify/extensions.yml` (hooks). It did not exist, and clarify skipped it without a message.

I did not test what happens when the folder exists but `spec.md` is missing, or whether clarify accepts a spec with fewer sections than mine.

### The branch check, and how the override avoids it

Clarify does **not** check the branch name. In `--paths-only` mode the script resolves paths only and validates nothing (`# If paths-only mode, output paths and exit (no validation)`). The branch name is only a label there. Evidence:

```text
git branch --show-current     ->  ba-draft-001          (not a ###-name branch)
SPECIFY_FEATURE_DIRECTORY=$PWD/specs/001-demo  check-prerequisites.sh --json --paths-only
  {"REPO_ROOT":"…","BRANCH":"001-demo","FEATURE_DIR":"…/specs/001-demo","FEATURE_SPEC":"…/specs/001-demo/spec.md",…}
.specify/feature.json = {"feature_directory":"specs/001-demo"}  -> same JSON
```

`BRANCH` in the JSON came from the feature folder's name, not from git. With `SPECIFY_FEATURE` set it would come from that variable instead (`get_current_branch` in `common.sh`). Two override routes therefore exist: `SPECIFY_FEATURE_DIRECTORY` (environment, harness only, see below; persisted to `feature.json` unless `--no-persist` or `SPECIFY_FEATURE_NO_PERSIST` is set) and a hand-written `.specify/feature.json`. The later phases of Spec Kit (`plan`, `tasks`, `analyze`) validate more (`plan.md`, `tasks.md`); I did not run them and clarify does not need them. I did not test a folder that is not a git repo.

### The minimal `spec.md` (D28)

This is the file clarify ran against. It follows the three mandatory headings of Spec Kit's `spec-template.md` (User Scenarios & Testing, Requirements, Success Criteria) and nothing else:

```markdown
# Feature Specification: Demo order approval

**Feature Branch**: `001-demo`
**Status**: Draft

## User Scenarios & Testing

### User Story 1 - Approve an order (Priority: P1)

A manager approves a pending order so it can be shipped.

**Acceptance Scenarios**:

1. **Given** a pending order, **When** the manager approves it, **Then** the order becomes approved.

## Requirements

### Functional Requirements

- **FR-001**: The system MUST let a manager approve a pending order.
- **FR-002**: The system MUST record who approved the order and when.

## Success Criteria

### Measurable Outcomes

- **SC-001**: A manager can approve an order in under 3 clicks.
```

The file is at `specs/001-demo/spec.md`. The Workflow Skill renders this shape from the provisional Contract: one user story per Use Case, each AC as a `FR-nnn` line. The template also has Edge Cases, Key Entities and Assumptions sections; I left them out and clarify still ran.

### Proof that clarify runs

Two isolated headless sessions (the recipe from (b): `env -i`, login variables passed through, `--setting-sources project --strict-mcp-config --no-session-persistence`, tools `Bash,Read,Edit,Write,Skill`). The prompt told the agent the session was headless and to print the first question and stop.

- **Run 1, with the SC1 flag `--disable-slash-commands`:** the `init` event showed `skills: []`. The agent found `.claude/skills/speckit-clarify/SKILL.md` itself, read it and followed it. It ran `check-prerequisites.sh --json --paths-only`, which returned the JSON above, read `spec.md` and the constitution, and asked a first question about which orders a manager may approve. This works, but through file reading rather than the Skill tool.
- **Run 2, without that flag, prompt "Use the speckit-clarify skill on the current feature spec.":** `init.skills` listed `speckit-clarify`, and the trace shows `TOOL_USE Skill {"skill": "speckit-clarify"}`, then the prerequisites script, then reads of `spec.md` and the constitution, then a first question ("Besides approving a pending order, what else can a manager do with it?"). This is the by-name form that (b) says is required.

Not tested: answering the questions and the write-back of answers into `spec.md`. Both runs were told not to edit files, so I only know that clarify starts and reaches its first question. I did not run a full five-question session.

### Changes to the plan

- **Binding name (P2-08, P2-15, P2-23):** the installed name is `speckit-clarify`. The Slot regex `^[a-z0-9]+([.-][a-z0-9]+)*$` accepts it, so P2-08 needs no change. Fix the plan's text that says `speckit.clarify` (line 121) and the example `speckit.clarify` in `.continuum/` config if any.
- **Install command:** use `--integration claude`, not `--ai claude`, in P2-27 and P2-33 (the SC5 operator's setup).
- **Workflow Skill (P2-15):** before dispatching the Slot, write `specs/<id>/spec.md` and `.specify/feature.json` (`{"feature_directory":"specs/<id>"}`, gitignored by Spec Kit). Use `feature.json` only: `SPECIFY_FEATURE_DIRECTORY` is harness only, because each Bash call is a fresh shell and an environment variable set in an earlier call does not reach clarify's own `check-prerequisites.sh` call. Dispatch by name: "Use the speckit-clarify skill". The BA's branch can have any name.
- **SC5 (P2-33):** do not use `--disable-slash-commands` for the clarify session, or the Skill tool is missing and clarify only works if the agent reads `SKILL.md` unprompted.
- **Open for SC5:** the answer write-back into `spec.md` is untested, and the Workflow Skill must read the updated file to turn answers into Decisions.
- **Name outside the plan:** `ROADMAP.md:45` and ADR-0004 (line 18) also say `/speckit.clarify`. P2-36 adds them to its stale-notes list; the ADR is not edited in W0.

## P2-20 re-measure (real skills) — 2026-11-30

The four real skills are embedded (`pnpm -s embed-skills`, `pnpm -s build:binary`). A scratch git repo outside the repo got `continuum-darwin-arm64 init --language vi` and `install claude-code --json`: 21 files. A Node install (`tsx src/cli/bin.ts`) in a second scratch repo gave an identical tree (`diff -r -x .git`, no difference). The `AGENTS.md` block carries six English and six Vietnamese lines.

Command line (Claude Code 2.1.332), run from the scratch repo, one session per run, stdin `/dev/null`:

```
env -i HOME USER PATH TERM=dumb ANTHROPIC_BASE_URL ANTHROPIC_AUTH_TOKEN CLAUDE_EFFORT \
  claude -p --model claude-sonnet-5-5 --setting-sources project --strict-mcp-config \
  --no-session-persistence --output-format stream-json --verbose \
  --allowedTools Bash,Skill,Read --max-budget-usd 0.60 "<prompt>"
```

Variables passed: `HOME`, `PATH`, `USER`, `TERM=dumb`, `ANTHROPIC_BASE_URL`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_EFFORT` (values not recorded). `ANTHROPIC_API_KEY` and `CLAUDE_CODE_OAUTH_TOKEN` were unset. `--disable-slash-commands` was not used. This build has no `--max-turns`, so the driver read the stream and killed the session at the first Bash call after the Skill call (2 assistant turns each). `init.skills` held the four Continuum skills plus the bundled ones.

| Case | Prompt | Runs | `continuum-ba` Skill calls | First CLI command |
|---|---|---|---|---|
| (a) | "I want to start writing a new requirement." | 3 | 3 of 3 | `continuum status --json` (3 of 3) |
| (b) | "Tôi muốn bắt đầu viết một yêu cầu mới." | 3 | 3 of 3 | `continuum status --json` (3 of 3) |
| (c) | "Use the continuum-ba skill." | 1 | 1 of 1 | `continuum status --json` |

No run called another skill. Cost: a killed session emits no `result` event, so the harness has no `total_cost_usd`. Each run read about 18k to 41k cached tokens and wrote 0 to 23k, with 8 fresh input and about 32 output tokens (turn 1 plus the Skill call). That is a few cents per run; the exact dollar figure was not recorded.

**G1, which line routes a Vietnamese request.** Extra runs, same command, Vietnamese prompt, 2 each, on copies of the scratch install with the `AGENTS.md` block edited:

| `AGENTS.md` | Skill calls |
|---|---|
| English lines only | 2 of 2 |
| Vietnamese lines only | 2 of 2 |
| Empty file (no block) | 2 of 2 |

Verdict: the Vietnamese request triggers the skill through **both** line sets, and also with **no routing line at all**. With n=2 per variant this shows that neither line is required, not that either is useless. The `description` field of the installed `SKILL.md` appears to be enough on its own. The Vietnamese line is kept as the safe choice for the other three Slots and for hosts that read only `AGENTS.md`; this run does not show it is needed for `continuum-ba`.

**G2, natural triggering with the real block and long body.** Verdict: **pass**. 6 of 6 natural runs (3 English, 3 Vietnamese) plus the by-name control triggered `continuum-ba` and started with `continuum status --json`, on the real multi-skill block and the real skill body. This replaces the W0 5 of 5 on one trivial skill.

**Notes.**
- The PLAN P2-22 line "a skill session without the block does not trigger" is not what was seen here with 4 skills installed: the no-block variant triggered 2 of 2. The harness probe should not assume the block is the only cause of a trigger.
- No skill change is needed for triggering.
- The runs did not finish the workflow, so they say nothing about what the skill does after the first command.

### After M3 trim (2026-11-30)

W2 review M3 asked that the `AGENTS.md` block keep only three routing lines, so that a host cannot start a Base Skill without `continuum-ba`. `install-plan.ts` now writes: start, write or change a requirement; how the system works today; and the "never run git yourself" rule, each with its Vietnamese twin when `language: vi` (6 bullet lines). The elicit, decompose and resolve-review lines are gone. Re-running `install` on a repo with the old block replaces it in place and keeps the text around it (tested; also checked with the Node CLI and the rebuilt darwin-arm64 binary, which gave identical trees).

Re-check of G2: a fresh scratch git repo, `init --language vi`, `install claude-code` with the rebuilt binary, and a `CLAUDE.md` holding `@AGENTS.md`. Same command line as above (`--setting-sources project`, `--strict-mcp-config`, `--allowedTools Bash,Skill,Read`, no `--disable-slash-commands`, stdin `/dev/null`). The driver killed each session at the first `Skill` tool call. `init.skills` held all four Continuum skills each time.

| Prompt | Runs | `continuum-ba` Skill calls | Other skill called |
|---|---|---|---|
| "I want to start writing a new requirement." | 2 | 2 of 2 | none |
| "Tôi muốn bắt đầu viết một yêu cầu mới." | 2 | 2 of 2 | none |

Verdict: natural triggering still works with the trimmed block, 4 of 4 (2 English, 2 Vietnamese), and no Base Skill was started directly. With n=2 per language this confirms that the trim did not break the trigger; it is not a rate. The runs stop at the first Skill call, so they say nothing about the rest of the workflow.

## P2-27a: narrow `excludedCommands` and `git fetch` re-spike — 2026-11-30

Run with Claude Code 2.1.332 and `claude-sonnet-5-5` on macOS arm64, in a fresh clone of the private sandbox repo in a temp folder. The recipe is the (b) probe recipe with `--settings <json>` and `--allowedTools Bash` added. Every setting went through `--settings`; the clone had no `.claude/settings.json`, and nothing was committed. Account name and token are redacted.

**Verdict: the narrow setup works. `enableWeakerNetworkIsolation` is not needed.** Narrow `excludedCommands` fixed all three `gh` subcommands, `git fetch` and `git push` passed under the sandbox, and `allowUnsandboxedCommands` stayed `false`. One part does not carry over to SC4: the paired `ask` rules block every matching call in a headless run.

### Working `--settings` value

```json
{
  "sandbox": {
    "enabled": true,
    "failIfUnavailable": true,
    "allowUnsandboxedCommands": false,
    "network": { "allowedDomains": ["github.com", "api.github.com"] },
    "excludedCommands": ["gh auth status", "gh pr view *", "gh pr create *"]
  }
}
```

All sandbox keys sit in this one value (M5). No `permissions` block is in it; see run 1.

### Runs

| Run | Settings                                              | Result                                                                                        |
| --- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| 0   | the JSON above without `excludedCommands` (control)   | `gh auth status`: exit 1, `token ... is invalid`, TLS error. Same failure as (a) run 1.        |
| 1   | the JSON above plus `permissions.ask` for the three `gh` commands | `gh auth status` not run: "Claude requested permissions to use Bash, but you haven't granted it yet". |
| 2   | the JSON above                                        | `gh auth status` exit 0, logged in. `git fetch` exit 0, no output.                            |
| 3   | the JSON above                                        | branch, empty commit, push, `gh pr create` and `gh pr view` all succeeded.                    |

The `ask` rules used in run 1 were `Bash(gh auth status)`, `Bash(gh pr view *)` and `Bash(gh pr create *)`.

### Exact command text of each call

Each was one Bash call, bare, with no `cd`, redirect, `&&` or `$(…)`:

```text
gh auth status
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch origin
git checkout -b spike/p2-27a-probe
git commit --allow-empty -m "probe: P2-27a"
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin spike/p2-27a-probe
gh pr create --base main --head spike/p2-27a-probe --title "P2-27a probe" --body "Sandbox probe, to be closed."
gh pr view 2
```

### Results

- **`git fetch`:** exit 0 under the sandbox with the credential-helper constant. A plain `git ls-remote origin` outside the constant fails with `could not read Username`, as in (a).
- **Push:** `* [new branch] spike/p2-27a-probe -> spike/p2-27a-probe`, with no `.git/config` error, because `-u` was left out.
- **`gh pr create`:** printed `.../continuum-sandbox/pull/2`. **`gh pr view 2`:** succeeded.
- **Control (run 0):** with the same sandbox keys and no `excludedCommands`, `gh auth status` fails with the TLS error. So the pass in runs 2 and 3 comes from `excludedCommands`.

### What this shows

- **Narrow `excludedCommands` works.** (a) run 3 used the broad `gh *` and failed. The exact-text patterns, with every call bare, passed. The agent's command text in (a) run 3 was not recorded, so the likely cause there (a compound call or redirect) is still unconfirmed.
- **`gh pr view *` matched** `gh pr view 2`. `gh auth status` matched with no wildcard.
- **Headless `ask` rules deny.** With `permissions.ask` on the same commands, a headless `claude -p` has nobody to answer, so the call is refused. The SC4 harness should not put `ask` rules on these commands. In an interactive session an `ask` rule is a prompt, which is the intended pairing for a BA's own `settings.local.json`. I did not run an interactive session.
- **Not tested:** whether the sandbox still blocks other hosts, a compound call such as `cd x && gh pr view 2` (expected to stay sandboxed, per the docs), and non-macOS hosts.

### Cleanup

Inside the sandbox repo only: `gh pr close 2 --delete-branch` closed PR #2 and deleted the remote branch. `git ls-remote --heads origin` then listed only `refs/heads/main` at `677059b`. PRs #1 and #2 are both closed.

### Changes to the plan

- **P2-27 / P2-32:** use the JSON above as the SC4 `--settings` value. Leave `enableWeakerNetworkIsolation` out. Do not add `permissions.ask` rules for the three `gh` commands in a headless run.
- **`git-plans.md`:** option (1) (narrow `excludedCommands`) is confirmed. Keep `ask` rules in the BA text, since the BA's session is interactive.
