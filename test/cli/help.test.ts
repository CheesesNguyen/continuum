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
  check [options] [feature]             Validate .continuum/ (YAML, schemas,
                                        integrity, version chain), then run the
                                        Readiness Gate; read-only
  publish [options] <feature>           Publish contract.yaml as the next
                                        immutable Contract Version and record
                                        the Readiness Gate result in
                                        state/ba.yaml
  status [options] [feature]            Show each feature's latest Contract
                                        Version, draft edits, Readiness Gate,
                                        Contract Ready, open items and current
                                        Steps; read-only
  diff [options] <feature> [from] [to]  Classify each difference between two
                                        Contract Versions as Change or
                                        Clarification; read-only
  schema                                Work with the protocol's JSON Schemas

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
while config.yaml or any file of this feature is invalid.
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

const WIDE_TERMINAL_COLUMNS = 200;

const CASES: readonly (readonly [string, readonly string[], string])[] = [
  ["the root", ["--help"], ROOT_HELP],
  ["init", ["init", "--help"], INIT_HELP],
  ["check", ["check", "--help"], CHECK_HELP],
  ["publish", ["publish", "--help"], PUBLISH_HELP],
  ["status", ["status", "--help"], STATUS_HELP],
  ["diff", ["diff", "--help"], DIFF_HELP],
  ["schema", ["schema", "--help"], SCHEMA_HELP],
  ["schema export", ["schema", "export", "--help"], SCHEMA_EXPORT_HELP],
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
