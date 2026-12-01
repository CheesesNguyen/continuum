import { describe, expect, test } from "vitest";
import {
  HOOK_TESTER_TEST_PROTECTED,
  checkTesterPath,
  isTesterTestPath,
  testerPathMessage,
} from "../../src/gate/tester-paths.ts";

// The protected Tester tests folder (DEV-04, SC4): pure path checks, no file system access.

const ROOT = "/repo";
const DIR = "tests/continuum/";

describe("isTesterTestPath", () => {
  test.each([
    ["tests/continuum/login.test.ts", true],
    ["tests/continuum/a/b/c.test.ts", true],
    ["src/login.ts", false],
    ["tests/unit/login.test.ts", false],
    ["tests/continuum-extra/x.ts", false],
    ["tests/continuumx", false],
    ["tests", false],
  ])("%s -> %s", (path, expected) => {
    expect(isTesterTestPath(path, DIR)).toBe(expected);
  });

  test("the folder itself counts, with or without a trailing slash", () => {
    expect(isTesterTestPath("tests/continuum", DIR)).toBe(true);
    expect(isTesterTestPath("tests/continuum/", DIR)).toBe(true);
    expect(isTesterTestPath("tests/continuum/x.ts", "tests/continuum")).toBe(true);
  });

  test("letter case never hides a path (case-insensitive file systems)", () => {
    expect(isTesterTestPath("Tests/Continuum/login.test.ts", DIR)).toBe(true);
    expect(isTesterTestPath("TESTS/CONTINUUM", DIR)).toBe(true);
    expect(isTesterTestPath("tests/continuum/x.ts", "Tests/Continuum/")).toBe(true);
  });

  test("a letter that full case folding maps to ASCII never hides a path", () => {
    // APFS puts `teſts/` (long s) in the same folder as `tests/`.
    expect(isTesterTestPath("teſts/continuum/x.ts", DIR)).toBe(true);
    expect(isTesterTestPath("tests/Kontinuum/x.ts", "tests/kontinuum/")).toBe(true);
  });

  test("Unicode normalisation never hides a path (NFC and NFD name one folder)", () => {
    expect(isTesterTestPath("tests/café/x.ts", "tests/café/")).toBe(true);
    expect(isTesterTestPath("tests/café/x.ts", "tests/café/")).toBe(true);
  });

  test("a .. segment is resolved before comparing", () => {
    expect(isTesterTestPath("src/../tests/continuum/x.ts", DIR)).toBe(true);
    expect(isTesterTestPath("tests/continuum/../unit/x.ts", DIR)).toBe(false);
  });

  test("empty segments and ./ are ignored", () => {
    expect(isTesterTestPath("./tests//continuum/x.ts", DIR)).toBe(true);
  });

  test("a .. above the repo root is not inside the folder", () => {
    expect(isTesterTestPath("../tests/continuum/x.ts", DIR)).toBe(false);
  });

  test("a dir of the repo root protects every path", () => {
    expect(isTesterTestPath("src/a.ts", "./")).toBe(true);
  });
});

describe("checkTesterPath", () => {
  test("a path inside the folder is protected", () => {
    expect(checkTesterPath("/repo/tests/continuum/a.test.ts", ROOT, DIR)).toEqual({
      protected: true,
      path: "tests/continuum/a.test.ts",
    });
  });

  test("a relative path is resolved against the repo root", () => {
    expect(checkTesterPath("tests/continuum/a.test.ts", ROOT, DIR).protected).toBe(true);
    expect(checkTesterPath("src/a.ts", ROOT, DIR)).toEqual({ protected: false, path: "src/a.ts" });
  });

  test("a relative path that leaves the repo and comes back in is still protected", () => {
    expect(checkTesterPath("../repo/tests/continuum/a.ts", ROOT, DIR)).toEqual({
      protected: true,
      path: "tests/continuum/a.ts",
    });
    expect(checkTesterPath("../tests/continuum/a.ts", ROOT, DIR)).toEqual({ protected: false });
  });

  test("an absolute path outside the repo is not protected", () => {
    expect(checkTesterPath("/etc/passwd", ROOT, DIR)).toEqual({ protected: false });
    expect(checkTesterPath("/repo-other/tests/continuum/a.ts", ROOT, DIR)).toEqual({
      protected: false,
    });
  });

  test("a .. that climbs out of the repo is not protected, one that stays inside is resolved", () => {
    expect(checkTesterPath("/repo/../other/tests/continuum/a.ts", ROOT, DIR).protected).toBe(false);
    expect(checkTesterPath("/repo/src/../tests/continuum/a.ts", ROOT, DIR).protected).toBe(true);
  });

  test("the folder itself, with a trailing slash, and other letter case are protected", () => {
    expect(checkTesterPath("/repo/tests/continuum/", ROOT, DIR).protected).toBe(true);
    expect(checkTesterPath("/REPO/Tests/continuum/a.ts", "/repo", DIR).protected).toBe(true);
  });

  test("a root given with a trailing slash works", () => {
    expect(checkTesterPath("/repo/tests/continuum/a.ts", "/repo/", DIR).protected).toBe(true);
  });

  test("an empty path is not protected", () => {
    expect(checkTesterPath("", ROOT, DIR)).toEqual({ protected: false });
  });
});

describe("testerPathMessage", () => {
  test("names the code, the path and the folder", () => {
    const message = testerPathMessage("tests/continuum/a.test.ts", DIR);

    expect(HOOK_TESTER_TEST_PROTECTED).toBe("hook/tester-test-protected");
    expect(message).toContain("tests/continuum/a.test.ts");
    expect(message).toContain(DIR);
  });
});
