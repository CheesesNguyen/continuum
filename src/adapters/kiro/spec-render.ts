import type { MessageLookup } from "../../render/ears.ts";
import { partOrPlaceholder, placeholder, renderAcceptanceCriterion } from "../../render/ears.ts";
import type { Language } from "../../schemas/common.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import type {
  OpenQuestion,
  Requirement,
  Story,
  SupportingMaterial,
} from "../../schemas/contract.ts";
import type { Field, FieldLimits } from "../../schemas/field.ts";
import type { Message } from "../../schemas/message.ts";

// Renders one published Contract Version as Kiro's `.kiro/specs/<feature>/requirements.md`
// (Phase 3 plan, "Specs"). One-way derived output: nothing ever reads it back, and Decisions,
// provenance and Sign-off stay in `.continuum/`. Pure: data in, text out, no decisions made.
// Acceptance criteria reuse the Review Surface wording from render/ears.ts.
//
// Contract text is put on one line and HTML-escaped (`&`, `<`, `>`), so it can never open or
// close the header comment, start a heading or list, or (with `|` escaped) break a table.

interface Labels {
  readonly story: (who: string, what: string, why: string) => string;
  readonly priority: string;
  readonly independentTest: string;
  readonly fields: string;
  readonly acceptanceCriteria: string;
  readonly messages: string;
  readonly openQuestions: string;
  readonly supportingMaterial: string;
  readonly yes: string;
  readonly no: string;
  readonly fieldColumns: readonly string[];
}

const LABELS: Readonly<Record<Language, Labels>> = {
  en: {
    story: (who, what, why) => `As ${who}, I want ${what}, so that ${why}.`,
    priority: "Priority",
    independentTest: "Independent test",
    fields: "Fields",
    acceptanceCriteria: "Acceptance criteria",
    messages: "Messages",
    openQuestions: "Open questions",
    supportingMaterial: "Supporting material",
    yes: "yes",
    no: "no",
    fieldColumns: ["ID", "Name", "Type", "Mandatory", "Limits", "Format", "Default"],
  },
  vi: {
    story: (who, what, why) => `Là ${who}, tôi muốn ${what}, để ${why}.`,
    priority: "Độ ưu tiên",
    independentTest: "Kiểm thử độc lập",
    fields: "Trường dữ liệu",
    acceptanceCriteria: "Tiêu chí chấp nhận",
    messages: "Thông điệp",
    openQuestions: "Câu hỏi mở",
    supportingMaterial: "Tài liệu bổ trợ",
    yes: "có",
    no: "không",
    fieldColumns: ["ID", "Tên", "Kiểu", "Bắt buộc", "Giới hạn", "Định dạng", "Mặc định"],
  },
};

/**
 * The Field attribute value a BA writes to say "nothing to describe". Equals `NONE` in
 * schemas/field.ts, which this renderer may import only as types (lint boundary C1b).
 */
const NONE = "none";
/** Printed for an attribute stated as `none`, as on the Review Surface. */
const NONE_MARK = "—";

/** Fixed order so output does not depend on key order in the YAML file. */
const LIMIT_KEYS = [
  "minLength",
  "maxLength",
  "min",
  "max",
  "maxItems",
  "maxSizeMb",
  "allowed",
] as const satisfies readonly (keyof FieldLimits)[];

