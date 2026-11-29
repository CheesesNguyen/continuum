import type { Language } from "../schemas/common.ts";
import type { AcceptanceCriterion, EarsPattern } from "../schemas/ears.ts";
import type { Message } from "../schemas/message.ts";

// Turns a stored acceptance criterion (EARS pattern + parts, ADR-0006) back into one sentence in
// the Contract's language. Drafts are incomplete, so a missing part renders a visible placeholder
// and nothing here throws. The Vietnamese optional-pattern keyword is provisional (GATE 1
// decision 7) until a BA reviews the wording.

/** Messages by ID, as defined in the Contract. */
export type MessageLookup = ReadonlyMap<string, Message>;

type Precondition = "feature" | "state" | "trigger" | "condition";

interface Wording {
  /** Clause keywords in lower case; the sentence's first letter is capitalised afterwards. */
  readonly where: string;
  readonly while: string;
  readonly when: string;
  readonly if: string;
  /** Joins the condition to the response: "if C, then …" / "nếu C thì …". */
  readonly then: string;
  readonly shall: string;
  readonly missing: string;
  /** Marks a part the pattern does not use: `‹unused state: "…"›`. */
  readonly unused: string;
  /** Marks a Message ID the Contract does not define: `‹unknown: MSG-009›`. */
  readonly unknown: string;
}

const WORDING: Readonly<Record<Language, Wording>> = {
  en: {
    where: "where",
    while: "while",
    when: "when",
    if: "if",
    then: ", then",
    shall: "the system shall",
    missing: "missing",
    unused: "unused",
    unknown: "unknown",
  },
  vi: {
    where: "đối với trường hợp có",
    while: "trong khi",
    when: "khi",
    if: "nếu",
    then: " thì",
    shall: "hệ thống phải",
    missing: "thiếu",
    unused: "không dùng",
    unknown: "không tồn tại",
  },
};

/** The precondition each simple pattern needs; `complex` uses whichever are present. */
const PATTERN_PRECONDITIONS: Readonly<
  Record<Exclude<EarsPattern, "complex">, readonly Precondition[]>
> = {
  ubiquitous: [],
  event: ["trigger"],
  state: ["state"],
  unwanted: ["condition"],
  optional: ["feature"],
};

const ALL_PRECONDITIONS: readonly Precondition[] = ["feature", "state", "trigger", "condition"];

/** Order of the markers for parts a simple pattern does not use. */
const UNUSED_PART_ORDER: readonly Precondition[] = ["trigger", "state", "condition", "feature"];

/** Clause order in an EARS sentence: where, while, when; `condition` joins the response. */
const LEADING_CLAUSES: readonly (readonly [Precondition, "where" | "while" | "when"])[] = [
  ["feature", "where"],
  ["state", "while"],
  ["trigger", "when"],
];

/** One trailing full stop (ASCII or ideographic) and any whitespace before it. */
const TRAILING_FULL_STOP = /\s*[.。]$/u;
const MESSAGE_SEPARATOR = " — ";
const WHITESPACE_RUN = /\s+/gu;

/** A visible marker for a part a draft has not filled in yet, e.g. `‹missing: trigger›`. */
export function placeholder(name: string, language: Language): string {
  return `‹${WORDING[language].missing}: ${name}›`;
}

/** The part in NFC, trimmed, without one trailing full stop; `undefined` when blank or absent. */
export function cleanPart(part: string | undefined): string | undefined {
  const cleaned = part?.normalize("NFC").trim().replace(TRAILING_FULL_STOP, "");
  return cleaned === undefined || cleaned === "" ? undefined : cleaned;
}

/** The cleaned part, or its placeholder. */
export function partOrPlaceholder(
  part: string | undefined,
  name: string,
  language: Language,
): string {
  return cleanPart(part) ?? placeholder(name, language);
}

/** The text on one line: every whitespace run (newlines included) becomes one space. */
function oneLine(text: string): string {
  return text.replace(WHITESPACE_RUN, " ").trim();
}

function capitaliseFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Drops a leading "the system shall" / "hệ thống phải" (any case) the BA already wrote. */
function withoutShall(response: string, shall: string): string | undefined {
  const head = response.slice(0, shall.length);
  const rest = response.slice(shall.length);
  if (head.toLowerCase() !== shall || !/^(?:\s|$)/u.test(rest)) return response;
  return cleanPart(rest);
}

function preconditionsOf(ac: AcceptanceCriterion): readonly Precondition[] {
  if (ac.pattern !== "complex") return PATTERN_PRECONDITIONS[ac.pattern];
  return ALL_PRECONDITIONS.filter((name) => cleanPart(ac[name]) !== undefined);
}

function responseOf(ac: AcceptanceCriterion, language: Language): string {
  const shall = WORDING[language].shall;
  const response = cleanPart(ac.response);
  const stripped = response === undefined ? undefined : withoutShall(response, shall);
  return `${shall} ${stripped ?? placeholder("response", language)}`;
}

function sentenceOf(ac: AcceptanceCriterion, language: Language): string {
  const wording = WORDING[language];
  const used = new Set(preconditionsOf(ac));
  const part = (name: Precondition): string => partOrPlaceholder(ac[name], name, language);
  const leading = LEADING_CLAUSES.filter(([name]) => used.has(name)).map(
    ([name, keyword]) => `${wording[keyword]} ${part(name)}`,
  );
  const main = responseOf(ac, language);
  const last = used.has("condition")
    ? `${wording.if} ${part("condition")}${wording.then} ${main}`
    : main;
  return `${capitaliseFirst([...leading, last].join(", "))}.`;
}

/**
 * One marker per part a simple pattern does not use, so a reader never takes a conditional rule
 * for an unconditional one. `complex` uses every part it has, so it never gets markers.
 */
function unusedPartsSuffix(ac: AcceptanceCriterion, language: Language): string {
  if (ac.pattern === "complex") return "";
  const used = new Set(PATTERN_PRECONDITIONS[ac.pattern]);
  return UNUSED_PART_ORDER.filter((name) => !used.has(name))
    .flatMap((name) => {
      const value = cleanPart(ac[name]);
      return value === undefined
        ? []
        : [` ‹${WORDING[language].unused} ${name}: "${oneLine(value)}"›`];
    })
    .join("");
}

function messageText(message: Message, language: Language): string {
  const key = message.kind === "email" ? "subject" : "text";
  const value = message[key];
  return value === undefined ? placeholder(key, language) : `"${oneLine(value)}"`;
}

function messageSuffix(
  ac: AcceptanceCriterion,
  language: Language,
  messages: MessageLookup | undefined,
): string {
  if (messages === undefined) return "";
  return (ac.messages ?? [])
    .map((id) => {
      const message = messages.get(id);
      const text =
        message === undefined
          ? `‹${WORDING[language].unknown}: ${id}›`
          : messageText(message, language);
      return `${MESSAGE_SEPARATOR}${id}: ${text}`;
    })
    .join("");
}

/**
 * The acceptance criterion as one EARS sentence in `language` on one line, followed by a marker
 * for each part its pattern does not use and, when `messages` is given, the text of each
 * referenced Message. Never throws; the result is NFC-normalised.
 */
export function renderAcceptanceCriterion(
  ac: AcceptanceCriterion,
  language: Language,
  messages?: MessageLookup,
): string {
  const rendered = [
    sentenceOf(ac, language),
    unusedPartsSuffix(ac, language),
    messageSuffix(ac, language, messages),
  ].join("");
  return rendered.normalize("NFC");
}
