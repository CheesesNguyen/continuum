import { VERIFIED_SIGNOFF } from "../ready/contract-ready.ts";
import type { VerifiedSignoff } from "../ready/contract-ready.ts";
import type { RequiredReviewer } from "../schemas/config.ts";
import type { Publication, ReviewState } from "../schemas/review-state.ts";
import type { DcComment, DcEvidence, DcPageVersion } from "./evidence/dc-rest.ts";
import { parseSignoffLine, signoffLine } from "./signoff-line.ts";

// The only VerifiedSignoff factory (REV-05, SC3). Pure: it decides on raw Data Center REST evidence
// fetched by a party the BA's agent does not control (CI, or the DEV before merging). A Required
// Reviewer's Sign-off of a Contract Version is verified when one comment passes all five checks:
//   1. the evidence is for the page bound to the feature (`state/review.yaml` `pageId`);
//   2. a live, top-level footer comment whose current text is exactly the Sign-off line for that
//      version and hash (markup removed, whitespace collapsed), with no styling or macro that
//      could hide it from a reader (review L1);
//   3. its author, and the account that saved its current text, is the reviewer's `confluenceUser`;
//   4. its author is not a publisher: the page creator (`history.createdBy` in the fetched page),
//      any account that saved a page version (the page's version list, review N1), or the
//      recorded `publishedBy`. The BA's agent can only post as the BA, and the server, not the
//      repo, names who saved the page. A recorded `publishedBy` that is neither the creator nor
//      the current saver is refused (review H1);
//   5. it was created while the page showed that Contract Version: after the page version that
//      carries it, and before the next page version was saved (an older version can be verified
//      too, so Clarification-only inheritance works on verified Sign-offs).
// Repo Sign-off records never enter here, so they can never count. MCP output never parses as
// evidence (W0-1), so an in-host Sign-off stays advisory.

export type EvidenceRule =
  | "ready/evidence-wrong-page"
  | "ready/evidence-no-line"
  | "ready/evidence-wrong-author"
  | "ready/evidence-publisher"
  | "ready/evidence-stale"
  | "ready/evidence-deleted"
  | "ready/evidence-invalid";

export interface EvidenceFinding {
  readonly rule: EvidenceRule;
  /** The reviewer it is about; absent when the evidence as a whole is refused. */
  readonly reviewerId?: string;
  readonly commentId?: string;
  readonly message: string;
}

export interface SignoffVerifyInput {
  readonly feature: string;
  readonly version: { readonly version: string; readonly contentHash: string };
  readonly review: ReviewState;
  readonly reviewers: readonly RequiredReviewer[];
  readonly evidence: DcEvidence;
}

export interface SignoffVerification {
  readonly signoffs: readonly VerifiedSignoff[];
  readonly findings: readonly EvidenceFinding[];
}

const LIVE = "current";
const FOOTER = "footer";
const ON_PAGE = "page";

const q = (value: string): string => JSON.stringify(value);

/**
 * The latest publication of the version, by page version, never by list order: a re-publish after
 * a direct edit replaces earlier ones, and reordering `publications` cannot revive them (W2 M1).
 */
function publicationOf(input: SignoffVerifyInput): Publication | undefined {
  const { version } = input.version;
  return input.review.publications
    .filter((p) => p.contractVersion === version)
    .reduce<Publication | undefined>(
      (best, p) => (best === undefined || p.pageVersion > best.pageVersion ? p : best),
      undefined,
    );
}

/**
 * Every account the server names as a publisher: the creator, each account that saved any page
 * version (the page's version list), and the recorded `publishedBy` (already checked against the
 * server). The window is the whole list, not "from the version's first publication": that start
 * would come from `state/review.yaml`, which the BA's agent writes, so leaving a publication out
 * would hide the account that saved it (review N1). An account that saved the page may have
 * published or changed what reviewers sign, so its comment never counts.
 */
function publishersOf(input: SignoffVerifyInput): ReadonlySet<string> {
  const { review, evidence } = input;
  const savers = evidence.history.map((saved) => saved.by);
  return new Set([review.publishedBy, evidence.page.createdBy, ...savers]);
}

