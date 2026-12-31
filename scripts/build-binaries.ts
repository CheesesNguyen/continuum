// Compiles the CLI into one self-contained binary per platform (ADR-0005).
// Usage: tsx scripts/build-binaries.ts [target ...]   (default: every target)
// Each binary's `--version` carries the commit it was built from, read from git once, here.
// eslint-disable-next-line no-restricted-imports -- build tooling, not the CLI: it must run `bun build`.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { buildIdFrom } from "../src/cli/cli-version.ts";

const ENTRY = "src/cli/bin.ts";
const OUT_DIR = "dist";
const TARGETS = [
  "bun-linux-x64",
  "bun-linux-arm64",
  "bun-darwin-x64",
  "bun-darwin-arm64",
  "bun-windows-x64",
  "bun-windows-arm64",
] as const;

function outfileFor(target: string): string {
  const name = `continuum-${target.replace(/^bun-/, "")}`;
  return `${OUT_DIR}/${target.includes("windows") ? `${name}.exe` : name}`;
}

const requested = process.argv.slice(2);
const unknown = requested.filter((t) => !(TARGETS as readonly string[]).includes(t));
if (unknown.length > 0) {
  console.error(`Unknown target(s): ${unknown.join(", ")}. Known: ${TARGETS.join(", ")}`);
  process.exit(3);
}

/** The command's stdout, or undefined when git is missing or this is not a repository. */
function git(args: readonly string[]): string | undefined {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
}

const buildId = buildIdFrom(
  git(["rev-parse", "--short", "HEAD"]),
  git(["status", "--porcelain", "--untracked-files=normal"]),
);
const define = `CONTINUUM_BUILD_ID=${JSON.stringify(buildId)}`;

/**
 * Bun 1.3.11 leaves an invalid signature in its macOS binaries, and macOS can kill such a file
 * (exit 137). Signs it again, ad hoc. Only macOS has `codesign`; elsewhere this only warns.
 */
function signForMacOs(outfile: string): void {
  if (process.platform !== "darwin") {
    console.warn(`${outfile} is not signed: run \`codesign --force --sign - ${outfile}\` on a Mac`);
    return;
  }
  execFileSync("codesign", ["--force", "--sign", "-", outfile], { stdio: "inherit" });
  execFileSync("codesign", ["--verify", "--strict", outfile], { stdio: "inherit" });
}

mkdirSync(OUT_DIR, { recursive: true });
for (const target of requested.length > 0 ? requested : TARGETS) {
  const outfile = outfileFor(target);
  const args = ["build", "--compile", `--target=${target}`, "--define", define, ENTRY];
  execFileSync("bun", [...args, "--outfile", outfile], { stdio: "inherit" });
  if (target.includes("darwin")) signForMacOs(outfile);
  console.log(`built ${outfile}`);
}
