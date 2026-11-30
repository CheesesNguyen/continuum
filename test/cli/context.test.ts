import { Readable } from "node:stream";
import { afterEach, describe, expect, test, vi } from "vitest";
import { processContext } from "../../src/cli/context.ts";
import { run } from "../../src/cli/main.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("processContext", () => {
  test("uses the process working directory and writes to stdout and stderr", () => {
    const out = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const err = vi.spyOn(process.stderr, "write").mockReturnValue(true);

    const context = processContext();
    context.writeOut("hello");
    context.writeErr("oops");

    expect(context.cwd).toBe(process.cwd());
    expect(out).toHaveBeenCalledWith("hello");
    expect(err).toHaveBeenCalledWith("oops");
  });
});

describe("processContext().readStdin", () => {
  test("joins every chunk of standard input as UTF-8", async () => {
    // Arrange
    const stream = Readable.from([Buffer.from("tiếng "), Buffer.from("Việt\n")]);
    vi.spyOn(process, "stdin", "get").mockReturnValue(stream as unknown as typeof process.stdin);

    // Act
    const text = await processContext().readStdin?.();

    // Assert
    expect(text).toBe("tiếng Việt\n");
  });
});

describe("run", () => {
  test("reports an internal error and exits 4 when a command throws unexpectedly", async () => {
    const errors: string[] = [];
    const context = {
      cwd: process.cwd(),
      writeOut: () => {
        throw new Error("stdout closed");
      },
      writeErr: (text: string) => errors.push(text),
    };

    const exitCode = await run(["--version"], context);

    expect(exitCode).toBe(4);
    expect(errors.join("")).toBe("continuum: internal error: stdout closed\n");
  });
});

describe("run — control characters on stderr", () => {
  /** C0 controls other than LF, DEL, C1 controls and bidi overrides: none may reach stderr raw. */
  const RAW_CONTROL = new RegExp(
    String.raw`[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]`,
  );

  function captured() {
    const out: string[] = [];
    const err: string[] = [];
    const context = {
      cwd: process.cwd(),
      writeOut: (text: string) => out.push(text),
      writeErr: (text: string) => err.push(text),
    };
    return { context, stdout: () => out.join(""), stderr: () => err.join("") };
  }

  test("an unknown command holding ESC and BEL is echoed escaped", async () => {
    // Arrange
    const io = captured();

    // Act
    const exitCode = await run(["\u001b]0;pwn\u0007"], io.context);

    // Assert
    expect(exitCode).toBe(3);
    expect(io.stderr()).not.toMatch(RAW_CONTROL);
    expect(io.stderr()).toContain("\\u{1B}]0;pwn\\u{07}");
  });

  test("an unknown option holding ESC is echoed escaped", async () => {
    const io = captured();

    const exitCode = await run(["check", "--\u001b[31m"], io.context);

    expect(exitCode).toBe(3);
    expect(io.stderr()).not.toMatch(RAW_CONTROL);
    expect(io.stderr()).toContain("\\u{1B}[31m");
  });

  test("an internal error message is escaped", async () => {
    const io = captured();
    const context = {
      ...io.context,
      writeOut: () => {
        throw new Error("boom \u001b[2J\u202e");
      },
    };

    const exitCode = await run(["--version"], context);

    expect(exitCode).toBe(4);
    expect(io.stderr()).toBe("continuum: internal error: boom \\u{1B}[2J\\u{202E}\n");
  });
});
