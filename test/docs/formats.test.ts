import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { loadYaml } from "../../src/io/yaml.ts";
import { SCHEMA_REGISTRY } from "../../src/schemas/registry.ts";

// docs/formats.md is the reference for skill authors and Host Agents. Its rule-code tables must
// match src/ both ways: every code src/ emits is documented with the right kind, and every
// documented code still exists in src/.

const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SRC_DIR = join(REPO_ROOT, "src");
const FORMATS_DOC = join(REPO_ROOT, "docs", "formats.md");

/** A quoted `<group>/<name>` literal (any quote style), the shape of every rule code. */
const RULE_CODE = /["'`]([a-z]+(?:-[a-z]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*)["'`]/g;
/** The rule groups; a quoted `a/b` literal in src/ outside these groups fails the test. */
const RULE_GROUPS = new Set([
  "sync",
  "yaml",
  "schema",
  "file",
  "integrity",
  "version",
  "signoff",
  "decision",
  "classification",
  "gate",
  "publish",
  "install",
  "usage",
  "internal",
  "state",
  "step",
  "plan",
  "review",
  "ready",
  "export",
  "handoff",
  "dev",
  "escalation",
  "verify",
  "hook",
  "trace",
  "tester",
  "test-spec",
  "results",
]);
/** Groups of command errors (usage, internal, a lost publish race): they carry no kind. */
const COMMAND_GROUPS = new Set([
  "usage",
  "internal",
  "publish",
  "install",
  "step",
  "plan",
  "sync",
  "ready",
  "export",
  "handoff",
  "dev",
  "escalation",
  "verify",
  "hook",
  "trace",
  "tester",
  "test-spec",
  "results",
]);
/** Single codes in a file-finding group that are command errors: no kind, no file. */
const COMMAND_CODES = new Set(["decision/id-conflict"]);
const GATE_RULES_DIR = join(SRC_DIR, "gate", "rules");
/** A table row whose first cell is one backticked rule code: `| \`code\` | second cell |`. */
const TABLE_ROW = /^\| `([a-z]+(?:-[a-z]+)*\/[a-z0-9-]+)` \| ([^|]+) \|/gm;
const MIN_RULE_CODES = 40;
/**
 * A row whose meaning starts with "**Planned.**": a code a later task of the phase adds. It may be
 * documented before src/ emits it; the wave review removes the marker once the code exists.
 */
const PLANNED_ROW = /^\| `([a-z]+(?:-[a-z]+)*\/[a-z0-9-]+)` \| [^|]+ \| \*\*Planned\.\*\*/gm;

type Kind = "invalid" | "gate" | "none";
const REGISTRY_FORMATS = 16;

/** The first fenced YAML block after `### <name>`, before the next heading of level 2 or 3. */
function exampleOf(doc: string, name: string): string | undefined {
  const start = doc.indexOf(`### ${name}\n`);
  if (start === -1) return undefined;
  const rest = doc.slice(start + name.length + 5);
  const section = rest.split(/^#{2,3} /m)[0] ?? "";
  return /```yaml\n([\s\S]*?)```/.exec(section)?.[1];
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return name.endsWith(".ts") ? [path] : [];
  });
}

const groupOf = (code: string): string => code.split("/")[0] ?? "";

interface SourceCode {
  readonly code: string;
  readonly file: string;
  readonly line: string;
}

function quotedCodesInSrc(): SourceCode[] {
  return sourceFiles(SRC_DIR).flatMap((file) =>
    readFileSync(file, "utf8")
      .split("\n")
      .flatMap((line) => [...line.matchAll(RULE_CODE)].map((m) => ({ code: m[1] ?? "", file, line }))),
  );
}

/**
 * The kind src/ gives a code: `gate` for a Readiness Gate rule (declared in src/gate/rules/) or a
 * code emitted with an explicit `"gate"` kind, `none` for a command error, else `invalid`.
 */
function kindsInSrc(found: readonly SourceCode[]): Map<string, Kind> {
  const kinds = new Map<string, Kind>();
  for (const { code, file, line } of found) {
    const isGate = file.startsWith(GATE_RULES_DIR) || line.includes('"gate"');
    const isCommandError = COMMAND_GROUPS.has(groupOf(code)) || COMMAND_CODES.has(code);
    const kind: Kind = isCommandError ? "none" : isGate ? "gate" : "invalid";
    if (kinds.get(code) !== "gate") kinds.set(code, kind);
  }
  return kinds;
}

