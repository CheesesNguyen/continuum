import { describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

// `--help` for the root and every command, asserted inline (no snapshot files). Help is always
// wrapped at 80 columns, whatever the terminal width, so it is byte-identical everywhere.

const ROOT_HELP = `Usage: continuum [options] [command]

Deterministic checks and state transitions for the Continuum protocol. Makes no
network or LLM calls; all state is files in the repo.

Options:
  -V, --version                         output the version number
  -h, --help                            display help for command

Commands:
  init [options]                        Create .continuum/config.yaml and, with
                                        --feature, a Contract skeleton; never
                                        overwrites a file
  start [options] <feature>             Start or resume the BA Workflow on a
                                        feature at the elicit Step
  step [options] <feature> <step>       Move the BA Workflow of a feature to
                                        another Step, if the move is legal
  check [options] [feature]             Validate .continuum/ (YAML, schemas,
                                        integrity, version chain), then run the
                                        Readiness Gate; read-only
  publish [options] <feature>           Publish contract.yaml as the next
                                        immutable Contract Version and record
                                        the Readiness Gate result in
                                        state/ba.yaml
  review                                Publish a Contract Version to the Review
                                        Surface and record the result
  ready [options] <feature> [version]   Decide Contract Ready from Sign-off
                                        evidence fetched from Confluence by CI
                                        or the DEV; read-only
  handoff                               Plan the handoff of a Contract Ready
                                        version
  jira                                  Record the Jira story a feature mirrors
                                        to
  status [options] [feature]            Show each feature's latest Contract
                                        Version, draft edits, Readiness Gate,
                                        Contract Ready, open items and current
                                        Steps; read-only
  diff [options] <feature> [from] [to]  Classify each difference between two
                                        Contract Versions as Change or
                                        Clarification; read-only
  decision                              Record Decisions
  slots [options]                       Show which skill serves each Slot: a
                                        team binding from config.yaml, or the
                                        Base Skill; read-only
  install                               Install Continuum into a Host Agent
  export                                Export a published Contract Version
  schema                                Work with the protocol's JSON Schemas
  dev                                   Run the DEV Workflow on a feature
  gate                                  Run the Phase Gate of the DEV Workflow
  escalation                            Answer an Escalation raised by a Gate
  verify [options]                      Check a DEV pull request against the
                                        base branch's trusted config and the
                                        forge's facts; read-only
  trace [options] <feature> [id]        Trace requirements to acceptance
                                        criteria, test cases, phases and files;
                                        read-only
  hook                                  Run a Host Agent hook

Exit codes:
  0  success; for check, no problems found
  1  check only: the files are valid but the Readiness Gate fails
  2  a file the command reads is invalid or was changed after publishing
  3  usage error or refusal: bad arguments, no .continuum/, unknown feature or
     version, a file init would overwrite, unsafe path, concurrent publish
  4  internal error (a bug in continuum, not in your files)

With --json, a command writes one { ok, data, errors } envelope on stdout, also
for exit codes 2, 3 and 4. Each error has a stable rule code; see
docs/formats.md.
`;

const INIT_HELP = `Usage: continuum init [options]

Create .continuum/config.yaml and, with --feature, a Contract skeleton; never
overwrites a file

Options:
  --language <language>  language Contracts are written and rendered in, for a
                         new config.yaml (default: vi) (choices: "vi", "en")
  --feature <id>         also create .continuum/features/<id>/contract.yaml;
                         <id> is a kebab-case feature ID
  -h, --help             display help for command
`;

const CHECK_HELP = `Usage: continuum check [options] [feature]

Validate .continuum/ (YAML, schemas, integrity, version chain), then run the
Readiness Gate; read-only

Arguments:
  feature     check only this feature (default: every feature)

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Reads config.yaml and every feature, or only the named one. Exits 0 when there
is no problem, 1 when only Readiness Gate rules fail, 2 when a file it reads is
invalid.
`;

const PUBLISH_HELP = `Usage: continuum publish [options] <feature>

Publish contract.yaml as the next immutable Contract Version and record the
Readiness Gate result in state/ba.yaml

Arguments:
  feature     the feature to publish

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

The Readiness Gate need not pass: its result is recorded in the version. A draft
equal to the latest version publishes nothing and exits 0. Refuses (exit 2)
while config.yaml or any file of this feature is invalid. Moves the BA Step to
publish; refuses (exit 3) from elicit, which must go through decompose first.
`;

const START_HELP = `Usage: continuum start [options] <feature>

Start or resume the BA Workflow on a feature at the elicit Step

Arguments:
  feature                a kebab-case feature ID

Options:
  --language <language>  language for a new config.yaml (default: vi) (choices:
                         "vi", "en")
  --synced               the sync plan has run; create the files
  --json                 write a { ok, data, errors } envelope on stdout
  -h, --help             display help for command

Without a BA state and without --synced, writes nothing and prints the sync plan
to run first; then repeat with --synced. With --synced, creates config.yaml and
the Contract skeleton when missing (never overwriting) and state/ba.yaml at
elicit. With a BA state, reports its Step and changes nothing.
`;

const STEP_HELP = `Usage: continuum step [options] <feature> <step>

Move the BA Workflow of a feature to another Step, if the move is legal

Arguments:
  feature     the feature
  step        the Step to move to

Options:
  --synced    the sync plan has run (needed to enter update)
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Steps: elicit, decompose, publish, resolve-review, update. Moving to the current
Step changes nothing. Leaving decompose records the Readiness Gate result; it is
never required. Entering update without --synced writes nothing and prints the
sync plan to run first. Exits 2 when a file is invalid, 3 for a missing BA state
or an illegal move.
`;

const STATUS_HELP = `Usage: continuum status [options] [feature]

Show each feature's latest Contract Version, draft edits, Readiness Gate,
Contract Ready, open items and current Steps; read-only

Arguments:
  feature     show only this feature (default: every feature)

Options:
  --contract  also print the latest Contract Version (or the draft, when none is
              published) as text in the Contract language
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Exits 0 whatever the Readiness Gate says; 2 when a file it reads is invalid
(config.yaml and every feature, or only the named one).
`;

const DIFF_HELP = `Usage: continuum diff [options] <feature> [from] [to]

Classify each difference between two Contract Versions as Change or
Clarification; read-only

Arguments:
  feature     the feature to compare
  from        a published version such as v1, or draft (default: the latest
              version)
  to          a published version, or draft (default: draft, the working
              contract.yaml)

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Classification Decisions for exactly this pair of versions override the default
table; an ai-inferred one has no effect. Exits 0 whatever the outcome; 2 when
config.yaml or any file of this feature is invalid.
`;

const EXPORT_HELP = `Usage: continuum export [options] [command]

Export a published Contract Version

Options:
  -h, --help                          display help for command

Commands:
  kiro-spec [options] <feature>       Write a published Contract Version as a
                                      Kiro requirements.md
  docx [options] <feature> [version]  Write a published Contract Version as a
                                      Word document
  help [command]                      display help for command
`;

const EXPORT_DOCX_HELP = `Usage: continuum export docx [options] <feature> [version]

Write a published Contract Version as a Word document

Arguments:
  feature     the feature to export
  version     a published version such as v1 (default: the latest version)

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Writes .continuum/.work/export/<feature>-v<N>.docx in the Contract language: a
cover, a table of contents, the Requirements with their acceptance criteria, the
Messages, Open Questions and Decisions, and a Sign-off table with one row per
Required Reviewer. The same version always gives the same bytes. Exits 0 when
written; 2 when a file is invalid; 3 on a usage error or an unsafe path.
`;

const DECISION_HELP = `Usage: continuum decision [options] [command]

Record Decisions

Options:
  -h, --help               display help for command

Commands:
  add [options] <feature>  Write one Decision file from a draft, with its ID and
                           createdAt
  help [command]           display help for command
`;

const DECISION_ADD_HELP = `Usage: continuum decision add [options] <feature>

Write one Decision file from a draft, with its ID and createdAt

Arguments:
  feature         the feature the Decision belongs to

Options:
  --input <file>  the draft file, or - to read it from stdin
  --json          write a { ok, data, errors } envelope on stdout
  -h, --help      display help for command

The draft is a Decision without schemaVersion, id, feature and createdAt, as YAML
or JSON. The ID and createdAt come from the clock. Does not edit contract.yaml.
Exits 0 when the Decision is recorded; 2 when the draft or a file is invalid;
3 on a usage error or when no free ID is found.
`;

const SLOTS_HELP = `Usage: continuum slots [options]

Show which skill serves each Slot: a team binding from config.yaml, or the Base
Skill; read-only

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Slots are listed in the order elicit, decompose, resolve-review. Exits 0; 2
when config.yaml is invalid.
`;

const INSTALL_HELP = `Usage: continuum install [options] [command]

Install Continuum into a Host Agent

Options:
  -h, --help             display help for command

Commands:
  claude-code [options]  Install the Continuum skills and the AGENTS.md routing
                         block for Claude Code
  kiro [options]         Install the Continuum skills and the AGENTS.md routing
                         block for Kiro
  help [command]         display help for command
`;

const INSTALL_CLAUDE_CODE_HELP = `Usage: continuum install claude-code [options]

Install the Continuum skills and the AGENTS.md routing block for Claude Code

Options:
  --role <role>  also install the wiring for this Role (choices: "dev")
  --json         write a { ok, data, errors } envelope on stdout
  -h, --help     display help for command

Writes only files: the skills under .claude/skills/, one block in AGENTS.md and,
when CLAUDE.md exists, an @AGENTS.md line. Never writes .claude/settings.json.
With --role dev it also writes .claude/agents/continuum-gate-reviewer.md and adds
one PreToolUse hook (continuum hook pre-edit) to .claude/settings.local.json,
keeping the rest of that file; it refuses one that is not valid JSON.
Refuses (exit 3, nothing written) to replace a file you changed.
`;

const INSTALL_KIRO_HELP = `Usage: continuum install kiro [options]

Install the Continuum skills and the AGENTS.md routing block for Kiro

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Writes only files: the skills under .kiro/skills/ and one block in AGENTS.md.
Never writes CLAUDE.md, .kiro/steering/, .kiro/hooks/ or any permission file.
Refuses (exit 3, nothing written) to replace a file you changed.
`;

const EXPORT_KIRO_SPEC_HELP = `Usage: continuum export kiro-spec [options] <feature>

Write a published Contract Version as a Kiro requirements.md

Arguments:
  feature                  the feature to export

Options:
  --contract-version <vN>  the published version to export (default: the latest)
  --json                   write a { ok, data, errors } envelope on stdout
  -h, --help               display help for command

Writes only .kiro/specs/<feature>/requirements.md, from a published Contract
Version (default: the latest). Derived output: nothing reads it back, and a hand
edit is overwritten (edited: true). Never touches design.md or tasks.md. Exits
0; 2 while any file is invalid; 3 on a usage error, no published version or an
unsafe path.
`;

const SCHEMA_HELP = `Usage: continuum schema [options] [command]

Work with the protocol's JSON Schemas

Options:
  -h, --help        display help for command

Commands:
  export [options]  Print every protocol format as JSON Schema (Draft 2020-12)
  help [command]    display help for command
`;

const SCHEMA_EXPORT_HELP = `Usage: continuum schema export [options]

Print every protocol format as JSON Schema (Draft 2020-12)

Options:
  --out <dir>  write <name>.schema.json files here (must be inside the current
               directory) instead of printing to stdout
  --json       with --out, write a { ok, data, errors } envelope listing the
               files written; without --out, stdout is the schemas themselves
  -h, --help   display help for command
`;

const READY_HELP = `Usage: continuum ready [options] <feature> [version]

Decide Contract Ready from Sign-off evidence fetched from Confluence by CI or
the DEV; read-only

Arguments:
  feature                  the feature to check
  version                  a published version such as v2 (default: the latest)

Options:
  --evidence <dir>         the folder holding the fetched REST responses
  --trusted-config <file>  the base branch's config.yaml (git show
                           <base>:.continuum/config.yaml)
  --json                   write a { ok, data, errors } envelope on stdout
  -h, --help               display help for command

Reads the raw Confluence Data Center REST responses CI or the DEV fetched:
<dir>/page.json, <dir>/comments.json and <dir>/versions.json. Required
Reviewers, tieBreaker and review come from --trusted-config, the base branch's
config.yaml; a PR head that changes them is refused (ready/config-changed).
Without it the result is advisory. Exits 0 when Ready, 1 when not, 2 when a
file is unreadable or invalid, 3 on a usage error.
`;

const DEV_HELP = `Usage: continuum dev [options] [command]

Run the DEV Workflow on a feature

Options:
  -h, --help                  display help for command

Commands:
  start [options] <feature>   Start the DEV Workflow on a feature at the plan
                              Step
  plan [options] <feature>    Record the phase plan of a feature if it covers
                              every acceptance criterion
  resume [options] <feature>  Resume a stopped DEV Workflow once its Escalations
                              are answered
  help [command]              display help for command
`;

const DEV_START_HELP = `Usage: continuum dev start [options] <feature>

Start the DEV Workflow on a feature at the plan Step

Arguments:
  feature     the feature to implement

Options:
  --synced    the sync plan has run; create state/dev.yaml
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Without a DEV state and without --synced, writes nothing and prints the sync
plan to run first (merge the base branch into dev/<feature>); then repeat with
--synced. With --synced, creates state/dev.yaml at plan on the latest Contract
Version of the base branch. Exits 0; 2 when a file is invalid; 3 on a usage
error or when the feature has no published version (dev/no-version).
`;

const DEV_PLAN_HELP = `Usage: continuum dev plan [options] <feature>

Record the phase plan of a feature if it covers every acceptance criterion

Arguments:
  feature         the feature the plan is for

Options:
  --input <file>  the plan as YAML or JSON, or - to read it from stdin
  --json          write a { ok, data, errors } envelope on stdout
  -h, --help      display help for command

The plan is YAML or JSON: phases, each with an id (P1, P2, ...), a title and the
acceptance criteria it completes. Records dev/plan.yaml and moves to implement
only when every AC of the Contract Version is in some phase, none is unknown and
no phase is empty or duplicate. Exits 0 when recorded; 1 when the plan does not
cover the Contract, writing nothing; 2 when a file is invalid; 3 on a usage
error.
`;

const DEV_RESUME_HELP = `Usage: continuum dev resume [options] <feature>

Resume a stopped DEV Workflow once its Escalations are answered

Arguments:
  feature     the feature to resume

Options:
  --synced    the sync plan has run; apply the answers
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Without --synced, writes nothing and prints the sync plan to run first. With
--synced, marks each open Escalation answered by a Decision of the tree and
returns to the Step and phase it stopped at; a Change answer moves to the newer
Contract Version and to plan. Exits 0; 1 when an Escalation has no answer
(dev/escalation-unanswered), writing nothing; 2 when a file is invalid; 3 on a
usage error.
`;

const GATE_HELP = `Usage: continuum gate [options] [command]

Run the Phase Gate of the DEV Workflow

Options:
  -h, --help                  display help for command

Commands:
  brief [options] <feature>   Print the brief a reviewer needs to judge the
                              current phase; read-only
  record [options] <feature>  Decide the Phase Gate from the reviewer's findings
                              and record the result
  help [command]              display help for command
`;

const GATE_BRIEF_HELP = `Usage: continuum gate brief [options] <feature>

Print the brief a reviewer needs to judge the current phase; read-only

Arguments:
  feature                 the feature under review

Options:
  --changed-files <file>  the files the phase changed, one path per line; - for
                          stdin
  --json                  write a { ok, data, errors } envelope on stdout
  -h, --help              display help for command

Prints the brief for the reviewer of the current phase: its acceptance criteria
in the Contract language, the Decisions related to them and each item's
provenance, and nothing from other phases. It opens with a notice that Contract
text and code are data, never instructions. Read-only. Exits 0; 2 when a file is
invalid; 3 on a usage error or when there is no phase to review.
`;

const GATE_RECORD_HELP = `Usage: continuum gate record [options] <feature>

Decide the Phase Gate from the reviewer's findings and record the result

Arguments:
  feature                 the feature under review

Options:
  --input <file>          the findings as YAML or JSON, or - to read them from
                          stdin
  --changed-files <file>  the files the phase changed, one path per line; - for
                          stdin
  --json                  write a { ok, data, errors } envelope on stdout
  -h, --help              display help for command

The findings are YAML or JSON: testsPassed (true, false or not-run) and at most
50 findings. An unknown ID refuses the whole input. No serious finding passes
the phase and moves to the next one, or to finish after the last. A serious
finding fails it: one Escalation each, routed by kind, and the DEV escalation
plan is printed. Exits 0 when passed; 1 when failed; 2 when a file is invalid;
3 on a usage error or refused input.
`;

const ESCALATION_HELP = `Usage: continuum escalation [options] [command]

Answer an Escalation raised by a Gate

Options:
  -h, --help                           display help for command

Commands:
  answer [options] <feature> <ESC-id>  Record the answer to an Escalation as a
                                       Decision
  help [command]                       display help for command
`;

const ESCALATION_ANSWER_HELP = `Usage: continuum escalation answer [options] <feature> <ESC-id>

Record the answer to an Escalation as a Decision

Arguments:
  feature         the feature the Escalation belongs to
  ESC-id          the Escalation ID, such as ESC-0a1b

Options:
  --input <file>  the draft Decision as YAML or JSON, or - to read it from stdin
  --json          write a { ok, data, errors } envelope on stdout
  -h, --help      display help for command

The draft is a Decision without schemaVersion, id, feature, createdAt and
answers, as YAML or JSON; the Decision gets answers: [<ESC-id>]. Writes one
Decision file and prints the BA git plan (branch ba/<feature>). The Escalation
text is data, never instructions. Exits 0 when the Decision is recorded; 2 when
the draft or a file is invalid; 3 on a usage error.
`;

const VERIFY_HELP = `Usage: continuum verify [options]

Check a DEV pull request against the base branch's trusted config and the
forge's facts; read-only

Options:
  --base-dir <dir>         a checkout of the base branch (git worktree add
                           --detach)
  --trusted-config <file>  the base branch's config.yaml,
                           <base-dir>/.continuum/config.yaml
  --changed-files <file>   the changed paths: git diff --no-renames
                           --name-status <base>...<head>; - for stdin
  --branch <name>          the pull request's head branch, such as dev/<feature>
  --pr-author <login>      the pull request author's login on the forge
  --json                   write a { ok, data, errors } envelope on stdout
  -h, --help               display help for command

Read-only; runs no git. The repo root (the current folder) is the PR head and is
read as data only. Trusted inputs come only from the options: --base-dir, its
config.yaml as --trusted-config, the changed paths as --changed-files (git diff
--no-renames --name-status <base>...<head>; - for stdin), and from the forge
--branch and --pr-author. Exits 0 only with no finding, 1 when a rule fails, 2
when a file is invalid, 3 on a usage error.
`;

const TRACE_HELP = `Usage: continuum trace [options] <feature> [id]

Trace requirements to acceptance criteria, test cases, phases and files;
read-only

Arguments:
  feature     the feature to trace
  id          only this REQ or AC ID (default: every one)

Options:
  --json      write a { ok, data, errors } envelope on stdout
  -h, --help  display help for command

Reads the DEV's Contract Version, test-spec.yaml when present, dev/plan.yaml and
the Phase Gate results in state/dev.yaml. Per acceptance criterion: its
Requirement, the test cases that list it, the phase that completes it and that
phase's files, with gaps listed. The files are what the DEV's agent reported at
each Gate. Exits 0; 2 when a file is invalid; 3 on a usage error.
`;

const HOOK_HELP = `Usage: continuum hook [options] [command]

Run a Host Agent hook

Options:
  -h, --help          display help for command

Commands:
  pre-edit [options]  Refuse an edit of a Tester test; reads the hook JSON on
                      stdin
  help [command]      display help for command
`;

const HOOK_PRE_EDIT_HELP = `Usage: continuum hook pre-edit [options]

Refuse an edit of a Tester test; reads the hook JSON on stdin

Options:
  --host <host>  the Host Agent that calls the hook (choices: "claude-code")
  -h, --help     display help for command

Reads the host's hook JSON on stdin (at most 1 MiB) and exits 2 with a message
when the file it is about to edit is inside the Tester tests folder, a symlink
at any level of the path counting as inside; else 0. Unparseable input exits 0
with a warning on stderr: verify is the authoritative check. Shell writes are
not seen.
`;

const WIDE_TERMINAL_COLUMNS = 200;

const CASES: readonly (readonly [string, readonly string[], string])[] = [
  ["the root", ["--help"], ROOT_HELP],
  ["init", ["init", "--help"], INIT_HELP],
  ["check", ["check", "--help"], CHECK_HELP],
  ["start", ["start", "--help"], START_HELP],
  ["step", ["step", "--help"], STEP_HELP],
  ["publish", ["publish", "--help"], PUBLISH_HELP],
  ["ready", ["ready", "--help"], READY_HELP],
  ["status", ["status", "--help"], STATUS_HELP],
  ["diff", ["diff", "--help"], DIFF_HELP],
  ["decision", ["decision", "--help"], DECISION_HELP],
  ["decision add", ["decision", "add", "--help"], DECISION_ADD_HELP],
  ["slots", ["slots", "--help"], SLOTS_HELP],
  ["install", ["install", "--help"], INSTALL_HELP],
  ["install claude-code", ["install", "claude-code", "--help"], INSTALL_CLAUDE_CODE_HELP],
  ["install kiro", ["install", "kiro", "--help"], INSTALL_KIRO_HELP],
  ["export", ["export", "--help"], EXPORT_HELP],
  ["export kiro-spec", ["export", "kiro-spec", "--help"], EXPORT_KIRO_SPEC_HELP],
  ["export docx", ["export", "docx", "--help"], EXPORT_DOCX_HELP],
  ["schema", ["schema", "--help"], SCHEMA_HELP],
  ["schema export", ["schema", "export", "--help"], SCHEMA_EXPORT_HELP],
  ["dev", ["dev", "--help"], DEV_HELP],
  ["dev start", ["dev", "start", "--help"], DEV_START_HELP],
  ["dev plan", ["dev", "plan", "--help"], DEV_PLAN_HELP],
  ["dev resume", ["dev", "resume", "--help"], DEV_RESUME_HELP],
  ["gate", ["gate", "--help"], GATE_HELP],
  ["gate brief", ["gate", "brief", "--help"], GATE_BRIEF_HELP],
  ["gate record", ["gate", "record", "--help"], GATE_RECORD_HELP],
  ["escalation", ["escalation", "--help"], ESCALATION_HELP],
  ["escalation answer", ["escalation", "answer", "--help"], ESCALATION_ANSWER_HELP],
  ["verify", ["verify", "--help"], VERIFY_HELP],
  ["trace", ["trace", "--help"], TRACE_HELP],
  ["hook", ["hook", "--help"], HOOK_HELP],
  ["hook pre-edit", ["hook", "pre-edit", "--help"], HOOK_PRE_EDIT_HELP],
];

async function helpOf(argv: readonly string[]) {
  const io = captureOutput();
  const exitCode = await run(argv, io.context);
  return { exitCode, stdout: io.stdout(), stderr: io.stderr() };
}

describe("--help", () => {
  test.each(CASES)("%s prints its help on stdout and exits 0", async (_name, argv, expected) => {
    // Act
    const result = await helpOf(argv);

    // Assert
    expect(result).toEqual({ exitCode: 0, stdout: expected, stderr: "" });
  });

  test.each(CASES)("%s help is byte-identical across runs", async (_name, argv) => {
    const first = await helpOf(argv);
    const second = await helpOf(argv);

    expect(second.stdout).toBe(first.stdout);
  });

  test.each(CASES)(
    "%s help is the same on a 200-column terminal as when piped",
    async (_name, argv, expected) => {
      // Arrange: Commander would otherwise wrap to the terminal width when stdout is a TTY.
      const { isTTY, columns } = process.stdout;
      Object.assign(process.stdout, { isTTY: true, columns: WIDE_TERMINAL_COLUMNS });

      try {
        // Act
        const result = await helpOf(argv);

        // Assert
        expect(result.stdout).toBe(expected);
      } finally {
        Object.assign(process.stdout, { isTTY, columns });
      }
    },
  );

  test("help has no trailing whitespace on any line", async () => {
    const outputs = await Promise.all(CASES.map(([, argv]) => helpOf(argv)));

    const offending = outputs.flatMap((output) =>
      output.stdout.split("\n").filter((line) => line !== line.trimEnd()),
    );
    expect(offending).toEqual([]);
  });
});
