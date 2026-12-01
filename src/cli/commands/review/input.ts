import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Finding } from "../../../gate/report.ts";
import { classify, fileError, unreadable } from "../../../io/listing.ts";
import { workInputProblem } from "../../../io/work-dir.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_INVALID_FILES, EXIT_USAGE } from "../../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  writeUsageError,
} from "../../output.ts";

// Reading the files a review command is given (`--input`, `--base`, `--edited`) and refusing
// them in the command's output format. Shared by `review record`, `pull`, `edits` and `map`.

export const STDIN_INPUT = "-";
const STDIN_LABEL = "<stdin>";

export type Output = { readonly context: CliContext; readonly isJson: boolean };
export type ReadResult =
  | { readonly kind: "text"; readonly label: string; readonly text: string }
  | { readonly kind: "failed"; readonly finding: Finding };

/** Reads a file relative to the working directory; a missing or unreadable file is a finding. */
export async function readFileInput(path: string, context: CliContext): Promise<ReadResult> {
  const read = context.readText ?? ((target: string) => readFile(target, "utf8"));
  try {
    return { kind: "text", label: path, text: await read(resolve(context.cwd, path)) };
  } catch (error) {
    const failure =
      classify(error) === "absent"
        ? fileError(path, "file-missing", "file not found")
        : unreadable(path, error);
    return { kind: "failed", finding: loadErrorToFinding(failure) };
  }
}

/** Reads `input`, or stdin for `-`. */
export async function readInput(input: string, context: CliContext): Promise<ReadResult> {
  if (input !== STDIN_INPUT) return readFileInput(input, context);
  const text = await (context.readStdin?.() ?? Promise.resolve(""));
  return { kind: "text", label: STDIN_LABEL, text };
}

/** Writes the findings and the sentence saying what the command did not do; exit 2. */
export function refuseFindings(
  output: Output,
  findings: readonly Finding[],
  trailer: string,
): number {
  output.context.writeOut(
    output.isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), trailer, ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

/** A usage error with its rule code and exit 3. */
export function refuseUsage(output: Output, rule: string, message: string): number {
  writeUsageError(output.context, output.isJson, rule, message);
  return EXIT_USAGE;
}

/** Exit 3 (`plan/unsafe-path`) for a file inside an unsafe `.continuum/.work/`; else undefined. */
export async function refuseUnsafeInput(
  root: string,
  input: string,
  output: Output,
  trailer: string,
): Promise<number | undefined> {
  if (input === STDIN_INPUT) return undefined;
  const problem = await workInputProblem(root, resolve(output.context.cwd, input));
  if (problem === undefined) return undefined;
  return refuseUsage(output, "plan/unsafe-path", `${escapeControls(problem)}; ${trailer}`);
}
