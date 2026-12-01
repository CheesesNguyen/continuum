import type { Command } from "commander";
import { Option } from "commander";
import { lstat, readFile, realpath, stat } from "node:fs/promises";
import { parseHookInput, READ_TOOLS } from "../../adapters/claude-code/hook-input.ts";
import { SKILLS_ROOT } from "../../adapters/claude-code/install-plan.ts";
import {
  checkTesterPath,
  isTesterOwnedPath,
  isTesterTestPath,
  testerPathMessage,
} from "../../gate/tester-paths.ts";
import { configPath } from "../../io/layout.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import { loadYaml } from "../../io/yaml.ts";
import { Config, DEFAULT_TESTER_TESTS_DIR } from "../../schemas/config.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK } from "../exit-codes.ts";
import { escapeControls } from "../output.ts";

// `continuum hook pre-edit --host <host>` (P5-12) and `continuum hook pre-read --host <host>`
// (P6-11). Run inside a Host Agent hook.

export const HOOK_HOSTS = ["claude-code"] as const;

export interface HookPreEditOptions {
  readonly host: (typeof HOOK_HOSTS)[number];
}

export interface HookPreReadOptions {
  readonly host: (typeof HOOK_HOSTS)[number];
}

type SetExitCode = (code: number) => void;

const PRE_EDIT_HELP_AFTER = `
Reads the host's hook JSON on stdin (at most 1 MiB) and exits 2 with a message
when the file it is about to edit is inside the Tester tests folder, a symlink
at any level of the path counting as inside; else 0. Unparseable input exits 0
with a warning on stderr: verify is the authoritative check. Shell writes are
not seen.`;

const PRE_READ_HELP_AFTER = `
Reads the host's hook JSON on stdin (at most 1 MiB) and exits 2 with a message
when the Tester's agent is about to read outside its allowlist (.continuum/,
the Tester tests folder, the host's installed skills and top-level files), or
searches without a path, a symlink at any level counting as outside; else 0.
Unparseable input exits 0 with a warning on stderr. Shell reads are not seen.`;

/** The exit code that makes a Host Agent block the tool call. */
const EXIT_BLOCK = 2;
const HOOK_TESTER_OWNED = "hook/tester-test-protected";
const HOOK_SYMLINK_MESSAGE = "goes through a symlink; edits through a link are refused here";

function warn(context: CliContext, text: string, hook = "pre-edit"): void {
  const goesAhead = hook === "pre-edit" ? "the edit" : "the read";
  context.writeErr(
    `continuum: hook ${hook}: ${escapeControls(text)}; ${goesAhead} goes ahead (verify is authoritative)\n`,
  );
}

/** The protected folder from the working tree's config; the default when it cannot be read. */
async function testerDir(root: string, context: CliContext, hook = "pre-edit"): Promise<string> {
  let text: string;
  try {
    text = await readFile(configPath(root), "utf8");
  } catch {
    return DEFAULT_TESTER_TESTS_DIR;
  }
  const loaded = loadYaml(text, Config, "config.yaml");
  if (!loaded.ok) {
    warn(context, "config.yaml is invalid, so the default Tester tests folder is used", hook);
    return DEFAULT_TESTER_TESTS_DIR;
  }
  return loaded.value.dev?.testerTests?.dir ?? DEFAULT_TESTER_TESTS_DIR;
}

/** The first level of `relative` (under `root`) that is a symlink, as a repo path; else undefined. */
async function firstSymlink(root: string, relative: string): Promise<string | undefined> {
  const parts = relative.split("/").filter((part) => part !== "" && part !== ".");
  for (let i = 1; i <= parts.length; i += 1) {
    const level = parts.slice(0, i).join("/");
    try {
      if ((await lstat(`${root}/${level}`)).isSymbolicLink()) return level;
    } catch {
      return undefined; // this level does not exist yet, so neither does anything below it
    }
  }
  return undefined;
}

/**
 * Where the OS would put `path` (absolute, or relative to `base`): the deepest existing ancestor
 * goes through `realpath`, which resolves links and each `..` in order, and the missing rest is
 * appended (a folder that does not exist yet holds no link). Undefined when nothing resolves.
 */
