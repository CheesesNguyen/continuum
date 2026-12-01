import { UnsafePathError } from "../../../io/atomic-write.ts";
import { writeAdvisorySignoff, writeCommentLedger } from "../../../io/ledger-write.ts";
import { loadYaml } from "../../../io/yaml.ts";
import { emptyLedger, intakeComments } from "../../../review/ledger.ts";
import { renderPage } from "../../../review/render-page.ts";
import { parseSignoffLine } from "../../../review/signoff-line.ts";
import type { CommentLedger, LedgerComment } from "../../../schemas/comment-ledger.ts";
import type { Config } from "../../../schemas/config.ts";
import { ReviewCommentsInput } from "../../../schemas/review-comments-input.ts";
import type { InputComment } from "../../../schemas/review-comments-input.ts";
import type { SignoffRecord } from "../../../schemas/signoff.ts";
import { SIGNOFF_VERIFICATION } from "../../../schemas/signoff.ts";
import { utcSeconds } from "../../../version/publish.ts";
import type { CliContext } from "../../context.ts";
import { EXIT_OK } from "../../exit-codes.ts";
import { escapeControls, jsonEnvelope, loadErrorToFinding } from "../../output.ts";
import type { Output } from "./input.ts";
import { readInput, refuseFindings, refuseUnsafeInput, refuseUsage } from "./input.ts";
import type { Reviewing } from "./prepare.ts";
import { prepareReviewing } from "./prepare.ts";

// `continuum review pull <feature> --input <file|-> [--json]` (P4-12, REV-02, SC1): merges the
// comments the BA's agent fetched from the feature's page (`ReviewCommentsInput`) into the
// comment ledger, writes an advisory Sign-off record for each Sign-off line it sees, and prints
// the comment list for the Slot Brief. Refuses a truncated read and another page's comments
// (N2). Bookkeeping only: a Sign-off seen here is never Contract Ready (author unconfirmed);
// `ready --evidence` decides, on a trusted fetch. Pulling the same input again changes nothing.

export interface ReviewPullOptions {
  readonly input: string;
  readonly json?: boolean;
}

const NOT_PULLED = "nothing pulled: fix the problems above first";

interface SeenSignoff {
  readonly ref: string;
  readonly author: string;
  readonly contractVersion: string;
  /** The Required Reviewer the author matches by username or name; advisory, never confirmed. */
  readonly reviewerId: string | null;
  readonly file: string | null;
}

const finding = (file: string, rule: string, message: string) => ({
  rule,
  kind: "invalid" as const,
  file,
  message,
});

/**
 * The Required Reviewer an advisory Sign-off is attributed to: only by a username that equals
 * the reviewer's `confluenceUser` (case-insensitive), and never the publisher's own comment.
 * A display name is not unique, so it never writes a record.
 */
function reviewerOf(config: Config, publisher: string, source: InputComment) {
  const user = source.username?.toLowerCase();
  if (user === undefined || user === publisher.toLowerCase()) return undefined;
  return (config.requiredReviewers ?? []).find((r) => r.confluenceUser.toLowerCase() === user);
}

