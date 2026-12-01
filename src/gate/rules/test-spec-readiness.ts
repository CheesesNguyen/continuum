import type { Contract } from "../../schemas/contract.ts";
import type { TestSpec } from "../../schemas/test-spec.ts";

// Test Spec readiness (SC1), the automation link (SC2) and the model-judged heuristic (SC5).
// Pure: `tester spec` refuses a draft with a problem, and `verify` checks the recorded spec again
// on a `tester/` pull request (`verify/test-spec-not-ready`). Messages hold only IDs and repo
// paths, never free text from the spec or a test file.

export type TestSpecRule =
  | "test-spec/wrong-version"
  | "test-spec/unknown-ac"
  | "test-spec/ac-uncovered"
  | "test-spec/unreviewed-change"
  | "test-spec/automated-missing"
  | "test-spec/test-unknown-case"
  | "test-spec/model-judged"
  | "test-spec/tests-unreadable";

/** One problem; `file` is the repo path of the Tester test file it is about, if any. */
export interface TestSpecProblem {
  readonly rule: TestSpecRule;
  readonly itemId: string;
  readonly message: string;
  readonly file?: string;
}

/** A Tester test file: its repo-relative path and its text. */
export interface TesterTestFile {
  readonly path: string;
  readonly text: string;
}

/** The spec's problems against `contract`: wrong version, unknown ACs, then uncovered ACs. */
export function checkTestSpecReadiness(
  spec: TestSpec,
  contract: Contract,
  contractVersion: string,
): TestSpecProblem[] {
  const known = contract.requirements.flatMap((r) => r.acceptanceCriteria.map((ac) => ac.id));
  const knownSet = new Set<string>(known);
  const listed = new Set<string>(spec.cases.flatMap((c) => c.acs));

  const version: TestSpecProblem[] =
    spec.contractVersion === contractVersion
      ? []
      : [
          {
            rule: "test-spec/wrong-version",
            itemId: spec.contractVersion,
            message: `the Test Spec is on ${spec.contractVersion}, the Tester's Contract Version is ${contractVersion}`,
          },
        ];
  const unknown = spec.cases.flatMap((c) =>
    c.acs
      .filter((id) => !knownSet.has(id))
      .map((id): TestSpecProblem => ({
        rule: "test-spec/unknown-ac",
        itemId: id,
        message: `${c.id}: ${id} is not in the Contract Version`,
      })),
  );
  const uncovered = known
    .filter((id) => !listed.has(id))
    .map((id): TestSpecProblem => ({
      rule: "test-spec/ac-uncovered",
      itemId: id,
      message: `${id}: no test case covers it`,
    }));
  return [...version, ...unknown, ...uncovered];
}

/** A flagged case (SC3) the Tester did not name in `--reviewed`. */
export function checkReviewed(
  flagged: readonly string[],
  reviewed: readonly string[],
): TestSpecProblem[] {
  const named = new Set(reviewed);
  return flagged
    .filter((id) => !named.has(id))
    .map((id) => ({
      rule: "test-spec/unreviewed-change",
      itemId: id,
      message: `${id}: its AC changed; review it and name it in --reviewed`,
    }));
}

// --- Automation link -------------------------------------------------------------------------

/**
 * A file names a case when its text holds the exact token `TC-<digits>`: no letter or digit
 * right before or after, so `TC-0010` does not name `TC-001` (decision Q4).
 */
const CASE_TOKEN = /(?<![A-Za-z0-9])TC-\d+(?![A-Za-z0-9])/g;

function caseTokens(text: string): string[] {
  return [...new Set(text.match(CASE_TOKEN) ?? [])];
}

// --- Model-judged heuristic (SC5) ---------------------------------------------------------------
// HEURISTIC, by design: a test file is flagged only when it imports a package or module from
// the lists below. A test that calls a model over HTTP, through a wrapper, or through an SDK not
// listed here is not caught (known limit, docs/formats.md). Comments are removed first so a
// commented-out import is not flagged.

/** npm packages of LLM SDKs; an entry ending in `/` is a scope, matching every package in it. */
export const LLM_SDK_JS_PACKAGES: readonly string[] = [
  "openai",
  "@anthropic-ai/sdk",
  "@google/generative-ai",
  "@google/genai",
  "@mistralai/mistralai",
  "cohere-ai",
  "groq-sdk",
  "ollama",
  "ai",
  "@ai-sdk/",
  "langchain",
  "@langchain/",
  "@aws-sdk/client-bedrock-runtime",
];

