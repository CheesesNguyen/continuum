import { describe, expect, test } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

describe("continuum --version", () => {
  test("prints the package version and exits 0", async () => {
    // Arrange
    const io = captureOutput();

    // Act
    const exitCode = await run(["--version"], io.context);

    // Assert
    expect(exitCode).toBe(0);
    expect(io.stdout()).toBe(`${pkg.version}\n`);
    expect(io.stderr()).toBe("");
  });

  test("exits 3 with a usage error for an unknown command", async () => {
    const io = captureOutput();

    const exitCode = await run(["no-such-command"], io.context);

    expect(exitCode).toBe(3);
    expect(io.stderr()).toMatch(/^error: .*no-such-command/);
  });

  test("prints help listing the program name and exits 0", async () => {
    const io = captureOutput();

    const exitCode = await run(["--help"], io.context);

    expect(exitCode).toBe(0);
    expect(io.stdout()).toContain("Usage: continuum");
  });

  test("prints nothing and exits 0 when run without arguments", async () => {
    const io = captureOutput();

    const exitCode = await run([], io.context);

    expect(exitCode).toBe(0);
    expect(io.stdout()).toBe("");
  });
});

describe("<command> --version", () => {
  test.each([
    ["check --version", ["check", "--version"]],
    ["status -V", ["status", "-V"]],
    ["install claude-code -V", ["install", "claude-code", "-V"]],
    ["install --version", ["install", "--version"]],
    ["export -V", ["export", "-V"]],
    ["decision add x --version", ["decision", "add", "x", "--version"]],
  ])("%s prints the package version and exits 0, as before", async (_name, argv) => {
    // Arrange
    const io = captureOutput();

    // Act
    const exitCode = await run(argv, io.context);

    // Assert
    expect(exitCode).toBe(0);
    expect(io.stdout()).toBe(`${pkg.version}\n`);
    expect(io.stderr()).toBe("");
  });

  test("export kiro-spec takes --contract-version, and --version after it is the root flag", async () => {
    // Arrange
    const own = captureOutput();
    const root = captureOutput();

    // Act
    const ownCode = await run(
      ["export", "kiro-spec", "x", "--contract-version", "v1", "--json"],
      own.context,
    );
    const rootCode = await run(["export", "kiro-spec", "x", "--version"], root.context);

    // Assert: the option reaches the command (it needs a repo); --version prints the version
    expect(ownCode).toBe(3);
    expect(own.stdout()).toContain("usage/no-repo");
    expect(rootCode).toBe(0);
    expect(root.stdout()).toBe(`${pkg.version}\n`);
  });
});
