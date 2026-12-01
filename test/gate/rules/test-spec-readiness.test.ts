import { describe, expect, test } from "vitest";
import {
  checkAutomationLink,
  checkReviewed,
  checkTestSpecReadiness,
  LLM_SDK_JS_PACKAGES,
  LLM_SDK_PY_MODULES,
  testsUnreadable,
} from "../../../src/gate/rules/test-spec-readiness.ts";
import type { Contract } from "../../../src/schemas/contract.ts";
import type { TestCase, TestSpec } from "../../../src/schemas/test-spec.ts";

// SC1 (coverage), SC2 (automation link) and SC5 (model-judged heuristic). Pure: a Test Spec, a
// Contract Version and the text of the Tester test files.

const ac = (id: string) => ({
  id,
  pattern: "ubiquitous" as const,
  response: "do it",
  provenance: "stated" as const,
});

const CONTRACT: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-001.AC-01"), ac("REQ-001.AC-02")],
    },
    {
      id: "REQ-002",
      kind: "constraint",
      provenance: "stated",
      acceptanceCriteria: [ac("REQ-002.AC-01")],
    },
  ],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
};

const testCase = (id: string, acs: string[], automated?: boolean): TestCase => ({
  id,
  acs,
  kind: "happy",
  title: "A case",
  steps: ["Do it"],
  expected: ["It works"],
  ...(automated === undefined ? {} : { automated }),
  provenance: "stated",
});

const spec = (cases: TestCase[], contractVersion = "v1"): TestSpec => ({
  schemaVersion: 1,
  feature: "alpha",
  contractVersion,
  cases,
});

const COVERING = [
  testCase("TC-001", ["REQ-001.AC-01"], true),
  testCase("TC-002", ["REQ-001.AC-02", "REQ-002.AC-01"]),
];

describe("checkTestSpecReadiness (SC1)", () => {
  test("a spec that covers every AC with known ACs on the right version is ready", () => {
    expect(checkTestSpecReadiness(spec(COVERING), CONTRACT, "v1")).toEqual([]);
  });

  test("an AC listed by no case is test-spec/ac-uncovered", () => {
    const problems = checkTestSpecReadiness(spec([COVERING[0] as TestCase]), CONTRACT, "v1");

    expect(problems).toEqual([
      {
        rule: "test-spec/ac-uncovered",
        itemId: "REQ-001.AC-02",
        message: "REQ-001.AC-02: no test case covers it",
      },
      {
        rule: "test-spec/ac-uncovered",
        itemId: "REQ-002.AC-01",
        message: "REQ-002.AC-01: no test case covers it",
      },
    ]);
  });

  test("a case naming an AC the Contract Version does not have is test-spec/unknown-ac", () => {
    const cases = [...COVERING, testCase("TC-003", ["REQ-009.AC-01"])];

    expect(checkTestSpecReadiness(spec(cases), CONTRACT, "v1")).toEqual([
      {
        rule: "test-spec/unknown-ac",
        itemId: "REQ-009.AC-01",
        message: "TC-003: REQ-009.AC-01 is not in the Contract Version",
      },
    ]);
  });

  test("a spec on another Contract Version is test-spec/wrong-version, listed first", () => {
    const problems = checkTestSpecReadiness(spec([], "v2"), CONTRACT, "v1");

    expect(problems[0]).toEqual({
      rule: "test-spec/wrong-version",
      itemId: "v2",
      message: "the Test Spec is on v2, the Tester's Contract Version is v1",
    });
    expect(problems.map((p) => p.rule)).toEqual([
      "test-spec/wrong-version",
      "test-spec/ac-uncovered",
      "test-spec/ac-uncovered",
      "test-spec/ac-uncovered",
    ]);
  });
});

const file = (path: string, text: string) => ({ path, text });