/** Python modules of LLM SDKs; a submodule (`openai.types`) matches too. */
export const LLM_SDK_PY_MODULES: readonly string[] = [
  "openai",
  "anthropic",
  "cohere",
  "mistralai",
  "groq",
  "ollama",
  "langchain",
  "litellm",
  "google.generativeai",
  "google.genai",
];

const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
const LINE_COMMENT = /\/\/.*$/gm;
/** A line whose first non-space character opens a `#` or a JSDoc `*` comment. */
const COMMENT_LINE = /^\s*[#*].*$/gm;

const JS_SPECIFIERS = [
  /\bfrom\s*["']([^"'\n]+)["']/g,
  /\bimport\s*["']([^"'\n]+)["']/g,
  /\b(?:require|import)\s*\(\s*["']([^"'\n]+)["']\s*\)/g,
];
const PY_IMPORT =
  /^[ \t]*import[ \t]+([\w.]+(?:[ \t]+as[ \t]+\w+)?(?:[ \t]*,[ \t]*[\w.]+(?:[ \t]+as[ \t]+\w+)?)*)[ \t]*;?[ \t]*$/gm;
const PY_FROM = /^[ \t]*from[ \t]+([\w.]+)[ \t]+import\b/gm;

function withoutComments(text: string): string {
  return text.replace(BLOCK_COMMENT, " ").replace(LINE_COMMENT, "").replace(COMMENT_LINE, "");
}

/** `@scope/name` or `name`: the package a specifier such as `openai/shims/node` belongs to. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? "");
}

function isJsSdk(pkg: string): boolean {
  return LLM_SDK_JS_PACKAGES.some((entry) =>
    entry.endsWith("/") ? pkg.startsWith(entry) : pkg === entry,
  );
}

function pyModules(code: string): string[] {
  const plain = [...code.matchAll(PY_IMPORT)].flatMap((m) =>
    (m[1] ?? "").split(",").map((part) => part.trim().split(/[ \t]/)[0] ?? ""),
  );
  const from = [...code.matchAll(PY_FROM)].map((m) => m[1] ?? "");
  return [...plain, ...from];
}

function pySdkOf(module: string): string | undefined {
  return LLM_SDK_PY_MODULES.find((entry) => module === entry || module.startsWith(`${entry}.`));
}

/** The LLM SDKs a file imports, each once, in first-seen order. */
function llmImports(text: string): string[] {
  const code = withoutComments(text);
  const js = JS_SPECIFIERS.flatMap((pattern) => [...code.matchAll(pattern)])
    .map((m) => packageOf(m[1] ?? ""))
    .filter(isJsSdk);
  const py = pyModules(code)
    .map(pySdkOf)
    .filter((sdk) => sdk !== undefined);
  return [...new Set([...js, ...py])];
}

/**
 * The automation link of `spec` against the Tester test files: automated cases no file names,
 * then per file (in the given order) unknown case IDs and LLM SDK imports.
 */
export function checkAutomationLink(
  spec: TestSpec,
  files: readonly TesterTestFile[],
): TestSpecProblem[] {
  const caseIds = new Set<string>(spec.cases.map((c) => c.id));
  const tokensByFile = files.map((f) => ({
    path: f.path,
    text: f.text,
    tokens: caseTokens(f.text),
  }));
  const named = new Set(tokensByFile.flatMap((f) => f.tokens));

  const missing = spec.cases
    .filter((c) => c.automated === true && !named.has(c.id))
    .map((c): TestSpecProblem => ({
      rule: "test-spec/automated-missing",
      itemId: c.id,
      message: `${c.id}: automated, but no file under the Tester folder names it`,
    }));
  const perFile = tokensByFile.flatMap(({ path, text, tokens }): TestSpecProblem[] => [
    ...tokens
      .filter((id) => !caseIds.has(id))
      .map((id): TestSpecProblem => ({
        rule: "test-spec/test-unknown-case",
        itemId: id,
        file: path,
        message: `${path}: ${id} is not a case of the Test Spec`,
      })),
    ...llmImports(text).map((sdk): TestSpecProblem => ({
      rule: "test-spec/model-judged",
      itemId: sdk,
      file: path,
      message: `${path}: imports ${sdk}, an LLM SDK; a gating test must not ask a model`,
    })),
  ]);
  return [...missing, ...perFile];
}

/** A Tester-folder entry the reader refused (symlink, too large, not text, too many files). */
export function testsUnreadable(refused: { path: string; message: string }): TestSpecProblem {
  return {
    rule: "test-spec/tests-unreadable",
    itemId: refused.path,
    file: refused.path,
    message: `${refused.path}: ${refused.message}`,
  };
}
