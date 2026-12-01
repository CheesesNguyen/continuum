import { describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

// The Phase 5 commands are registered with their final options, but their bodies come with later
// tasks (P5-09..P5-12): until then each exits 3 with the rule `usage/not-built`.

const COMMANDS: readonly (readonly [string, readonly string[]])[] = [
  ["dev start", ["dev", "start", "demo"]],
  ["dev plan", ["dev", "plan", "demo", "--input", "plan.yaml"]],
  ["dev resume", ["dev", "resume", "demo"]],
  ["gate brief", ["gate", "brief", "demo"]],
  ["gate record", ["gate", "record", "demo", "--input", "findings.yaml"]],
  ["escalation answer", ["escalation", "answer", "demo", "ESC-0a1b", "--input", "d.yaml"]],
  [
    "verify",
    ["verify", "--base-dir", "b", "--trusted-config", "b/c.yaml", "--changed-files", "c.txt"],
  ],
  ["trace", ["trace", "demo", "AC-001"]],
  ["hook pre-edit", ["hook", "pre-edit", "--host", "claude-code"]],
];

describe("Phase 5 commands before their task fills them", () => {
  test.each(COMMANDS)("%s exits 3 with usage/not-built", async (name, argv) => {
    // Arrange
    const io = captureOutput();

    // Act
    const exitCode = await run(argv, io.context);

    // Assert
    expect({ exitCode, stdout: io.stdout(), stderr: io.stderr() }).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `continuum: continuum ${name} is not built yet\n`,
    });
  });

  // `hook pre-edit` speaks exit codes and stderr to the host, so it has no --json.
  const JSON_COMMANDS = COMMANDS.filter(([name]) => name !== "hook pre-edit");

  test.each(JSON_COMMANDS)(
    "%s under --json writes a usage/not-built envelope",
    async (name, argv) => {
      // Arrange
      const io = captureOutput();

      // Act
      const exitCode = await run([...argv, "--json"], io.context);

      // Assert
      expect(exitCode).toBe(3);
      expect(JSON.parse(io.stdout())).toEqual({
        ok: false,
        data: null,
        errors: [{ rule: "usage/not-built", message: `continuum ${name} is not built yet` }],
      });
    },
  );

  test("verify refuses a missing trusted input with exit 3", async () => {
    const io = captureOutput();

    const exitCode = await run(["verify", "--base-dir", "b"], io.context);

    expect(exitCode).toBe(3);
  });

  test("hook pre-edit refuses an unknown host", async () => {
    const io = captureOutput();

    const exitCode = await run(["hook", "pre-edit", "--host", "vim"], io.context);

    expect(exitCode).toBe(3);
  });
});