describe("checkAutomationLink (SC2)", () => {
  test("every automated case named by a file and no unknown ID: no problem", () => {
    const files = [
      file("tests/continuum/reset.spec.ts", 'test("TC-001 sends the link", () => {})'),
    ];

    expect(checkAutomationLink(spec(COVERING), files)).toEqual([]);
  });

  test("an automated case named by no file is test-spec/automated-missing", () => {
    expect(checkAutomationLink(spec(COVERING), [])).toEqual([
      {
        rule: "test-spec/automated-missing",
        itemId: "TC-001",
        message: "TC-001: automated, but no file under the Tester folder names it",
      },
    ]);
  });

  test("a manual case needs no file", () => {
    const cases = [
      testCase("TC-001", ["REQ-001.AC-01"], false),
      testCase("TC-002", ["REQ-001.AC-02"]),
    ];

    expect(checkAutomationLink(spec(cases), [])).toEqual([]);
  });

  test("a file naming an unknown TC- ID is test-spec/test-unknown-case, once per file and ID", () => {
    const files = [
      file("tests/continuum/a.spec.ts", "TC-001 TC-009 and again TC-009"),
      file("tests/continuum/b.spec.ts", "TC-009"),
    ];

    expect(checkAutomationLink(spec(COVERING), files)).toEqual([
      {
        rule: "test-spec/test-unknown-case",
        itemId: "TC-009",
        file: "tests/continuum/a.spec.ts",
        message: "tests/continuum/a.spec.ts: TC-009 is not a case of the Test Spec",
      },
      {
        rule: "test-spec/test-unknown-case",
        itemId: "TC-009",
        file: "tests/continuum/b.spec.ts",
        message: "tests/continuum/b.spec.ts: TC-009 is not a case of the Test Spec",
      },
    ]);
  });

  test("TC-0010 does not name TC-001, and is itself an unknown ID", () => {
    const problems = checkAutomationLink(spec(COVERING), [file("tests/continuum/a.ts", "TC-0010")]);

    expect(problems.map((p) => `${p.rule} ${p.itemId}`)).toEqual([
      "test-spec/automated-missing TC-001",
      "test-spec/test-unknown-case TC-0010",
    ]);
  });

  test.each([
    ["TC-001-login", true],
    ["test_TC-001", true],
    ["(TC-001)", true],
    ["XTC-001", false],
    ["TC-001a", false],
    ["TC-0012", false],
    ["tc-001", false],
  ])("the token in %s names TC-001: %s", (text, names) => {
    const problems = checkAutomationLink(spec(COVERING), [file("tests/continuum/a.ts", text)]);

    expect(problems.some((p) => p.rule === "test-spec/automated-missing")).toBe(!names);
  });
});

describe("checkAutomationLink: model-judged heuristic (SC5)", () => {
  const LINKED = 'test("TC-001", () => {})\n';
  const judged = (text: string) =>
    checkAutomationLink(spec(COVERING), [file("tests/continuum/a.ts", LINKED + text)]).filter(
      (p) => p.rule === "test-spec/model-judged",
    );

  test.each(LLM_SDK_JS_PACKAGES.map((pkg) => [pkg.endsWith("/") ? `${pkg}x` : pkg]))(
    "an import of %s is flagged",
    (pkg) => {
      expect(judged(`import Client from "${pkg}";`)).toEqual([
        {
          rule: "test-spec/model-judged",
          itemId: pkg,
          file: "tests/continuum/a.ts",
          message: `tests/continuum/a.ts: imports ${pkg}, an LLM SDK; a gating test must not ask a model`,
        },
      ]);
    },
  );

  test.each(LLM_SDK_PY_MODULES.map((mod) => [mod]))("a Python import of %s is flagged", (mod) => {
    expect(judged(`import ${mod}`)).toHaveLength(1);
    expect(judged(`from ${mod} import Client`)).toHaveLength(1);
  });

  test.each([
    ['const { OpenAI } = require("openai");'],
    ['const sdk = await import("@anthropic-ai/sdk");'],
    ['import "openai/shims/node";'],
    ["import {\n  Anthropic,\n} from '@anthropic-ai/sdk';"],
    ["import os, anthropic as a"],
    ["from openai.types import Chat"],
  ])("other import forms are flagged: %s", (text) => {
    expect(judged(text)).toHaveLength(1);
  });

  test.each([
    ['// import OpenAI from "openai";'],
    ['/* import OpenAI from "openai"; */'],
    [' * import Anthropic from "@anthropic-ai/sdk";'],
    ["# import openai"],
    ["# from anthropic import Anthropic"],
    ['import { mock } from "./openai-mock";'],
    ['import anthropic from "./fake-anthropic";'],
    ['import { openai } from "openai-compatible-stub";'],
    ['const label = "talks to openai";'],
  ])("a comment or a non-SDK import is not flagged: %s", (text) => {
    expect(judged(text)).toEqual([]);
  });

  test("one finding per file and package", () => {
    expect(judged('import a from "openai";\nimport b from "openai";')).toHaveLength(1);
  });
});

describe("checkReviewed (SC3)", () => {
  test("every flagged case named in --reviewed: no problem", () => {
    expect(checkReviewed(["TC-001", "TC-002"], ["TC-002", "TC-001", "TC-007"])).toEqual([]);
  });

  test("a flagged case not named is test-spec/unreviewed-change", () => {
    expect(checkReviewed(["TC-001", "TC-002"], ["TC-002"])).toEqual([
      {
        rule: "test-spec/unreviewed-change",
        itemId: "TC-001",
        message: "TC-001: its AC changed; review it and name it in --reviewed",
      },
    ]);
  });
});

describe("testsUnreadable", () => {
  test("turns a refused read of the Tester folder into a test-spec problem", () => {
    expect(testsUnreadable({ path: "tests/continuum/x.png", message: "is not text" })).toEqual({
      rule: "test-spec/tests-unreadable",
      itemId: "tests/continuum/x.png",
      file: "tests/continuum/x.png",
      message: "tests/continuum/x.png: is not text",
    });
  });
});
