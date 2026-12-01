import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";

// Guards the property that keeps Contract Ready unforgeable: only one factory constructs a
// `VerifiedSignoff`, from raw Review Surface evidence (src/review/signoff-verify.ts). The type and
// its brand symbol may be named only where they are defined and in that factory; nothing in src/
// may cast a value to the type, directly or through a type that carries it. A second factory,
// an import elsewhere or a cast fails this test. Contract Ready also checks the brand at run time,
// so a value read from a file never counts even if a cast slipped past this scan.

const SRC = fileURLToPath(new URL("../../src/", import.meta.url));
const TYPE_NAME = "VerifiedSignoff";
const BRAND_NAME = "VERIFIED_SIGNOFF";
const DEFINITION = "src/ready/contract-ready.ts";
const FACTORY = "src/review/signoff-verify.ts";

/** Files under src/ (with `/` separators) that may name the type or its brand. */
const ALLOWED: ReadonlySet<string> = new Set([DEFINITION, FACTORY]);

const NAMED = new RegExp(String.raw`\b(?:${TYPE_NAME}|${BRAND_NAME})\b`);
/**
 * Names through which a cast can reach the type without naming it: the inputs that carry
 * Sign-offs, the functions whose parameters do, and the `signoffs` key itself (review M2).
 */
const CARRIERS = [
  TYPE_NAME,
  "ContractReadyInput",
  "ChainInput",
  "SignoffVerification",
  "signoffs",
  "isContractReady",
  "readinessByVersion",
].join("|");
/**
 * A cast whose target mentions a carrier, directly or through `unknown`, an indexed access or
 * `Parameters<…>`: `as VerifiedSignoff`, `as unknown as ChainInput["signoffs"]`,
 * `<ContractReadyInput>value`. The target runs to the end of the expression.
 */
const CAST = new RegExp(
  String.raw`\bas\s+(?:const\b)?[^;,)=\n]*?\b(?:${CARRIERS})\b|<\s*(?:readonly\s+)?(?:${CARRIERS})\b[^>]*>\s*[\w({[]`,
);

/**
 * A type alias or interface that mentions a carrier: `type S = ChainInput["signoffs"]` lets a
 * later `x as S` reach the type without naming it, so the alias itself is flagged (review N4).
 */
