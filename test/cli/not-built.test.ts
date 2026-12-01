import { describe, expect, test } from "vitest";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

// Every Phase 5 command now has its body (P5-09..P5-12); commander still refuses a missing
// required option or an unknown host with exit 3.

describe("Phase 5 commands refuse bad arguments", () => {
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
