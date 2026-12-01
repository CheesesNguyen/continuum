import { outOfScope } from "../../handoff/scope.ts";

// Path helpers for `verify` (P5-11). Changed paths come from git, which quotes a path holding
// unusual bytes (`"tests/\303\244.ts"`), so every rule reads the unquoted path. Pure.

const QUOTE = '"';
const OCTAL_DIGITS = 3;
const OCTAL = 8;
const SIMPLE_ESCAPES: Readonly<Record<string, number>> = {
  a: 7,
  b: 8,
  t: 9,
  n: 10,
  v: 11,
  f: 12,
  r: 13,
  '"': 34,
  "\\": 92,
};

/** The bytes of one escape at `text[i]` (after the backslash) and its length, or undefined. */
function escapeAt(text: string, i: number): { bytes: number[]; length: number } | undefined {
  const simple = SIMPLE_ESCAPES[text.charAt(i)];
  if (simple !== undefined) return { bytes: [simple], length: 1 };
  const octal = text.slice(i, i + OCTAL_DIGITS);
  if (!/^[0-3][0-7]{2}$/.test(octal)) return undefined;
  return { bytes: [Number.parseInt(octal, OCTAL)], length: OCTAL_DIGITS };
}

/**
 * The path git meant: a `"…"` path with C-style escapes and octal UTF-8 bytes is decoded. Any
 * other text is returned as given, and so is a quoted text with a bad escape (it then matches
 * no protected or exempt folder and counts as code).
 */
export function unquoteGitPath(raw: string): string {
  if (raw.length < 2 || !raw.startsWith(QUOTE) || !raw.endsWith(QUOTE)) return raw;
  const body = raw.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < body.length; i += 1) {
    if (body.charAt(i) !== "\\") {
      bytes.push(...Buffer.from(body.charAt(i), "utf8"));
      continue;
    }
    const escape = escapeAt(body, i + 1);
    if (escape === undefined) return raw;
    bytes.push(...escape.bytes);
    i += escape.length;
  }
  return Buffer.from(bytes).toString("utf8");
}

/** `\` read as `/`: the safe side for checks that protect a folder. */
export const withSlashes = (path: string): string => path.replaceAll("\\", "/");

/** Inside `.continuum/` (a path with `..`, a backslash or a control character is not). */
export const isContinuumPath = (path: string): boolean => outOfScope([path]).length === 0;

/** No empty, `.` or `..` segment, no backslash, no control character. */
function isClean(path: string): boolean {
  if (outOfScope([`.continuum/${path}`]).length > 0) return false;
  return path.split("/").every((segment) => segment !== "" && segment !== ".");
}

/** Under one of the trusted exempt prefixes, compared byte for byte (the strict side). */
export function isExempt(path: string, prefixes: readonly string[]): boolean {
  if (!isClean(path)) return false;
  return prefixes.some((prefix) => {
    const folder = prefix.endsWith("/") ? prefix : `${prefix}/`;
    return path === prefix || path.startsWith(folder);
  });
}

/** Lower case after upper case, as the Tester-path guard folds (APFS folds `ſ` to `s`). */
export const fold = (path: string): string =>
  withSlashes(path).normalize("NFC").toUpperCase().toLowerCase();
