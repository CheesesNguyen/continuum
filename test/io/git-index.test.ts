// The restriction (CLI-01) keeps subprocesses out of src/; this test runs real git only to
// produce real index files for the reader to parse, as git writes them.
// eslint-disable-next-line no-restricted-imports
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { parseMergeMessage, parseUnmergedPaths, unmergedPaths } from "../../src/io/git-index.ts";
import { tempRepos } from "../helpers/temp-repo.ts";

// N1 (W2 recheck): which paths a merge left unmerged, read from git's index file (stage 1–3
// entries) or, when the index cannot be read, from the `# Conflicts:` lines of MERGE_MSG.

const repos = tempRepos();
const made: string[] = [];
afterEach(async () => {
  await repos.cleanup();
  await Promise.all(made.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const FEATURE = ".continuum/features/x/contract.yaml";

function git(dir: string, ...args: string[]): void {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
  execFileSync("git", args, { cwd: dir, stdio: "ignore", env });
}

/** A real repo where `git merge other` conflicts on src.txt and the feature's contract. */
async function conflictedRepo(indexVersion: number, objectFormat = "sha1"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "continuum-index-"));
  made.push(dir);
  git(dir, "init", "-q", "-b", "main", `--object-format=${objectFormat}`);
  git(dir, "config", "user.email", "t@example.invalid");
  git(dir, "config", "user.name", "t");
  git(dir, "config", "index.version", String(indexVersion));
  const write = async (text: string) => {
    await writeFile(join(dir, "src.txt"), text);
    await mkdir(join(dir, ".continuum/features/x"), { recursive: true });
    await writeFile(join(dir, FEATURE), text);
    await writeFile(join(dir, "same.txt"), "unchanged\n");
  };
  await write("a\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "1");
  git(dir, "switch", "-qc", "other");
  await write("b\n");
  git(dir, "commit", "-qam", "2");
  git(dir, "switch", "-q", "main");
  await write("c\n");
  git(dir, "commit", "-qam", "3");
  try {
    git(dir, "merge", "other");
  } catch {
    // the conflict is the point
  }
  return dir;
}

describe("unmergedPaths from the index (N1)", () => {
  test.each([2, 3, 4])("index version %i: lists each conflicted path once, sorted", async (v) => {
    const dir = await conflictedRepo(v);

    expect(await unmergedPaths(dir)).toEqual([FEATURE, "src.txt"]);
  });

  test("a sha256 repository", async () => {
    const dir = await conflictedRepo(2, "sha256");

    expect(await unmergedPaths(dir)).toEqual([FEATURE, "src.txt"]);
  });

  test("a path staged after resolving is no longer listed", async () => {
    const dir = await conflictedRepo(2);
    await writeFile(join(dir, "src.txt"), "resolved\n");
    git(dir, "add", "src.txt");

    expect(await unmergedPaths(dir)).toEqual([FEATURE]);
  });

  test("an unreadable index falls back to the Conflicts lines of MERGE_MSG", async () => {
    const dir = await conflictedRepo(2);
    await writeFile(join(dir, ".git", "index"), "not an index");

    expect(await unmergedPaths(dir)).toEqual([FEATURE, "src.txt"]);
  });

  test("no index and no MERGE_MSG: nothing known", async () => {
    const root = await repos.create({ ".git/HEAD": "x\n" });

    expect(await unmergedPaths(root)).toEqual([]);
  });

  test("MERGE_MSG alone: only the lines under '# Conflicts:' count", async () => {
    const msg =
      "Merge branch 'x'\n\n# Conflicts:\n#\tb.txt\n#\t.continuum/a.yaml\n\n#\tnot-a-conflict\n";
    const root = await repos.create({ ".git/MERGE_MSG": msg });

    expect(await unmergedPaths(root)).toEqual([".continuum/a.yaml", "b.txt"]);
  });
});

describe("parseUnmergedPaths: hostile or odd index bytes (N1)", () => {
  test("rejects a wrong signature, an unknown version and a truncated file", async () => {
    const dir = await conflictedRepo(2);
    const bytes = await readFile(join(dir, ".git", "index"));

    expect(parseUnmergedPaths(Buffer.from("XXXX"), 20)).toBeUndefined();
    const v9 = Buffer.from(bytes);
    v9.writeUInt32BE(9, 4);
    expect(parseUnmergedPaths(v9, 20)).toBeUndefined();
    expect(parseUnmergedPaths(bytes.subarray(0, 40), 20)).toBeUndefined();
    expect(parseUnmergedPaths(bytes, 20)).toEqual([FEATURE, "src.txt"]);
  });

  test("an entry count larger than the file is refused, not trusted", async () => {
    const dir = await conflictedRepo(2);
    const bytes = Buffer.from(await readFile(join(dir, ".git", "index")));
    bytes.writeUInt32BE(0xffffffff, 8);

    expect(parseUnmergedPaths(bytes, 20)).toBeUndefined();
  });
});

// --- Synthetic index bytes: every guard of the parser, without git --------------------------

const HASH = 20;

/** One index entry: 40 stat bytes, a zero hash, flags (stage and name length), then the name. */
function entry(name: string, stage: number, version: number, strip = 0, extended = false): Buffer {
  const flags = (stage << 12) | (extended ? 0x4000 : 0) | Math.min(name.length, 0xfff);
  const head = Buffer.alloc(40 + HASH + 2 + (extended ? 2 : 0));
  head.writeUInt16BE(flags, 40 + HASH);
  if (version === 4) return Buffer.concat([head, varint(strip), Buffer.from(`${name}\0`)]);
  const raw = Buffer.concat([head, Buffer.from(`${name}\0`)]);
  const padded = Math.ceil(raw.length / 8) * 8;
  return Buffer.concat([raw, Buffer.alloc(padded - raw.length)]);
}

/** Git's offset varint, the inverse of the reader's. */
function varint(value: number): Buffer {
  const bytes = [value & 0x7f];
  let rest = value >> 7;
  while (rest > 0) {
    rest -= 1;
    bytes.unshift(0x80 | (rest & 0x7f));
    rest >>= 7;
  }
  return Buffer.from(bytes);
}

function index(version: number, entries: readonly Buffer[]): Buffer {
  const header = Buffer.alloc(12);
  header.write("DIRC", 0, "latin1");
  header.writeUInt32BE(version, 4);
  header.writeUInt32BE(entries.length, 8);
  return Buffer.concat([header, ...entries, Buffer.alloc(HASH)]);
}

describe("parseUnmergedPaths: synthetic indexes (N1)", () => {
  test("v4 names are rebuilt from the previous name, including a multi-byte strip count", () => {
    // Arrange: a 200-byte name, then one that strips 150 bytes (two varint bytes)
    const long = `${"d/".repeat(99)}ab`;
    const second = `${long.slice(0, long.length - 150)}zz`;
    const bytes = index(4, [entry(long, 0, 4), entry("zz", 2, 4, 150)]);

    // Act / Assert
    expect(parseUnmergedPaths(bytes, HASH)).toEqual([second]);
  });

  test("v4 refuses a strip count longer than the previous name", () => {
    expect(parseUnmergedPaths(index(4, [entry("a", 0, 4, 5)]), HASH)).toBeUndefined();
  });

  test("v4 refuses a varint that runs past the end", () => {
    const head = entry("a", 0, 4).subarray(0, 40 + HASH + 2);
    const bytes = Buffer.concat([index(4, []).subarray(0, 12), head, Buffer.from([0x80])]);
    bytes.writeUInt32BE(1, 8);

    expect(parseUnmergedPaths(bytes, HASH)).toBeUndefined();
  });

  test("v3 skips the extended flags word", () => {
    const bytes = index(3, [entry("a.txt", 0, 3, 0, true), entry("b.txt", 3, 3)]);

    expect(parseUnmergedPaths(bytes, HASH)).toEqual(["b.txt"]);
  });

  test("a name with no NUL, or a zero name length, is refused", () => {
    const noNul = Buffer.concat([
      index(2, []).subarray(0, 12),
      entry("abc", 1, 2).subarray(0, 40 + HASH + 2 + 3),
    ]);
    noNul.writeUInt32BE(1, 8);
    const zero = index(2, [entry("", 1, 2)]);

    expect(parseUnmergedPaths(noNul, HASH)).toBeUndefined();
    expect(parseUnmergedPaths(zero, HASH)).toBeUndefined();
  });

  test("an entry cut before its flags is refused", () => {
    const bytes = Buffer.concat([index(2, []).subarray(0, 12), Buffer.alloc(70)]);
    bytes.writeUInt32BE(1, 8);

    expect(parseUnmergedPaths(bytes, 32)).toBeUndefined();
  });

  test("a file shorter than the header is refused", () => {
    expect(parseUnmergedPaths(Buffer.from("DIRC"), HASH)).toBeUndefined();
  });
});

describe("parseMergeMessage (N1)", () => {
  test("no Conflicts header: nothing; CRLF lines and repeats are handled", () => {
    expect(parseMergeMessage("Merge branch 'x'\n")).toEqual([]);
    expect(parseMergeMessage("# Conflicts:\r\n#\tb\r\n#\ta\r\n#\tb\r\n")).toEqual(["a", "b"]);
  });
});
