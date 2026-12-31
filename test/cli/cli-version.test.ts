import { afterEach, describe, expect, test, vi } from "vitest";
import pkg from "../../package.json" with { type: "json" };
import { buildIdFrom, formatVersion } from "../../src/cli/cli-version.ts";
import { run } from "../../src/cli/main.ts";
import { captureOutput } from "../helpers/capture.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildIdFrom: what git said at build time", () => {
  test.each([
    ["a clean tree", "dbc8296\n", "", "dbc8296"],
    ["a modified file", "dbc8296\n", " M src/a.ts\n", "dbc8296.dirty"],
    ["an untracked file", "dbc8296\n", "?? new.ts\n", "dbc8296.dirty"],
    ["no commit", undefined, "", "unknown"],
    ["an empty commit", "\n", "", "unknown"],
    ["no status", "dbc8296\n", undefined, "unknown"],
  ])("%s", (_name, commit, status, expected) => {
    expect(buildIdFrom(commit, status)).toBe(expected);
  });
});

describe("formatVersion", () => {
  test("is the package version alone when run from source", () => {
    expect(formatVersion("0.1.0", undefined)).toBe("0.1.0");
  });

  test.each(["dbc8296", "dbc8296.dirty", "unknown"])("appends +%s", (buildId) => {
    expect(formatVersion("0.1.0", buildId)).toBe(`0.1.0+${buildId}`);
  });
});

describe("continuum --version of a compiled binary", () => {
  test("prints the build ID the compile step defined", async () => {
    // Arrange: `bun build --define` replaces this name; a global stands in for it here
    vi.stubGlobal("CONTINUUM_BUILD_ID", "dbc8296.dirty");
    const io = captureOutput();

    // Act
    const exitCode = await run(["--version"], io.context);

    // Assert
    expect(exitCode).toBe(0);
    expect(io.stdout()).toBe(`${pkg.version}+dbc8296.dirty\n`);
  });
});
