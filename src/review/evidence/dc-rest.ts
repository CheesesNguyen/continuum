import { z } from "zod";

// The edition seam for Sign-off evidence (Data Center). Reads the raw Confluence DC REST JSON that
// a trusted party fetched (the CI handoff job, or the DEV before a manual merge):
//   page:     GET /rest/api/content/{pageId}?expand=history,version
//   comments: GET /rest/api/content/{pageId}/child/comment?expand=body.storage,version,history,…
//   versions: GET /rest/api/content/{pageId}/version?limit=200 (who saved each page version)
// Only raw REST keeps the author's `username`, the comment version and a zoned `createdDate`.
// mcp-atlassian output drops all three (SPIKES W0-1), so MCP-shaped JSON never parses here.
// Pure: the caller reads the files. A Cloud parser (`cloud-v2.ts`) would sit next to this one.

const ContentId = z
  .string()
  .regex(/^[1-9][0-9]{0,19}$/, { error: "must be a Confluence content ID" });
/** An ISO 8601 date-time with an explicit zone (`Z` or an offset), as DC REST writes it. */
const DateTime = z.iso.datetime({ offset: true, error: "must be a date-time with a time zone" });
const Username = z.string().regex(/\S/, { error: "must be a non-blank username" });

/** A DC user: only `username` identifies a person; a display name never does. */
const DcUser = z.object({ username: Username });
const DcVersion = z.object({ number: z.int().positive(), when: DateTime, by: DcUser });

const DcPageResponse = z.object({
  id: ContentId,
  type: z.literal("page"),
  /** The page creator: the account that first published it, recorded only by the server. */
  history: z.object({ createdBy: DcUser }),
  version: DcVersion,
});

const DcCommentResponse = z.object({
  id: ContentId,
  type: z.literal("comment"),
  status: z.string(),
  body: z.object({ storage: z.object({ value: z.string() }) }),
  version: DcVersion,
  history: z.object({ createdBy: DcUser, createdDate: DateTime }),
  extensions: z.object({ location: z.string() }),
  container: z.object({ id: ContentId, type: z.string() }),
});

/** The page's version list: every page version and who saved it (review N1). */
const DcVersionsResponse = z.object({
  results: z.array(DcVersion),
  _links: z.object({ next: z.string().optional() }).optional(),
});

const DcCommentsResponse = z.object({
  results: z.array(DcCommentResponse),
  _links: z.object({ next: z.string().optional() }).optional(),
});

/** One comment, reduced to what the Sign-off checks read. Times are epoch milliseconds. */
export interface DcComment {
  readonly id: string;
  /** `current`; anything else (`trashed`, `deleted`) is not a live comment. */
  readonly status: string;
  /** `footer` or `inline`. */
  readonly location: string;
  readonly containerId: string;
  /** `page` for a top-level comment, `comment` for a reply. */
  readonly containerType: string;
  /** The current body with markup removed and whitespace collapsed. */
  readonly text: string;
  readonly createdBy: string;
  readonly createdAt: number;
  /** Who saved the comment's current version. */
  readonly lastEditedBy: string;
  /**
   * The body holds styling or macros (`style=`, `<ac:…>`, `<ri:…>`) that can hide text from a
   * reader. A Sign-off line is plain text, so such a comment never holds one (review L1).
   */
  readonly hasHidingMarkup: boolean;
}

/** One saved page version. `when` is epoch milliseconds. */
export interface DcPageVersion {
  readonly number: number;
  readonly when: number;
  readonly by: string;
}

export interface DcPage {
  readonly id: string;
  /** The account that created the page, from `history.createdBy.username`. */
  readonly createdBy: string;
  /** The fetched (current) page version. */
  readonly version: DcPageVersion;
}

export interface DcEvidence {
  readonly page: DcPage;
  readonly comments: readonly DcComment[];
  /** Every page version from 1 to the current one, in order: complete, so no saver is hidden. */
  readonly history: readonly DcPageVersion[];
}

export type EvidenceParse =
  | { readonly ok: true; readonly value: DcEvidence }
  | { readonly ok: false; readonly errors: readonly string[] };

const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};
const MAX_CODE_POINT = 0x10ffff;
const HEX = 16;
const DECIMAL = 10;

function decodeEntity(entity: string, name: string): string {
  const isHex = name.startsWith("#x") || name.startsWith("#X");
  if (!name.startsWith("#")) return NAMED_ENTITIES[name] ?? entity;
  const code = isHex
    ? Number.parseInt(name.slice(2), HEX)
    : Number.parseInt(name.slice(1), DECIMAL);
  return code > MAX_CODE_POINT ? entity : String.fromCodePoint(code);
}

