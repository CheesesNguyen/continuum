import { UnsafePathError } from "../../../io/atomic-write.ts";
import { writeCommentLedger } from "../../../io/ledger-write.ts";
import { addEditSuggestions } from "../../../review/direct-edits.ts";
import { suggestEdits } from "../../../review/edits.ts";
import type { EditSuggestion } from "../../../review/edits.ts";
import { emptyLedger } from "../../../review/ledger.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope } from "../../output.ts";
import type { Output } from "./input.ts";
import { readFileInput, refuseFindings, refuseUnsafeInput, refuseUsage } from "./input.ts";
import { prepareReviewing } from "./prepare.ts";

// `continuum review edits <feature> --base <file> --edited <file> --editor <name>
// --page-version <n> [--json]` (P4-12, REV-03, SC2): a line diff of two texts of the page, as
// the same Atlassian converter returned them, becomes one suggested change per hunk and is
// appended to the comment ledger as a `direct-edit` entry. Two page texts that differ over too
// many lines to compare are refused (exit 3). The same suggestion twice changes nothing.

export interface ReviewEditsOptions {
  readonly base: string;
  readonly edited: string;
  readonly editor: string;
  readonly pageVersion: string;
  readonly json?: boolean;
}

const NOT_ADDED = "nothing added: fix the problems above first";

const describe = (s: EditSuggestion): string =>
  escapeControls(
    `${s.anchor ?? "above the first item"}: removed ${JSON.stringify(s.removed)}, added ${JSON.stringify(s.added)}`,
  );

export async function runReviewEdits(
  featureId: string,
  options: ReviewEditsOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const pageVersion = /^[1-9][0-9]{0,8}$/u.test(options.pageVersion)
    ? Number(options.pageVersion)
    : undefined;
  if (pageVersion === undefined) {
    const message = `--page-version ${JSON.stringify(options.pageVersion)} is not a page version number such as 4`;
    return refuseUsage(output, "usage/invalid-arguments", message);
  }
  const job = await prepareReviewing(featureId, output, NOT_ADDED);
  if (typeof job === "number") return job;
  for (const path of [options.base, options.edited]) {
    const unsafe = await refuseUnsafeInput(job.root, path, output, "nothing added");
    if (unsafe !== undefined) return unsafe;
  }
  const base = await readFileInput(options.base, context);
  if (base.kind === "failed") return refuseFindings(output, [base.finding], NOT_ADDED);
  const edited = await readFileInput(options.edited, context);
  if (edited.kind === "failed") return refuseFindings(output, [edited.finding], NOT_ADDED);
  let suggestions: EditSuggestion[];
  try {
    suggestions = suggestEdits({
      base: base.text,
      edited: edited.text,
      editor: options.editor,
      pageVersion,
    });
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return refuseUsage(output, "usage/diff-too-large", escapeControls(error.message));
  }
  const before = job.feature.commentLedger?.value ?? emptyLedger(job.feature.id);
  const { ledger, added } = addEditSuggestions(before, suggestions, job.shown.version);
  let file = job.feature.commentLedger?.file ?? null;
  if (added > 0) {
    try {
      file = await writeCommentLedger(job.root, ledger);
    } catch (error) {
      if (!(error instanceof UnsafePathError)) throw error;
      const message = `${escapeControls(error.message)}; review edits never writes there`;
      return refuseUsage(output, "usage/unsafe-path", message);
    }
  }
  const data = { feature: job.feature.id, pageVersion, suggestions, added, ledgerFile: file };
  const lines =
    suggestions.length === 0
      ? ["no direct edits: the two texts match"]
      : [
          escapeControls(
            `${String(suggestions.length)} direct edits by ${options.editor}, ${String(added)} new in the ledger:`,
          ),
          ...suggestions.map(describe),
        ];
  context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : [...lines, ""].join("\n"));
  return EXIT_OK;
}
