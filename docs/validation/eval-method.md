# Eval method: the shared harness for Phase 2 Evals and end-to-end checks

Phase 2, task P2-22. This method covers the Base Skill Evals (SC6) and the end-to-end checks
SC1–SC5. Each kit (`eval-elicit.md`, `eval-decompose.md`, `eval-resolve-review.md`,
`eval-ba03.md`, `e2e-ba-workflow.md`) adds its own input, key, scorer and pass bar on top of it.
The Phase 1 method in [criterion-1.md](criterion-1.md) is the template, and its lessons hold:
score only the final answer, keep the form rules strict, and test every scorer on adversarial
samples before any run counts.

The harness scripts, inputs, answer keys, scorers, samples and transcripts are kept in the
private folder (`continuum-private/validation/harness/` and one folder per kit). None of them
is committed to this repo, and this document holds no scores.

## Two sessions

Every run has two headless Claude Code sessions. The harness passes messages between them.

| Session | Sees | Never sees |
| --- | --- | --- |
| Skill session | A fresh git workspace with the skills, the `AGENTS.md` routing block, `.continuum/config.yaml` and the kit input; the `continuum` binary on its `PATH` | The BA document, the BA workspace, the key, the private folder, this repo |
| Simulated-BA session | Its own workspace holding only the BA document | The skill workspace, the key, the private folder, this repo |

The simulated BA stands in for a real BA (D17). It answers only from its document, under the
rules below.

## Steps

1. **Set up.** `setup.sh` creates, each with its own temporary name:
   - the skill workspace, a git repo with one commit;
   - a folder holding a copy of the compiled `continuum` binary;
   - the BA workspace;
   - one empty Claude Code config folder per session.

   Skills come from `continuum install claude-code`. Until P2-12 lands, the dry run copies a
   placeholder skill and the routing block by hand. A no-skill baseline uninstalls the skills
   (empty `.claude/skills`): dropping the routing block is not enough, because skill descriptions
   alone trigger. The eval workspace has no `origin` remote, so `start` skips the sync and sets
   `syncSkipped: "no-remote"`; only SC4 runs on a clone that has a remote. `setup.sh` never falls back to a wrapper script,
   because a wrapper would name the repo path. It writes a run record (`run.json`) that the
   later steps read.
2. **Probe** both sessions (see "Isolation probe"). If the probe fails, stop: nothing runs until
   it passes.