const ALIAS = new RegExp(
  String.raw`\btype\s+\w+(?:<[^>]*>)?\s*=[^;]*?\b(?:${CARRIERS})\b|\binterface\s+\w+[^{]*\bextends\b[^{]*\b(?:${CARRIERS})\b`,
);
/** `as any` (or `<any>`): it reaches every type, so it is refused anywhere in src/ (review N4). */
const ANY_CAST = /\bas\s+any\b|<\s*any\s*>\s*[\w({[]/;

/** A comment line: it starts with `//`, `/*` or the `*` of a block comment. */
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;

/**
 * The text without whole comment lines, so prose such as "only as a `VerifiedSignoff`" is not a
 * cast. A comment after code on the same line stays, so nothing can hide a cast behind one.
 */
const codeOnly = (text: string): string =>
  text
    .split("\n")
    .filter((line) => !COMMENT_LINE.test(line))
    .join("\n");

interface SourceFile {
  readonly file: string;
  readonly text: string;
}

/** Every problem in `files`: the type or brand named outside the allowlist, or a cast anywhere. */
function violations(files: readonly SourceFile[]): string[] {
  return files.flatMap(({ file, text }) => [
    ...(NAMED.test(text) && !ALLOWED.has(file) ? [`${file}: names ${TYPE_NAME}`] : []),
    ...(CAST.test(codeOnly(text)) ? [`${file}: casts to ${TYPE_NAME}`] : []),
    ...(ALIAS.test(codeOnly(text)) ? [`${file}: aliases a type that carries ${TYPE_NAME}`] : []),
    ...(ANY_CAST.test(codeOnly(text)) ? [`${file}: casts to any`] : []),
  ]);
}

function sourceFiles(): SourceFile[] {
  return readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((name) => name.endsWith(".ts"))
    .map((name) => ({
      file: `src/${name.split(/[\\/]/).join("/")}`,
      text: readFileSync(join(SRC, name), "utf8"),
    }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
}

describe("VerifiedSignoff guard — src/ never constructs a verified Sign-off", () => {
  test("no file in src/ names VerifiedSignoff outside the allowlist or casts to it", () => {
    // Arrange
    const files = sourceFiles();

    // Act
    const found = violations(files);

    // Assert
    expect(found).toEqual([]);
  });

  test("the scan sees nested files, the definition and the factory, so it is not vacuous", () => {
    // Arrange
    const files = sourceFiles();

    // Act
    const allowed = files.filter((f) => ALLOWED.has(f.file));

    // Assert
    expect(files.some((f) => f.file === "src/cli/commands/status.ts")).toBe(true);
    expect(allowed.map((f) => f.file)).toEqual([DEFINITION, FACTORY]);
    expect(allowed.every((f) => NAMED.test(f.text))).toBe(true);
  });

  test("the allowlist holds exactly the definition and the one factory", () => {
    expect([...ALLOWED].sort()).toEqual([DEFINITION, FACTORY]);
  });

  test.each([
    ["src/io/x.ts", "import type { VerifiedSignoff } from '../ready/contract-ready.ts';"],
    ["src/cli/commands/status.ts", "const s: VerifiedSignoff[] = [];"],
    ["src/review/signoff-verify-2.ts", "export function mint(): VerifiedSignoff {"],
    [
      "src/review/evidence/dc-rest.ts",
      "import { VERIFIED_SIGNOFF } from '../../ready/contract-ready.ts';",
    ],
    ["src/review/ledger.ts", "const fake = { [VERIFIED_SIGNOFF]: true };"],
  ])("flags %s naming the type outside the allowlist", (file, text) => {
    // Act
    const found = violations([{ file, text }]);

    // Assert
    expect(found).toEqual([`${file}: names ${TYPE_NAME}`]);
  });

  test.each([
    "return record as VerifiedSignoff;",
    "const all = records as readonly VerifiedSignoff[];",
    "const all = records as VerifiedSignoff[];",
    "const one = <VerifiedSignoff>record;",
    "const one = record as  VerifiedSignoff;",
  ])("flags a cast even in the defining file and the factory: %s", (text) => {
    // Act
    const found = violations([
      { file: DEFINITION, text },
      { file: FACTORY, text },
    ]);

    // Assert
    expect(found).toEqual([
      `${DEFINITION}: casts to ${TYPE_NAME}`,
      `${FACTORY}: casts to ${TYPE_NAME}`,
    ]);
  });

  test.each([
    "const input = JSON.parse(text) as ContractReadyInput;",
    'signoffs: JSON.parse(text) as ChainInput["signoffs"],',
    'const s = records as unknown as Parameters<typeof isContractReady>[0]["signoffs"];',
    "const s = parsed as unknown as readonly ReturnType<typeof verify>['signoffs'][number][];",
    "const r = loaded as SignoffVerification;",
    "const one = <ContractReadyInput>value;",
    "const s = x as ChainInput; // a trailing comment does not hide it",
  ])("flags an indirect cast that never names the type: %s", (text) => {
    // Act
    const found = violations([{ file: "src/cli/commands/ready.ts", text }]);

    // Assert
    expect(found).toEqual([`src/cli/commands/ready.ts: casts to ${TYPE_NAME}`]);
  });

  test.each([
    "const kinds = Object.keys(FEATURE_FOLDERS) as FolderKind[];",
    "const folders = byKey(keys, (files) => files) as unknown as FolderFiles;",
    "} as const satisfies Record<string, string>;",
    "/** The plan as text for a person: one line per step. */",
    "// - A Sign-off counts only as a `VerifiedSignoff`, a branded type",
    " * a cast such as `as ContractReadyInput` is refused",
  ])("does not flag an unrelated cast or prose in an allowed file: %s", (text) => {
    // Act
    const found = violations([{ file: DEFINITION, text }]);

    // Assert
    expect(found).toEqual([]);
  });

  test("does not flag the type used as a parameter, field or array type where it is defined", () => {
    // Arrange
    const text = [
      "export interface VerifiedSignoff { readonly reviewerId: string }",
      "readonly signoffs: readonly VerifiedSignoff[];",
      "(signoff: VerifiedSignoff): boolean => true",
      "const xs: Array<VerifiedSignoff> = input.signoffs;",
    ].join("\n");

    // Act
    const found = violations([{ file: DEFINITION, text }]);

    // Assert
    expect(found).toEqual([]);
  });

  test("does not flag a longer identifier that only contains the name", () => {
    // Act
    const found = violations([{ file: "src/io/x.ts", text: "const isVerifiedSignoffs = 1;" }]);

    // Assert
    expect(found).toEqual([]);
  });

  test.each([
    'type S = ChainInput["signoffs"];',
    "type Input = ContractReadyInput;",
    "export type Many = readonly VerifiedSignoff[];",
    "type P<T> = Parameters<typeof isContractReady>[0];",
    "interface Loose extends ContractReadyInput { extra: string }",
  ])("flags an alias that would let a cast reach the type (N4): %s", (text) => {
    // Act
    const found = violations([{ file: DEFINITION, text }]);

    // Assert
    expect(found).toEqual([`${DEFINITION}: aliases a type that carries ${TYPE_NAME}`]);
  });

  test.each(["const x = loaded as any;", "const y = <any>loaded;"])(
    "flags a cast to any anywhere (N4): %s",
    (text) => {
      // Act
      const found = violations([{ file: "src/io/x.ts", text }]);

      // Assert
      expect(found).toEqual(["src/io/x.ts: casts to any"]);
    },
  );

  test.each([
    "type Kind = keyof typeof FEATURE_FOLDERS;",
    "export type EvidenceRule = 'ready/evidence-no-line';",
    "const anyway = 1;",
    "const many = items as AnyValue;",
  ])("does not flag an unrelated alias or word (N4): %s", (text) => {
    // Act
    const found = violations([{ file: DEFINITION, text }]);

    // Assert
    expect(found).toEqual([]);
  });
});
