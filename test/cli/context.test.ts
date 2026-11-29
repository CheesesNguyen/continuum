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