/** The kind a table row states: its second cell, where an exit-code cell means no kind. */
function documentedKind(cell: string): Kind {
  const text = cell.trim();
  if (text === "invalid" || text === "gate") return text;
  return "none";
}

function documentedCodes(doc: string): Map<string, Kind> {
  return new Map([...doc.matchAll(TABLE_ROW)].map((m) => [m[1] ?? "", documentedKind(m[2] ?? "")]));
}

describe("docs/formats.md", () => {
  const doc = readFileSync(FORMATS_DOC, "utf8");
  const found = quotedCodesInSrc();
  const kinds = kindsInSrc(found.filter(({ code }) => RULE_GROUPS.has(groupOf(code))));
  const codes = [...kinds.keys()].sort();
  const documented = documentedCodes(doc);
  const planned = new Set([...doc.matchAll(PLANNED_ROW)].map((m) => m[1] ?? ""));

  test("the rule-code extraction still finds the codes src/ emits", () => {
    expect(codes.length).toBeGreaterThanOrEqual(MIN_RULE_CODES);
    expect(codes).toContain("gate/ears-parts");
    expect(codes).toContain("yaml/syntax");
    expect(codes).toContain("usage/invalid-arguments");
  });

  test("every quoted <group>/<name> literal in src/ belongs to a known rule group", () => {
    const unknown = [...new Set(found.map(({ code }) => code))].filter(
      (code) => !RULE_GROUPS.has(groupOf(code)),
    );

    expect(unknown).toEqual([]);
  });

  test("documents every rule code that appears in src/ in a table row", () => {
    const missing = codes.filter((code) => !documented.has(code));

    expect(missing).toEqual([]);
  });

  test("documents only rule codes that still appear in src/", () => {
    const stale = [...documented.keys()].filter((code) => !kinds.has(code) && !planned.has(code));

    expect(stale).toEqual([]);
  });

  test("a Planned row belongs to a known rule group", () => {
    expect([...planned].filter((code) => !RULE_GROUPS.has(groupOf(code)))).toEqual([]);
  });

  test("documents each rule code with the kind src/ gives it", () => {
    const wrong = codes
      .filter((code) => documented.get(code) !== kinds.get(code))
      .map((code) => `${code}: doc ${String(documented.get(code))}, src ${String(kinds.get(code))}`);

    expect(wrong).toEqual([]);
  });

  test("the Gate rules and classification/ai-inferred are the only gate-kind codes", () => {
    const gateCodes = codes.filter((code) => kinds.get(code) === "gate");

    expect(gateCodes).toEqual([
      "classification/ai-inferred",
      "gate/ears-parts",
      "gate/field-complete",
      "gate/message-refs",
      "gate/open-questions",
      "gate/provenance",
      "gate/requirement-coverage",
      "gate/tie-breaker",
    ]);
  });

  test("documents every format in the schema registry under its own heading", () => {
    const registry = readFileSync(join(SRC_DIR, "schemas", "registry.ts"), "utf8");
    const names = [...registry.matchAll(/entry\(\s*"([A-Za-z]+)"/g)].map((m) => m[1] ?? "");

    expect(names).toHaveLength(REGISTRY_FORMATS);
    expect(names.filter((name) => !doc.includes(`### ${name}`))).toEqual([]);
  });

  test.each(SCHEMA_REGISTRY.map((entry) => [entry.name, entry] as const))(
    "the %s example is valid under its schema",
    (name, entry) => {
      const example = exampleOf(doc, name);

      expect(example, `no yaml example under ### ${name}`).toBeDefined();
      const loaded = loadYaml(example ?? "", entry.schema, `formats.md#${name}`);
      expect(loaded.ok ? [] : loaded.errors).toEqual([]);
    },
  );

  test("lists every exit code in a table row", () => {
    for (const code of ["0", "1", "2", "3", "4"]) {
      expect(doc).toMatch(new RegExp(`^\\| ${code} \\|`, "m"));
    }
  });
});