async function osTarget(path: string, base: string): Promise<string | undefined> {
  const parts = (path.startsWith("/") ? path : `${base}/${path}`).split("/");
  for (let keep = parts.length; keep > 0; keep -= 1) {
    try {
      const real = await realpath(parts.slice(0, keep).join("/") || "/");
      return [real, ...parts.slice(keep)].join("/");
    } catch {
      // this prefix does not exist (or cannot be read); try its parent
    }
  }
  return undefined;
}

async function realRoot(root: string): Promise<string> {
  try {
    return await realpath(root);
  } catch {
    return root;
  }
}

/** True when `target` lands, inside `root`, on a path only a Tester may change. */
function isOwnedIn(target: string, root: string, dir: string): string | undefined {
  const checked = checkTesterPath(target, root, dir);
  if (!("path" in checked) || !isTesterOwnedPath(checked.path, dir)) return undefined;
  return isTesterTestPath(checked.path, dir)
    ? testerPathMessage(checked.path, dir)
    : `${HOOK_TESTER_OWNED}: ${checked.path} is a Test Spec, test run or Defect, which only the Tester commands may change. Leave it.`;
}

/** The message that blocks `path`, or undefined when the edit may go ahead. */
async function blockOf(
  path: string,
  roots: readonly string[],
  dir: string,
): Promise<string | undefined> {
  // A backslash is normalised to `/`: over-protects a POSIX name that holds one, never under-protects.
  const normalised = path.replaceAll("\\", "/");
  for (const root of roots) {
    const owned = isOwnedIn(normalised, root, dir);
    if (owned !== undefined) return owned;
  }
  for (const root of roots) {
    const checked = checkTesterPath(normalised, root, dir);
    if (!("path" in checked)) continue;
    const link = await firstSymlink(root, checked.path);
    if (link !== undefined) return `hook/tester-test-protected: ${link} ${HOOK_SYMLINK_MESSAGE}`;
  }
  // The text check above resolves `..` before links; the OS resolves links first. Check where
  // the write really lands, inside the real repo root.
  const realRootPath = roots.at(-1) ?? "";
  const target = await osTarget(normalised, roots[0] ?? realRootPath);
  if (target === undefined) return undefined;
  return isOwnedIn(target, realRootPath, dir);
}

export async function runHookPreEdit(
  _options: HookPreEditOptions,
  context: CliContext,
): Promise<number> {
  let text: string;
  try {
    text = (await context.readStdin?.()) ?? "";
  } catch (error) {
    warn(
      context,
      `could not read the hook input (${error instanceof Error ? error.message : "error"})`,
    );
    return EXIT_OK;
  }
  const input = parseHookInput(text);
  if (input.kind === "invalid") {
    warn(context, input.reason);
    return EXIT_OK;
  }
  if (input.kind === "other-tool") return EXIT_OK;
  if (input.kind === "no-path") {
    warn(context, `${input.tool} input has no path field Continuum knows, so it was not checked`);
    return EXIT_OK;
  }
  const search = await findRepoRoot(input.cwd ?? context.cwd);
  if (search.kind !== "found") {
    warn(context, "no .continuum/ folder found, so nothing is protected here");
    return EXIT_OK;
  }
  const dir = await testerDir(search.root, context);
  const roots = [...new Set([search.root, await realRoot(search.root)])];
  for (const path of input.paths) {
    const message = await blockOf(path, roots, dir);
    if (message !== undefined) {
      context.writeErr(`${escapeControls(message)}\n`);
      return EXIT_BLOCK;
    }
  }
  return EXIT_OK;
}

const HOOK_READ_OUTSIDE = "hook/read-outside";

const readOutsideMessage = (path: string, dir: string): string =>
  `${HOOK_READ_OUTSIDE}: ${path} is outside .continuum/, ${dir}, the installed skills and the top-level files. A Tester designs from the Contract and does not read the code; read only those, or ask DEV by Escalation.`;