/** Check 1 and the evidence's fit to the recorded state; a finding refuses every reviewer. */
function evidenceProblem(input: SignoffVerifyInput): EvidenceFinding | undefined {
  const { review, evidence, feature, version } = input;
  const invalid = (message: string): EvidenceFinding => ({
    rule: "ready/evidence-invalid",
    message,
  });
  if (review.feature !== feature) {
    return invalid(`the review state is for ${q(review.feature)}, not ${q(feature)}`);
  }
  if (evidence.page.id !== review.pageId) {
    const message = `the evidence is for page ${evidence.page.id}, but ${feature} is bound to page ${review.pageId}`;
    return { rule: "ready/evidence-wrong-page", message };
  }
  const offPage = evidence.comments.find(
    (c) => c.containerType === ON_PAGE && c.containerId !== review.pageId,
  );
  if (offPage !== undefined) {
    const message = `comment ${offPage.id} is on page ${offPage.containerId}, not page ${review.pageId}`;
    return { rule: "ready/evidence-wrong-page", commentId: offPage.id, message };
  }
  const publication = publicationOf(input);
  if (publication?.contentHash !== version.contentHash) {
    return invalid(
      `${version.version} with this hash was never recorded as published on page ${review.pageId}`,
    );
  }
  const { createdBy, version: pageVersion } = evidence.page;
  if (review.publishedBy !== createdBy && review.publishedBy !== pageVersion.by) {
    const message = `state/review.yaml says ${q(review.publishedBy)} published page ${review.pageId}, but the server says it was created by ${q(createdBy)} and saved by ${q(pageVersion.by)}`;
    return invalid(message);
  }
  const current = evidence.page.version.number;
  if (isOnPage(input, publication) && current !== publication.pageVersion) {
    const message = `the evidence shows page version ${String(current)}, but ${version.version} is page version ${String(publication.pageVersion)}: fetch again, or publish ${version.version} again`;
    return invalid(message);
  }
  if (savedVersion(evidence, publication.pageVersion) === undefined) {
    const message = `${version.version} is recorded as page version ${String(publication.pageVersion)}, which the page's version list does not hold`;
    return invalid(message);
  }
  return undefined;
}

/** Whether the publication is the newest one recorded: the version the page should show now. */
function isOnPage(input: SignoffVerifyInput, publication: Publication): boolean {
  const newest = Math.max(...input.review.publications.map((p) => p.pageVersion));
  return publication.pageVersion === newest;
}

const savedVersion = (evidence: DcEvidence, number: number): DcPageVersion | undefined =>
  evidence.history.find((saved) => saved.number === number);

/**
 * When the page showed this version unchanged: from its page version until the next page version
 * was saved (a later Contract Version, or any edit). A Sign-off counts only inside it, so the
 * reviewer saw exactly what they signed. The newest version's window is still open.
 */
function windowOf(evidence: DcEvidence, publication: Publication): Window {
  const from = savedVersion(evidence, publication.pageVersion)?.when ?? Number.POSITIVE_INFINITY;
  const until = savedVersion(evidence, publication.pageVersion + 1)?.when;
  return { from, until: until ?? Number.POSITIVE_INFINITY };
}

interface Window {
  /** When the page version that holds the Contract Version was saved, epoch milliseconds. */
  readonly from: number;
  /** When the next page version was saved; infinite while none was. */
  readonly until: number;
}

interface Context {
  readonly input: SignoffVerifyInput;
  readonly line: string;
  readonly publishers: ReadonlySet<string>;
  /** The `confluenceUser` of every Required Reviewer. */
  readonly reviewerUsers: ReadonlySet<string>;
  readonly window: Window;
}

/** Top-level footer comments on the page whose text is exactly the Sign-off line (check 2). */
const holdsLine =
  (context: Context) =>
  (comment: DcComment): boolean =>
    comment.location === FOOTER &&
    comment.containerType === ON_PAGE &&
    !comment.hasHidingMarkup &&
    comment.text === context.line;

/** Why the reviewer's own comment holding the line fails checks 3–5; `undefined` when it passes. */
function ownFailure(
  context: Context,
  reviewer: RequiredReviewer,
  comment: DcComment,
): EvidenceFinding | undefined {
  const at = { reviewerId: reviewer.id, commentId: comment.id };
  const who = q(reviewer.confluenceUser);
  if (context.publishers.has(comment.createdBy)) {
    const message = `comment ${comment.id} is by ${who}, who published the page: a publisher cannot sign off`;
    return { rule: "ready/evidence-publisher", ...at, message };
  }
  if (comment.status !== LIVE) {
    const message = `comment ${comment.id} by ${who} is ${comment.status}: the Sign-off was withdrawn`;
    return { rule: "ready/evidence-deleted", ...at, message };
  }
  if (comment.lastEditedBy !== reviewer.confluenceUser) {
    const message = `comment ${comment.id} was last saved by ${q(comment.lastEditedBy)}, not ${who}`;
    return { rule: "ready/evidence-wrong-author", ...at, message };
  }
  if (comment.createdAt <= context.window.from) {
    const message = `comment ${comment.id} by ${who} is older than the page version that holds ${context.input.version.version}`;
    return { rule: "ready/evidence-stale", ...at, message };
  }
  if (comment.createdAt >= context.window.until) {
    const message = `comment ${comment.id} by ${who} was posted after the page stopped showing ${context.input.version.version}`;
    return { rule: "ready/evidence-stale", ...at, message };
  }
  return undefined;
}