/** Storage XHTML → plain text: tags become spaces, entities are decoded, whitespace collapses. */
export function commentText(storage: string): string {
  return storage
    .replace(/<[^>]*>/gu, " ")
    .replace(/&(#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[a-zA-Z]+);/gu, decodeEntity)
    .replace(/\s+/gu, " ")
    .trim();
}

const formatPath = (path: readonly PropertyKey[]): string =>
  path
    .map((key, index) =>
      typeof key === "number" ? `[${String(key)}]` : `${index === 0 ? "" : "."}${String(key)}`,
    )
    .join("");

function issues(label: string, error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const where = issue.path.length === 0 ? "" : ` ${formatPath(issue.path)}`;
    return `${label}${where}: ${issue.message}`;
  });
}

/** Attributes and namespaced elements that can hide or restyle text in storage XHTML. */
const HIDING_MARKUP = /\bstyle\s*=|<\/?(?:ac|ri):/iu;

function toComment(raw: z.infer<typeof DcCommentResponse>): DcComment {
  return {
    id: raw.id,
    status: raw.status,
    location: raw.extensions.location,
    containerId: raw.container.id,
    containerType: raw.container.type,
    text: commentText(raw.body.storage.value),
    createdBy: raw.history.createdBy.username,
    createdAt: Date.parse(raw.history.createdDate),
    lastEditedBy: raw.version.by.username,
    hasHidingMarkup: HIDING_MARKUP.test(raw.body.storage.value),
  };
}

function duplicateIds(comments: readonly DcComment[]): string[] {
  const ids = comments.map((comment) => comment.id);
  return [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))].map(
    (id) => `comments: comment ${id} is listed more than once`,
  );
}

const toPageVersion = (raw: z.infer<typeof DcVersion>): DcPageVersion => ({
  number: raw.number,
  when: Date.parse(raw.when),
  by: raw.by.username,
});

const sameVersion = (a: DcPageVersion | undefined, b: DcPageVersion): boolean =>
  a?.number === b.number && a.when === b.when && a.by === b.by;

/**
 * Problems with the version list: it must hold every page version from 1 to the current one
 * exactly once, end with the fetched page version, and start with the page creator. A list with
 * a gap could hide the account that published the Contract Version (review N1).
 */
function historyProblems(history: readonly DcPageVersion[], page: DcPage): string[] {
  const complete = history.every((version, index) => version.number === index + 1);
  if (!complete || history.length !== page.version.number) {
    const listed = String(history.length);
    return [
      `versions: the list must hold every page version from 1 to ${String(page.version.number)} once (it holds ${listed}); fetch it again in one page`,
    ];
  }
  if (!sameVersion(history.at(-1), page.version)) {
    return ["versions: the last page version does not match the fetched page; fetch both again"];
  }
  if (history[0]?.by !== page.createdBy) {
    return ["versions: page version 1 was not saved by the page creator; fetch both again"];
  }
  return [];
}

const PAGED = (label: string): string =>
  `${label}: the response has a next page; fetch everything in one response`;

/** Parses the three raw DC REST responses; anything else, MCP output included, is refused. */
export function parseDcEvidence(
  page: unknown,
  comments: unknown,
  versions: unknown,
): EvidenceParse {
  const pageResult = DcPageResponse.safeParse(page);
  const commentsResult = DcCommentsResponse.safeParse(comments);
  const versionsResult = DcVersionsResponse.safeParse(versions);
  if (!pageResult.success || !commentsResult.success || !versionsResult.success) {
    const errors = [
      ...(pageResult.success ? [] : issues("page", pageResult.error)),
      ...(commentsResult.success ? [] : issues("comments", commentsResult.error)),
      ...(versionsResult.success ? [] : issues("versions", versionsResult.error)),
    ];
    return { ok: false, errors };
  }
  const paged = [
    ...(commentsResult.data._links?.next === undefined ? [] : [PAGED("comments")]),
    ...(versionsResult.data._links?.next === undefined ? [] : [PAGED("versions")]),
  ];
  if (paged.length > 0) return { ok: false, errors: paged };
  const parsed = commentsResult.data.results.map(toComment);
  const duplicates = duplicateIds(parsed);
  if (duplicates.length > 0) return { ok: false, errors: duplicates };
  const { id, history, version } = pageResult.data;
  const value: DcPage = {
    id,
    createdBy: history.createdBy.username,
    version: toPageVersion(version),
  };
  const saved = versionsResult.data.results.map(toPageVersion).sort((a, b) => a.number - b.number);
  const problems = historyProblems(saved, value);
  if (problems.length > 0) return { ok: false, errors: problems };
  return { ok: true, value: { page: value, comments: parsed, history: saved } };
}