const HTML_ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;" };
const HTML_SPECIAL = /[&<>]/gu;
const WHITESPACE_RUN = /\s+/gu;
/** A line start Markdown would read as a heading, quote, list item or rule. */
const BLOCK_MARKER = /^(?:#|>|[-+*=_]|\d+[.)])/u;

type Block = readonly string[];

/** Contract text as safe inline Markdown: one line, HTML-escaped. */
function inline(text: string): string {
  return text
    .replace(WHITESPACE_RUN, " ")
    .trim()
    .replace(HTML_SPECIAL, (c) => HTML_ESCAPES[c] ?? c);
}

/** Inline text that starts a line: a leading block marker is backslash-escaped. */
function paragraph(text: string): string {
  const safe = inline(text);
  return BLOCK_MARKER.test(safe) ? `\\${safe}` : safe;
}

/** Inline text inside a table cell: `\` and then `|` are escaped too, so no `|` ends the cell. */
function cell(text: string): string {
  return inline(text).replaceAll("\\", "\\\\").replaceAll("|", "\\|");
}

function header(version: ContractVersion): Block {
  const sentence =
    `continuum: generated from ${version.contract.feature.id} ${version.version} ` +
    `${version.contentHash}; edits are overwritten; change the Contract with the ` +
    `continuum-ba skill`;
  return [`<!-- ${sentence} -->`, "", sentence];
}

function storyLine(story: Story | undefined, language: Language): string {
  const part = (name: keyof Story): string => partOrPlaceholder(story?.[name], name, language);
  return paragraph(LABELS[language].story(part("who"), part("what"), part("why")));
}

function limitsText(limits: Field["limits"], language: Language): string {
  if (limits === NONE) return NONE_MARK;
  const described = LIMIT_KEYS.flatMap((key) => {
    const value = limits?.[key];
    if (value === undefined) return [];
    const shown = Array.isArray(value) ? `[${value.map((v) => `"${v}"`).join(", ")}]` : value;
    return [`${key} ${String(shown)}`];
  });
  return described.length === 0 ? placeholder("limits", language) : described.join(", ");
}

function attributeText(
  value: string | number | boolean | undefined,
  name: string,
  language: Language,
): string {
  if (value === undefined) return placeholder(name, language);
  return value === NONE ? NONE_MARK : String(value);
}

function fieldRow(field: Field, language: Language): string {
  const labels = LABELS[language];
  const mandatory =
    field.mandatory === undefined
      ? placeholder("mandatory", language)
      : labels[field.mandatory ? "yes" : "no"];
  const cells = [
    field.id,
    field.name,
    field.type,
    mandatory,
    limitsText(field.limits, language),
    attributeText(field.format, "format", language),
    attributeText(field.default, "default", language),
  ];
  return `| ${cells.map(cell).join(" | ")} |`;
}

function fieldsBlocks(fields: readonly Field[], language: Language): Block[] {
  if (fields.length === 0) return [];
  const columns = LABELS[language].fieldColumns;
  const table = [
    `| ${columns.join(" | ")} |`,
    `|${columns.map(() => " --- |").join("")}`,
    ...fields.map((field) => fieldRow(field, language)),
  ];
  return [[`### ${LABELS[language].fields}`], table];
}

function acceptanceBlocks(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
): Block[] {
  const lines = requirement.acceptanceCriteria.map((ac, index) => {
    const sentence = inline(renderAcceptanceCriterion(ac, language, messages));
    return `${String(index + 1)}. ${ac.id}: ${sentence}`;
  });
  const body = lines.length > 0 ? lines : [`- ${placeholder("acceptanceCriteria", language)}`];
  return [[`### ${LABELS[language].acceptanceCriteria}`], body];
}

function requirementBlocks(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
): Block[] {
  const labels = LABELS[language];
  const part = (name: "title" | "priority" | "independentTest"): string =>
    inline(partOrPlaceholder(requirement[name], name, language));
  const summary = [
    `- ${labels.priority}: ${part("priority")}`,
    `- ${labels.independentTest}: ${part("independentTest")}`,
  ];
  return [
    [`## ${requirement.id} ${part("title")}`],
    ...(requirement.kind === "story" ? [[storyLine(requirement.story, language)]] : []),
    summary,
    ...fieldsBlocks(requirement.fields ?? [], language),
    ...acceptanceBlocks(requirement, language, messages),
  ];
}

function messageLine(message: Message, language: Language): string {
  const key = message.kind === "email" ? "subject" : "text";
  const value = message[key];
  const text = value === undefined ? placeholder(key, language) : `"${value}"`;
  return `- ${message.id} (${message.kind}): ${inline(text)}`;
}

const openQuestionLine = (question: OpenQuestion): string =>
  `- ${question.id}: ${inline(question.question)}`;

function supportingLine(material: SupportingMaterial): string {
  const ref = material.ref === undefined ? "" : `: ${inline(material.ref)}`;
  return `- ${material.id} ${inline(material.title)}${ref}`;
}

function listBlocks<T>(heading: string, items: readonly T[], line: (item: T) => string): Block[] {
  return items.length === 0 ? [] : [[`## ${heading}`], items.map(line)];
}

/**
 * The Contract Version as Kiro `requirements.md` text in `language`: a generated header, then the
 * feature, every Requirement with its Fields and acceptance criteria, the Messages, the
 * still-open questions and the supporting material. NFC-normalised, ends with one newline,
 * byte-stable. Never throws: a draft-era version renders visible placeholders.
 */
export function renderKiroRequirements(version: ContractVersion, language: Language): string {
  const { contract } = version;
  const labels = LABELS[language];
  const messages: MessageLookup = new Map(contract.messages.map((m) => [m.id, m]));
  const summary = contract.feature.summary;
  const open = contract.openQuestions.filter((question) => question.resolvedBy == null);
  const blocks: Block[] = [
    header(version),
    [`# ${inline(contract.feature.title)}`],
    ...(summary === undefined ? [] : [[paragraph(summary)]]),
    ...contract.requirements.flatMap((r) => requirementBlocks(r, language, messages)),
    ...listBlocks(labels.messages, contract.messages, (m) => messageLine(m, language)),
    ...listBlocks(labels.openQuestions, open, openQuestionLine),
    ...listBlocks(labels.supportingMaterial, contract.supportingMaterial, supportingLine),
  ];
  return `${blocks.map((block) => block.join("\n")).join("\n\n")}\n`.normalize("NFC");
}
