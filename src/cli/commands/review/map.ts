import { UnsafePathError } from "../../../io/atomic-write.ts";
import { writeCommentLedger } from "../../../io/ledger-write.ts";
import { applyCommentMap } from "../../../review/comment-map.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope } from "../../output.ts";
import type { Output } from "./input.ts";
import { readInput, refuseFindings, refuseUnsafeInput, refuseUsage } from "./input.ts";
import { prepareReviewing } from "./prepare.ts";

// `continuum review map <feature> --input <file|-> [--json]` (P4-12, REV-02, SC1): applies the
// comment map the resolve-review skill printed (`C1 → DEC-…, intended class: …`,
// `C3 → OQ-003, open`) to the comment ledger. Refuses the whole map (exit 2) when a line is not
// a map line or names a comment, Decision or Open Question that does not exist, so the ledger
// is written only by a map that reads clean. The same map twice changes nothing.

export interface ReviewMapOptions {
  readonly input: string;
  readonly json?: boolean;
}

const NOT_MAPPED = "nothing mapped: fix the problems above first";

export async function runReviewMap(
  featureId: string,
  options: ReviewMapOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const job = await prepareReviewing(featureId, output, NOT_MAPPED);
  if (typeof job === "number") return job;
  const ledger = job.feature.commentLedger;
  if (ledger === undefined) {
    const message = `feature ${JSON.stringify(job.feature.id)} has no review/comments.yaml: run review pull first`;
    return refuseUsage(output, "usage/no-ledger", message);
  }
  const unsafe = await refuseUnsafeInput(job.root, options.input, output, "nothing mapped");
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(options.input, context);
  if (read.kind === "failed") return refuseFindings(output, [read.finding], NOT_MAPPED);
  const known = {
    decisions: new Set(job.feature.decisions.map((d) => d.value.id)),
    openQuestions: new Set(job.feature.contract?.value.openQuestions.map((q) => q.id) ?? []),
  };
  const result = applyCommentMap(ledger.value, read.text, known);
  if (!result.ok) {
    const findings = result.problems.map((message) => ({
      rule: "review/comment-map-invalid",
      kind: "invalid" as const,
      file: read.label,
      message,
    }));
    return refuseFindings(output, findings, NOT_MAPPED);
  }
  let file = ledger.file;
  if (result.changed > 0) {
    try {
      file = await writeCommentLedger(job.root, result.ledger);
    } catch (error) {
      if (!(error instanceof UnsafePathError)) throw error;
      const message = `${escapeControls(error.message)}; review map never writes there`;
      return refuseUsage(output, "usage/unsafe-path", message);
    }
  }
  const data = { feature: job.feature.id, changed: result.changed, ledgerFile: file };
  const text = `mapped ${String(result.changed)} comments in ${file}\n`;
  context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : text);
  return EXIT_OK;
}
