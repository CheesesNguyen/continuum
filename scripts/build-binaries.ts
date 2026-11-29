// Compiles the CLI into one self-contained binary per platform (ADR-0005).
// Usage: tsx scripts/build-binaries.ts [target ...]   (default: every target)
// eslint-disable-next-line no-restricted-imports -- build tooling, not the CLI: it must run `bun build`.
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";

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

mkdirSync(OUT_DIR, { recursive: true });
for (const target of requested.length > 0 ? requested : TARGETS) {
  const outfile = outfileFor(target);
  execFileSync("bun", ["build", "--compile", `--target=${target}`, ENTRY, "--outfile", outfile], {
    stdio: "inherit",
  });
  console.log(`built ${outfile}`);
}