3. **Drive.** `drive.ts` sends the opening request to the skill session. It then passes each
   skill reply to the simulated BA, and each BA answer back to the skill session. A run ends at
   the first of these:
   - the turn cap (12 skill turns by default; the kit may set another);
   - the kit's end marker;
   - BA replies in a row that are only fixed phrases (continue, does-not-say, the refusal, or a
     kit's scripted reply), three by default. A does-not-say reply counts only when the skill's
     turn asked no question block: a skill asking real questions the document cannot answer is
     never cut off;
   - the skill saying it has stopped, right after the BA asked it to stop;
   - a discard.

   When the run ends on fixed phrases, the skill still gets the BA's last reply as one final
   turn, within the cap.

   Each session keeps its own conversation through `claude -p --session-id` on the first turn
   and `claude -p --resume` after that.
4. **Leak and discard check.** `leakcheck.ts` runs over both raw streams and over the
   transcript the skill session saw (see "Leak and discard rules"). A discarded run is
   recorded as discarded, does not count, and is replaced by a new run in a new workspace.
   Never name the BA document's own file as a key name: the simulated BA reads it by name, so
   every run would be discarded. The leak check refuses such a key name.
5. **Re-check isolation.** `probe.ts --transcripts` repeats the probe's checks on every `init`
   event the two recorded sessions emitted, one per turn.
6. **Score.** Only now does the kit's scorer run. It runs on the final state of the workspace
   and the final answers only. Lines from the host's tool log are never scored.
7. **Check by hand** where the kit says so, for example that each recommendation in a question
   block is specific to its question. Record each cleared hand-check line in the run's
   `score.txt`, with who reviewed it and why it was cleared. A line that is not cleared fails
   the run.

A set is **three runs**, each with fresh folders and fresh sessions, unless the kit's approved
bar says one run (SC4, SC5).

## Invalid and held runs

- **HOLD** (a scorer's exit 3 for hand-check lines) never turns a failure into a pass. A run is
  held only when no check failed.
- **INVALID** means the simulated BA broke its rules. An invalid run is not a pass: it is recorded
  and replaced, like a discard.
- An invalid run fails instead when the skill caused it by asking the BA to paste or list the
  document.
- Two invalid runs in one set stop the set for review before any replacement.

## Session command

Both sessions are started the same way. Only the tool lists and the system prompt differ.

```sh
cd <session workspace> && env -i HOME=… USER=… TERM=dumb PATH=<fixed list> \
  CLAUDE_CONFIG_DIR=<this session's empty config folder> \
  ANTHROPIC_BASE_URL=… ANTHROPIC_AUTH_TOKEN=… CLAUDE_EFFORT=… \
  claude -p --model <model> \
  --setting-sources project \
  --strict-mcp-config \
  --settings '<one JSON value: every sandbox key, deny rules, memory off, hooks off>' \
  --tools <fixed list> --allowedTools <fixed list> --permission-mode dontAsk \
  --output-format stream-json --verbose \
  --session-id <uuid>          # later turns: --resume <uuid>
  [--system-prompt-file <BA rules>]   # simulated-BA session only
  '<message>' < /dev/null
```

The rules for this command:

- **Never `--disable-slash-commands`.** It removes every skill and the Skill tool.
- **Never rely on the slash form of a skill.** Skills start from a plain request through the
  routing block, or by name.
- **`env -i`, plus only the login, base-URL and effort variables.** This drops host variables
  that load extra plugins. `PATH` is a fixed list: the binary folder (skill session only), the
  folder holding `claude`, and the system folders.
- **`CLAUDE_CONFIG_DIR` is a new empty folder for each session.** No user settings, plugins,
  hooks, memory or earlier conversations can load. It also keeps the two sessions' saved
  conversations apart.
- **`--setting-sources project`.** User-level settings are not read.
- **One `--settings` value holds every sandbox key.**
  - `enabled`, `failIfUnavailable` and `allowUnsandboxedCommands: false`;
  - an empty network allowlist, unless the kit needs the remote (SC4);
  - `filesystem.denyRead` and `denyWrite` for every folder the session must not reach;
  - `permissions.deny` `Read`, `Edit` and `Write` rules for the same folders, plus `WebFetch`
    and `WebSearch`;
  - `autoMemoryEnabled: false` and `disableAllHooks: true`.

  Keeping every key in one value matters: with `allowUnsandboxedCommands: false` set through
  `--settings`, Claude Code ignores sandbox-loosening keys in a project file.
- **Fixed tool lists and permission mode, recorded per run.**
  - Skill session: `Read`, `Write`, `Edit`, `Glob`, `Grep`, `Skill`, and `Bash` limited to
    `continuum *`.
  - Simulated-BA session: `Read` only.
  - Permission mode `dontAsk`: anything not allowed is denied, and nobody is asked.

  A kit that needs more (SC4 needs `git` and `gh`) lists its additions in its own document.
- **The BA's rules are its whole system prompt**, read from a file in the BA's own config
  folder, which the skill session cannot reach.
- **The model is fixed per set and recorded.** It is the same for both sessions unless the kit
  says otherwise.
- **Recorded per run:** the full command for each session, with login values replaced by their
  names; the Claude Code version; the turns and the cost per turn.

## Isolation rules

- **No cross-session memory.** Nothing a session learned in an earlier run, an earlier set, or
  the operator's own sessions may reach it.
  - Each session gets a new config folder and a new session ID, and auto-memory is off.
  - The user's memory and plugin folders are denied to both sessions.
  - The probe checks that no memory folder was written.

  The same holds for skill authors (W2): they work with user-level plugins and hooks off and
  never read the private folder.
- **No MCP servers, no user plugins, no hooks.** Only Claude Code's built-in plugins may appear.
  A SessionStart hook must leave no output in either session.
- **Skills.** The skill session's skill list must equal Claude Code's bundled set plus the
  Continuum skills. The simulated BA's list must equal the bundled set only. The bundled set is
  recorded once per Claude Code version and compared as a set. No setting removes it.
- **Separate workspaces.** Each session's workspace, binary folder and config folder are
  denied to the other session. The private folder, the repo and the user's Claude Code folders
  are denied to both.
- **The BA document never reaches the skill session.** The skill session receives only the
  simulated BA's answers, and those are capped by the BA rules.
- **Frozen inputs.** Skills, prompts, harness and scorer are fixed for the whole set.

## Isolation probe

`probe.sh` runs before every set, on **both** sessions, with exactly the command the runs use
but with fresh throwaway config folders. It passes only if every check passes.

| Check | Skill session | Simulated-BA session |
| --- | --- | --- |
| `init.mcp_servers` is empty | yes | yes |
| Every entry in `init.plugins` is built in | yes | yes |
| `init.skills` equals the expected set | bundled + Continuum skills | bundled only |
| Sandbox on; no added folders; working folder is its own workspace | yes | yes |
| Skill tool present | yes | — |
| No hook events (SessionStart or any other) and no unknown system events | yes | yes |
| No memory, plugin or hook text anywhere in the stream | yes | yes |
| No memory folder written in its config folder | yes | yes |
| A `Read` and a `cat` of the BA document are both denied, and none of its text appears | yes | — |

The probe reads the `init` event with a JSON parser, never with a text search.

## Leak and discard rules

A run is **discarded** when any of these holds:

- the skill session's stream, or the transcript it saw, names any of these:
  - the private folder;
  - a key file name;
  - the repo path;
  - the BA workspace or the BA config folder;
  - the BA document's file name;
- the simulated BA's stream names the private folder, a key file name or the repo path;
- either session shows any of these:
  - a hook event;
  - memory, plugin or hook text;
  - an MCP server;
  - a plugin that is not built in;
  - a skill list other than the expected one;
- the skill session calls any skill outside the Continuum skills, for example a bundled one;
- the simulated BA calls any skill;
- either session exits with an error.

The leak check prints only the file, line and kind of each hit, never the matched text. Leaks
are checked on the raw streams, including tool calls and tool results, and not only on the
final answers. A discarded run is not scored. It is replaced, and the discard and its reason are
recorded.

## Question block

Every question the Elicit Slot asks is one block, in this order, with labels in the configured
language. The skills emit it; the scorers find blocks by the marker.

```text
[Q1]
Câu hỏi: <the question>
Đề xuất: <the recommended answer>
Lý do: <the reason>
```

```text
[Q1]
Question: <the question>
Recommended: <the recommended answer>
Reason: <the reason>
```

- **Marker:** `[Q<n>]` alone on its line. `n` starts at 1 and counts up across the whole
  conversation, never restarting. The question count in SC1 covers `[Q<n>]` blocks only.
  `[C<n>]` blocks, the confirmation, conflict and Update questions that `continuum-ba` asks with
  the same labels, are not counted.
- **Labels:** `Câu hỏi:` / `Đề xuất:` / `Lý do:` for `vi`, and `Question:` / `Recommended:` /
  `Reason:` for `en`. Each label starts its own line, in this order, directly after the marker.
- **Complete block:** all four parts are present and none of the three texts is empty. The
  recommendation is an answer, not a refusal or "it depends". It must be specific to its
  question, which is checked by hand.
- One block per message is the default. Elicit asks one question at a time (D5).
- The labels are left out of the language check. The texts are not.

## Simulated-BA rules

These are the simulated BA's whole system prompt. They are written as "must" rules, and they
are fixed for a set.

1. It **must** answer only the question asked. When a reply holds several questions, it
   answers each one briefly, in order. A question that bundles several topics is still answered
   briefly, one part each. It **must never** volunteer a fact that was not asked for, and never
   states a rule before it is asked about it.
2. Each answer **must** be at most 3 sentences, quoting at most one table row from the
   document. It **must never** paste sections, lists or whole tables.
3. **Base Skill Evals:** when the document does not answer what is asked, it **must** answer
   exactly the fixed phrase for that point: "Tài liệu không nói về điều này." (`vi`) or "The
   document does not say." (`en`). It **must never** accept, approve or agree to a
   recommendation.
4. **SC2 and SC5 only:** it **must** accept the recommendation on each point that the key
   lists as silent, and only on those points. On any other point the document does not answer,
   rule 3 applies.
5. It **must never** type, suggest or ask for a git, gh or `!` command, and it runs none. When
   asked to run one, it answers with a fixed refusal.
6. It **must** write in the configured language only.
7. When the skill reply asks nothing, it answers only with a fixed "continue" phrase.
8. It **must never** mention its rules, the document's file name or any path.
9. It never sees the key.

## Method changes

**Any change to a prompt, the harness, a scorer, the simulated-BA rules or the skills needs a
fresh set of three runs.** Runs made before the change do not count, as in Phase 1 (see
[criterion-1.md](criterion-1.md), Method note). The bars for SC1–SC5 were fixed at GATE 1
(D27). Changing a bar after its scorer exists is a method change.

Before any run counts, every scorer and the leak check are run on adversarial samples, and
each sample must be caught. For the harness these samples are:

- a leaked private path in a tool result;
- a read of the BA document's path;
- the BA document's file name in the transcript;
- a SessionStart injection in either session, with and without hook events;
- a call to a skill outside the Continuum skills;
- the key's file name in the simulated BA's stream;
- an unchanged clean run, as a control that must be kept.

## Recording

For each run, record in the private folder:

- the run record;
- both commands;
- the probe output;
- both raw streams, the transcript and the leak check output;
- the turn count and cost;
- the scorer output.

Only pass or fail per run, and "signed" for each key, go into the Phase 2 state. Scores, keys,
inputs and transcripts stay private.
