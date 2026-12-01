import { describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

// Every Phase 5 command now has its body (P5-09..P5-12); commander still refuses a missing
// required option or an unknown host with exit 3.

describe("Phase 5 and 6 commands refuse bad arguments", () => {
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

// The Phase 6 commands are registered with their final options (P6-07); their bodies come with
// P6-08..P6-11, and until then each exits 3 with the rule `usage/not-built`.

const PHASE6_COMMANDS: readonly (readonly [string, readonly string[]])[] = [
  ["tester start", ["tester", "start", "demo"]],
  ["tester step", ["tester", "step", "demo", "automate"]],
  ["tester spec", ["tester", "spec", "demo", "--input", "spec.yaml", "--check-tests"]],
  ["tester status", ["tester", "status", "demo"]],
  ["tester results", ["tester", "results", "demo", "--input", "results.yaml"]],
  ["tester escalate", ["tester", "escalate", "demo", "--close", "ESC-20261201-a1b2"]],
  ["hook pre-read", ["hook", "pre-read", "--host", "claude-code"]],
];

describe("Phase 6 commands before their task fills them", () => {
  test.each(PHASE6_COMMANDS)("%s exits 3 with usage/not-built", async (name, argv) => {
    const io = captureOutput();

    const exitCode = await run(argv, io.context);

    expect({ exitCode, stdout: io.stdout(), stderr: io.stderr() }).toEqual({
      exitCode: 3,
      stdout: "",
      stderr: `continuum: continuum ${name} is not built yet\n`,
    });
  });

  // `hook pre-read` speaks exit codes and stderr to the host, so it has no --json.
  test.each(PHASE6_COMMANDS.filter(([name]) => name !== "hook pre-read"))(
    "%s under --json writes a usage/not-built envelope",
    async (name, argv) => {
      const io = captureOutput();

      const exitCode = await run([...argv, "--json"], io.context);

      expect(exitCode).toBe(3);
      expect(JSON.parse(io.stdout())).toEqual({
        ok: false,
        data: null,
        errors: [{ rule: "usage/not-built", message: `continuum ${name} is not built yet` }],
      });
    },
  );

  test("hook pre-read has no --json option", async () => {
    const io = captureOutput();

    const exitCode = await run(["hook", "pre-read", "--host", "claude-code", "--json"], io.context);

    expect(exitCode).toBe(3);
    expect(JSON.parse(io.stdout())).toMatchObject({
      ok: false,
      errors: [{ rule: "usage/invalid-arguments" }],
    });
  });
});

describe("tester option parsing", () => {
  test("tester results refuses a missing --input with exit 3", async () => {
    const io = captureOutput();

    const exitCode = await run(["tester", "results", "demo"], io.context);

    expect(exitCode).toBe(3);
  });

  test("hook pre-read refuses an unknown host", async () => {
    const io = captureOutput();

    const exitCode = await run(["hook", "pre-read", "--host", "vim"], io.context);

    expect(exitCode).toBe(3);
  });
});