/** True when the repo-relative `path` (links and `..` resolved) is one a Tester may read. */
async function isReadAllowed(path: string, target: string, dir: string): Promise<boolean> {
  // The agent reads its own installed skill files (the host's skills folder).
  const allowed = [dir, ".continuum", SKILLS_ROOT];
  if (allowed.some((folder) => isTesterTestPath(path, folder))) return true;
  if (path.includes("/") || path === "") return false;
  // A top-level name is allowed only when it is a file: a folder (or the repo root) holds code.
  try {
    return !(await stat(target)).isDirectory();
  } catch {
    return true; // it does not exist, so there is nothing to read
  }
}

/** The message that blocks a read of `path`, or undefined when it may go ahead. */
async function readBlockOf(
  path: string,
  roots: readonly string[],
  base: string,
  dir: string,
): Promise<string | undefined> {
  if (path.includes("\\")) return readOutsideMessage(path, dir);
  const realRootPath = roots.at(-1) ?? "";
  const target = await osTarget(path, base);
  if (target === undefined) return readOutsideMessage(path, dir);
  const checked = checkTesterPath(target, realRootPath, dir);
  if (!("path" in checked)) return undefined; // outside the repo: not the code
  return (await isReadAllowed(checked.path, target, dir))
    ? undefined
    : readOutsideMessage(path, dir);
}

export async function runHookPreRead(
  _options: HookPreReadOptions,
  context: CliContext,
): Promise<number> {
  let text: string;
  try {
    text = (await context.readStdin?.()) ?? "";
  } catch (error) {
    warn(
      context,
      `could not read the hook input (${error instanceof Error ? error.message : "error"})`,
      "pre-read",
    );
    return EXIT_OK;
  }
  const input = parseHookInput(text, READ_TOOLS);
  if (input.kind === "invalid") {
    warn(context, input.reason, "pre-read");
    return EXIT_OK;
  }
  if (input.kind === "other-tool") return EXIT_OK;
  const search = await findRepoRoot(input.cwd ?? context.cwd);
  if (search.kind !== "found") {
    warn(context, "no .continuum/ folder found, so nothing is protected here", "pre-read");
    return EXIT_OK;
  }
  const dir = await testerDir(search.root, context, "pre-read");
  if (input.kind === "no-path") {
    if (input.tool !== "Grep" && input.tool !== "Glob") {
      warn(
        context,
        `${input.tool} input has no path field Continuum knows, so it was not checked`,
        "pre-read",
      );
      return EXIT_OK;
    }
    context.writeErr(
      `${escapeControls(`${HOOK_READ_OUTSIDE}: ${input.tool} without a path searches the whole repo. Give a path inside .continuum/ or ${dir}.`)}\n`,
    );
    return EXIT_BLOCK;
  }
  const roots = [...new Set([search.root, await realRoot(search.root)])];
  const base = input.cwd ?? context.cwd;
  for (const path of input.paths) {
    const message = await readBlockOf(path, roots, base, dir);
    if (message !== undefined) {
      context.writeErr(`${escapeControls(message)}\n`);
      return EXIT_BLOCK;
    }
  }
  return EXIT_OK;
}

/** Registers `continuum hook` and its subcommands. */
export function registerHook(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  const hook = program.command("hook").description("Run a Host Agent hook");
  hook
    .command("pre-edit")
    .description("Refuse an edit of a Tester test; reads the hook JSON on stdin")
    .addOption(
      new Option("--host <host>", "the Host Agent that calls the hook")
        .choices(HOOK_HOSTS)
        .makeOptionMandatory(),
    )
    .addHelpText("after", PRE_EDIT_HELP_AFTER)
    .action(async (options: HookPreEditOptions) => {
      setExitCode(await runHookPreEdit(options, context));
    });
  hook
    .command("pre-read")
    .description("Refuse a Tester read outside its allowlist; reads the hook JSON on stdin")
    .addOption(
      new Option("--host <host>", "the Host Agent that calls the hook")
        .choices(HOOK_HOSTS)
        .makeOptionMandatory(),
    )
    .addHelpText("after", PRE_READ_HELP_AFTER)
    .action(async (options: HookPreReadOptions) => {
      setExitCode(await runHookPreRead(options, context));
    });
}