function signoffRecords(
  job: Reviewing,
  ledger: CommentLedger,
  input: readonly InputComment[],
  now: Date,
): { readonly seen: SeenSignoff[]; readonly records: SignoffRecord[] } {
  const seen: SeenSignoff[] = [];
  const records: SignoffRecord[] = [];
  const byId = new Map(input.map((c) => [c.id, c]));
  for (const entry of ledger.comments.filter((c) => c.kind === "signoff")) {
    const source = byId.get(entry.confluenceId ?? "");
    const parsed = parseSignoffLine(entry.text.replace(/<[^>]*>/gu, " ").replace(/[*_`~]/gu, ""));
    if (source === undefined || parsed === undefined) continue;
    const version = job.feature.versions.find((v) => v.value.version === parsed.contractVersion);
    const isHashMatch = version?.value.contentHash.startsWith(parsed.hashPrefix) === true;
    if (version === undefined || !isHashMatch) continue;
    const reviewer = reviewerOf(job.config, job.state.publishedBy, source);
    seen.push({
      ref: entry.ref,
      author: entry.author,
      contractVersion: parsed.contractVersion,
      reviewerId: reviewer?.id ?? null,
      file: null,
    });
    if (reviewer === undefined) continue;
    records.push({
      schemaVersion: 1,
      feature: ledger.feature,
      reviewerId: reviewer.id,
      reviewer: reviewer.name,
      contractVersion: parsed.contractVersion,
      contentHash: version.value.contentHash,
      recordedAt: utcSeconds(now),
      verification: SIGNOFF_VERIFICATION,
    });
  }
  return { seen, records };
}

/** `C1 (Reviewer, footer, on v1, REQ-001.AC-01): text` per unresolved comment, for the Slot Brief. */
export function commentList(ledger: CommentLedger): string[] {
  return ledger.comments
    .filter((c) => c.resolution === null && c.kind !== "signoff")
    .map((c: LedgerComment) => {
      const place = c.anchor ?? "not placed";
      const text = c.text.replace(/\s+/gu, " ").trim();
      return escapeControls(
        `${c.ref} (${c.author}, ${c.kind}, on ${c.onVersion}, ${place}): ${text}`,
      );
    });
}

async function writeAll(job: Reviewing, ledger: CommentLedger, records: readonly SignoffRecord[]) {
  const file = await writeCommentLedger(job.root, ledger);
  const written: string[] = [];
  for (const record of records) {
    const path = await writeAdvisorySignoff(job.root, record);
    if (path !== undefined) written.push(path);
  }
  return { file, written };
}

function report(output: Output, data: Record<string, unknown>, lines: readonly string[]): number {
  output.context.writeOut(output.isJson ? jsonEnvelope(true, data, []) : [...lines, ""].join("\n"));
  return EXIT_OK;
}

export async function runReviewPull(
  featureId: string,
  options: ReviewPullOptions,
  context: CliContext,
): Promise<number> {
  const output: Output = { context, isJson: options.json === true };
  const job = await prepareReviewing(featureId, output, NOT_PULLED);
  if (typeof job === "number") return job;
  const unsafe = await refuseUnsafeInput(job.root, options.input, output, "nothing pulled");
  if (unsafe !== undefined) return unsafe;
  const read = await readInput(options.input, context);
  const failed = (list: Parameters<typeof refuseFindings>[1]) =>
    refuseFindings(output, list, NOT_PULLED);
  if (read.kind === "failed") return failed([read.finding]);
  const parsed = loadYaml(read.text, ReviewCommentsInput, read.label);
  if (!parsed.ok) return failed(parsed.errors.map(loadErrorToFinding));
  const input = parsed.value;
  if (input.truncated === true) {
    const message =
      "the tool capped the read, so the comment list is incomplete; page through the comments, or paste them (the paste fallback), and pull again";
    return failed([finding(read.label, "review/comments-truncated", message)]);
  }
  if (input.pageId !== job.state.pageId) {
    const message = `comments are from page ${input.pageId}, not the feature's page ${job.state.pageId}; a feature has one Review Surface page`;
    return failed([finding(read.label, "review/page-changed", message)]);
  }
  const page = renderPage({
    contract: job.shown.contract,
    language: job.config.language,
    contractVersion: job.shown.version,
    contentHash: job.shown.contentHash,
    carriedComments: [],
  });
  const before = job.feature.commentLedger?.value ?? emptyLedger(job.feature.id);
  const ledger = intakeComments({ ledger: before, input, onVersion: job.shown.version, page });
  const now = context.now?.() ?? new Date();
  const { seen, records } = signoffRecords(job, ledger, input.comments, now);
  let result;
  try {
    result = await writeAll(job, ledger, records);
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    const message = `${escapeControls(error.message)}; review pull never writes there`;
    return refuseUsage(output, "usage/unsafe-path", message);
  }
  const list = commentList(ledger);
  const signoffLines = seen.map((s) =>
    escapeControls(
      `Sign-off seen: ${s.ref} by ${s.author} for ${s.contractVersion} (author unconfirmed; to be confirmed at merge)`,
    ),
  );
  const data = {
    feature: job.feature.id,
    pageId: input.pageId,
    version: job.shown.version,
    ledgerFile: result.file,
    comments: ledger.comments.length,
    unresolved: list,
    signoffsSeen: seen,
    signoffRecords: result.written,
  };
  const header = `pulled ${String(input.comments.length)} comments into ${result.file} (${String(ledger.comments.length)} in the ledger)`;
  const body = list.length === 0 ? ["no unresolved comments"] : ["unresolved comments:", ...list];
  return report(output, data, [header, ...body, ...signoffLines]);
}