/** The line posted by someone other than this reviewer: the publisher, or an outsider. */
function otherFailure(
  context: Context,
  reviewer: RequiredReviewer,
  comment: DcComment,
): EvidenceFinding | undefined {
  const at = { reviewerId: reviewer.id, commentId: comment.id };
  const by = q(comment.createdBy);
  if (context.publishers.has(comment.createdBy)) {
    const message = `comment ${comment.id} is by ${by}, who published the page: a publisher cannot sign off`;
    return { rule: "ready/evidence-publisher", ...at, message };
  }
  if (context.reviewerUsers.has(comment.createdBy)) return undefined;
  const message = `comment ${comment.id} holds the Sign-off line but is by ${by}, not ${q(reviewer.confluenceUser)}`;
  return { rule: "ready/evidence-wrong-author", ...at, message };
}

/** No usable line: names the reviewer's Sign-off line for another version or hash, if any. */
function noLine(context: Context, reviewer: RequiredReviewer): EvidenceFinding {
  const near = context.input.evidence.comments.find(
    (c) =>
      c.createdBy === reviewer.confluenceUser &&
      c.status === LIVE &&
      parseSignoffLine(c.text)?.feature === context.input.feature,
  );
  const expected = `no comment by ${q(reviewer.confluenceUser)} holds ${q(context.line)}`;
  const at = { rule: "ready/evidence-no-line", reviewerId: reviewer.id } as const;
  if (near === undefined) return { ...at, message: expected };
  const message = `${expected}; comment ${near.id} has ${q(near.text)}, which is not ${context.input.version.version} with this hash`;
  return { ...at, commentId: near.id, message };
}

interface Outcome {
  readonly signoff?: VerifiedSignoff;
  readonly finding?: EvidenceFinding;
}

/**
 * The one place a VerifiedSignoff is made: only after a comment passed every check. The brand is
 * non-enumerable, so a spread such as `{ ...signoff, reviewerId: "other" }` does not copy it, and
 * the object is frozen, so its fields cannot be changed after the checks (review N3).
 */
function mint(context: Context, reviewer: RequiredReviewer): VerifiedSignoff {
  const { version, contentHash } = context.input.version;
  const signoff: VerifiedSignoff = {
    reviewerId: reviewer.id,
    contractVersion: version,
    contentHash,
    [VERIFIED_SIGNOFF]: true,
  };
  Object.defineProperty(signoff, VERIFIED_SIGNOFF, { enumerable: false });
  return Object.freeze(signoff);
}

/** The reviewer's VerifiedSignoff, or the most telling reason there is none. */
function verifyReviewer(context: Context, reviewer: RequiredReviewer): Outcome {
  const candidates = context.input.evidence.comments.filter(holdsLine(context));
  const own = candidates.filter((c) => c.createdBy === reviewer.confluenceUser);
  const ownFailures = own.map((c) => ownFailure(context, reviewer, c));
  if (ownFailures.includes(undefined)) return { signoff: mint(context, reviewer) };
  const otherFailures = candidates
    .filter((c) => c.createdBy !== reviewer.confluenceUser)
    .map((c) => otherFailure(context, reviewer, c));
  const failure = [...ownFailures, ...otherFailures].find((f) => f !== undefined);
  return { finding: failure ?? noLine(context, reviewer) };
}

/** Verifies each Required Reviewer's Sign-off of one Contract Version on fetched DC evidence. */
export function verifySignoffs(input: SignoffVerifyInput): SignoffVerification {
  const problem = evidenceProblem(input);
  if (problem !== undefined) return { signoffs: [], findings: [problem] };
  const { evidence, version } = input;
  const context: Context = {
    input,
    line: signoffLine(input.feature, version.version, version.contentHash),
    publishers: publishersOf(input),
    reviewerUsers: new Set(input.reviewers.map((reviewer) => reviewer.confluenceUser)),
    // evidenceProblem found the publication, so it is defined here.
    window: windowOf(evidence, publicationOf(input) as Publication),
  };
  const outcomes = input.reviewers.map((reviewer) => verifyReviewer(context, reviewer));
  return {
    signoffs: outcomes.flatMap((o) => (o.signoff === undefined ? [] : [o.signoff])),
    findings: outcomes.flatMap((o) => (o.finding === undefined ? [] : [o.finding])),
  };
}
