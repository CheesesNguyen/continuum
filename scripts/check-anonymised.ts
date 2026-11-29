// Fails when a file contains a term from the private denylist. Run before every fixture commit;
// never in CI (the denylist lives outside the repo).
// Usage: tsx scripts/check-anonymised.ts <path...>   (files or directories, recursive)
// Env:   CONTINUUM_DENYLIST (default ~/Projects/SolidForge/continuum-private/denylist.txt)
// Exit:  0 clean, 1 hit, 2 bad usage (no path, path or denylist missing, no usable terms).
// Prints `file:line: denylist entry #<n>` (the denylist line), never the term or the matched text.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const EXIT_HIT = 1;
const EXIT_USAGE = 2;
const SKIPPED_DIRS = new Set(["node_modules", ".git"]);
const DEFAULT_DENYLIST = join(homedir(), "Projects/SolidForge/continuum-private/denylist.txt");
const COMBINING_MARKS = /[̀-ͯ]/g;
const VARIANTS = ["as-is", "folded"] as const;
type Variant = (typeof VARIANTS)[number];

export interface SourceFile {
  readonly path: string;
  readonly text: string;
}
export interface DenylistHit {
  readonly path: string;
  readonly line: number;
  /** Index into the `terms` given to `findDenylistHits`. */
  readonly termIndex: number;
}
export interface RunResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** "as-is" only lower-cases; "folded" also drops Vietnamese diacritics (and đ becomes d). */
function normaliseLine(line: string, variant: Variant): string {
  if (variant === "as-is") return line.normalize("NFC").toLowerCase();
  return line.normalize("NFD").replace(COMBINING_MARKS, "").toLowerCase().replace(/đ/g, "d");
}

/** All whitespace runs (spaces, tabs, line ends, YAML folding) become one space; each kept character remembers its source line. */
function collapse(lines: readonly string[], variant: Variant) {
  const chars: string[] = [];
  const lineOf: number[] = [];
  let pendingSpace = false;
  lines.forEach((line, index) => {
    for (const char of normaliseLine(line, variant).split("")) {
      if (/\s/.test(char)) {
        pendingSpace = chars.length > 0;
        continue;
      }
      if (pendingSpace) {
        chars.push(" ");
        lineOf.push(index + 1);
        pendingSpace = false;
      }
      chars.push(char);
      lineOf.push(index + 1);
    }
    pendingSpace = chars.length > 0;
  });
  return { text: chars.join(""), lineOf };
}

export function isBinary(content: Uint8Array): boolean {
  return content.includes(0);
}

export function findDenylistHits(
  files: readonly SourceFile[],
  terms: readonly string[],
): DenylistHit[] {
  const needles = terms.map((term) => ({
    "as-is": collapse([term], "as-is").text,
    folded: collapse([term], "folded").text,
  }));
  return files.flatMap((file) => {
    const lines = file.text.split(/\r?\n/);
    const found = new Map<string, DenylistHit>();
    for (const variant of VARIANTS) {
      const haystack = collapse(lines, variant);
      needles.forEach((needle, termIndex) => {
        const text = needle[variant];
        if (text === "") return;
        for (
          let at = haystack.text.indexOf(text);
          at !== -1;
          at = haystack.text.indexOf(text, at + text.length)
        ) {
          const line = haystack.lineOf[at] ?? 1;
          found.set(`${String(line)}:${String(termIndex)}`, { path: file.path, line, termIndex });
        }
      });
    }
    return [...found.values()].sort((a, b) => a.line - b.line || a.termIndex - b.termIndex);
  });
}

function listFiles(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path)
    .filter((name) => !SKIPPED_DIRS.has(name))
    .sort()
    .flatMap((name) => listFiles(join(path, name)));
}

const fail = (message: string): RunResult => ({
  code: EXIT_USAGE,
  stdout: "",
  stderr: `${message}\n`,
});

export function run(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): RunResult {
  if (args.length === 0) return fail("Usage: tsx scripts/check-anonymised.ts <path...>");
  const denylistPath = env["CONTINUUM_DENYLIST"] ?? DEFAULT_DENYLIST;
  if (!existsSync(denylistPath) || !statSync(denylistPath).isFile()) {
    return fail(`Denylist not found: ${denylistPath}`);
  }
  const entries = readFileSync(denylistPath, "utf8")
    .split(/\r?\n/)
    .map((raw, index) => ({ text: raw.trim(), line: index + 1 }))
    .filter((entry) => entry.text !== "" && !entry.text.startsWith("#"));
  if (entries.length === 0) return fail(`Denylist has no usable terms: ${denylistPath}`);
  const missing = args.find((path) => !existsSync(path));
  if (missing !== undefined) return fail(`Path not found: ${missing}`);

  const notes: string[] = [];
  const hits: DenylistHit[] = [];
  let scanned = 0;
  try {
    for (const path of args.flatMap(listFiles)) {
      const content = readFileSync(path);
      if (isBinary(content)) {
        notes.push(`Skipped binary file: ${path}\n`);
        continue;
      }
      scanned += 1;
      hits.push(
        ...findDenylistHits(
          [{ path, text: content.toString("utf8") }],
          entries.map((e) => e.text),
        ),
      );
    }
  } catch (error) {
    return fail(`Cannot read input: ${error instanceof Error ? error.message : "unknown error"}`);
  }
  const stderr = notes.join("");
  if (hits.length === 0) {
    const stdout = `Clean: no denylist term found (terms: ${String(entries.length)}, files: ${String(scanned)}).\n`;
    return { code: 0, stdout, stderr };
  }
  const lines = hits.map(
    (h) => `${h.path}:${String(h.line)}: denylist entry #${String(entries[h.termIndex]?.line)}\n`,
  );
  return { code: EXIT_HIT, stdout: lines.join(""), stderr };
}

const entry = process.argv[1];
if (entry !== undefined && import.meta.url === pathToFileURL(resolve(entry)).href) {
  const result = run(process.argv.slice(2), process.env);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  process.exitCode = result.code;
}
