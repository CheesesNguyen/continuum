import { partOrPlaceholder, placeholder, renderAcceptanceCriterion } from "../render/ears.ts";
import type { MessageLookup } from "../render/ears.ts";
import type {
  ContentHash,
  ContractItemId,
  ContractVersionRef,
  Language,
  Provenance,
} from "../schemas/common.ts";
import type { Contract, OpenQuestion, Requirement } from "../schemas/contract.ts";
import type { Field } from "../schemas/field.ts";
import type { Message } from "../schemas/message.ts";
import { signoffLine } from "./signoff-line.ts";

// Renders a Contract Version as Confluence storage-format XHTML for the Review Surface. Pure and
// deterministic: the same input gives the same bytes. Every item ID is a heading with an anchor
// macro, so the nearest ID above a direct edit or an inline comment can be found by text alone.
// All Contract text is escaped; `]]>` becomes `]]&gt;` because `>` is always escaped.

export interface CarriedComment {
  readonly ref: string;
  /** The Contract Version the comment was first made on. */
  readonly onVersion: ContractVersionRef;
  readonly anchor: ContractItemId | null;
  readonly author: string;
  readonly text: string;
}

export interface PageInput {
  readonly contract: Contract;
  readonly language: Language;
  readonly contractVersion: ContractVersionRef;
  readonly contentHash: ContentHash;
  readonly carriedComments: readonly CarriedComment[];
}

interface Labels {
  readonly signoffHeading: string;
  readonly signoffIntro: string;
  readonly requirements: string;
  readonly fields: string;
  readonly messages: string;
  readonly openQuestions: string;
  readonly supportingMaterial: string;
  readonly carried: string;
  readonly carriedFrom: string;
  readonly anchoredTo: string;
  readonly version: string;
  readonly aiInferred: string;
  readonly priority: string;
  readonly independentTest: string;
  readonly unresolved: string;
  readonly resolvedBy: string;
}

const LABELS: Readonly<Record<Language, Labels>> = {
  en: {
    signoffHeading: "Sign-off",
    signoffIntro:
      "To sign off this version, post the line below as a footer comment from your own account.",
    requirements: "Requirements",
    fields: "Fields",
    messages: "Messages",
    openQuestions: "Open Questions",
    supportingMaterial: "Supporting material",
    carried: "Carried-forward comments",
    carriedFrom: "from",
    anchoredTo: "on",
    version: "Version",
    aiInferred: "AI-inferred, please confirm",
    priority: "Priority",
    independentTest: "Independent test",
    unresolved: "unresolved",
    resolvedBy: "resolved by",
  },
  vi: {
    signoffHeading: "Xác nhận (Sign-off)",
    signoffIntro:
      "Để xác nhận phiên bản này, hãy đăng dòng dưới đây thành bình luận cuối trang bằng tài khoản của chính bạn.",
    requirements: "Yêu cầu",
    fields: "Trường dữ liệu",
    messages: "Thông điệp",
    openQuestions: "Câu hỏi mở",
    supportingMaterial: "Tài liệu bổ trợ",
    carried: "Bình luận chuyển tiếp",
    carriedFrom: "từ",
    anchoredTo: "tại",
    version: "Phiên bản",
    aiInferred: "AI suy luận, vui lòng xác nhận",
    priority: "Độ ưu tiên",
    independentTest: "Kiểm thử độc lập",
    unresolved: "chưa giải quyết",
    resolvedBy: "đã giải quyết bởi",
  },
};

/** XML 1.0 forbids these; Confluence refuses a storage body that holds one. */
// eslint-disable-next-line no-control-regex
const XML_CONTROL_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/gu;

export function escapeXhtml(text: string): string {
  return text
    .replace(XML_CONTROL_CHARACTERS, "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const anchorMacro = (id: string): string =>
  `<ac:structured-macro ac:name="anchor" ac:schema-version="1"><ac:parameter ac:name="">${id}</ac:parameter></ac:structured-macro>`;

const mark = (provenance: Provenance, labels: Labels): string =>
  provenance === "ai-inferred" ? ` <strong>[${escapeXhtml(labels.aiInferred)}]</strong>` : "";

/** One line: a heading whose text starts with the item ID right after its anchor macro. */
function heading(
  level: 2 | 3,
  id: string,
  title: string | undefined,
  provenance: Provenance | undefined,
  labels: Labels,
): string {
  const text = title === undefined ? id : `${id} ${escapeXhtml(title)}`;
  const flag = provenance === undefined ? "" : mark(provenance, labels);
  return `<h${String(level)}>${anchorMacro(id)}${text}${flag}</h${String(level)}>`;
}

const paragraph = (text: string): string => `<p>${escapeXhtml(text)}</p>`;

function fieldLines(field: Field, labels: Labels): string[] {
  const parts = [
    field.type,
    ...(field.mandatory === undefined ? [] : [`mandatory: ${String(field.mandatory)}`]),
  ];
  return [heading(3, field.id, field.name, field.provenance, labels), paragraph(parts.join("; "))];
}

function requirementLines(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
  labels: Labels,
): string[] {
  const title = partOrPlaceholder(requirement.title, "title", language);
  const story =
    requirement.kind === "story"
      ? [
          paragraph(
            [
              partOrPlaceholder(requirement.story?.who, "who", language),
              partOrPlaceholder(requirement.story?.what, "what", language),
              partOrPlaceholder(requirement.story?.why, "why", language),
            ].join(" / "),
          ),
        ]
      : [];
  return [
    heading(2, requirement.id, title, requirement.provenance, labels),
    ...story,
    paragraph(
      `${labels.priority}: ${partOrPlaceholder(requirement.priority, "priority", language)}`,
    ),
    paragraph(
      `${labels.independentTest}: ${partOrPlaceholder(requirement.independentTest, "independentTest", language)}`,
    ),
    ...(requirement.fields ?? []).flatMap((field) => fieldLines(field, labels)),
    ...(requirement.acceptanceCriteria.length === 0
      ? [paragraph(placeholder("acceptanceCriteria", language))]
      : requirement.acceptanceCriteria.flatMap((ac) => [
          heading(3, ac.id, undefined, ac.provenance, labels),
          paragraph(renderAcceptanceCriterion(ac, language, messages)),
        ])),
  ];
}

function messageBody(message: Message, language: Language): string {
  const parts = [message.subject, message.text, message.body, message.to].flatMap((part) =>
    part === undefined ? [] : [part.trim()],
  );
  return parts.length === 0 ? placeholder("text", language) : parts.join("\n");
}

function messageLines(message: Message, language: Language, labels: Labels): string[] {
  return [
    heading(3, message.id, message.kind, message.provenance, labels),
    paragraph(messageBody(message, language)),
  ];
}

function openQuestionLines(question: OpenQuestion, labels: Labels): string[] {
  const status =
    question.resolvedBy == null ? labels.unresolved : `${labels.resolvedBy} ${question.resolvedBy}`;
  return [
    heading(3, question.id, question.kind, undefined, labels),
    paragraph(`${question.question} (${status})`),
  ];
}

function section(title: string, body: readonly string[]): string[] {
  return body.length === 0 ? [] : [`<h2>${escapeXhtml(title)}</h2>`, ...body];
}

function carriedLines(comments: readonly CarriedComment[], labels: Labels): string[] {
  const items = comments.map((c) => {
    const where = c.anchor === null ? "" : ` ${labels.anchoredTo} ${c.anchor}`;
    const head = `${c.ref} (${labels.carriedFrom} ${c.onVersion}${where}) ${c.author}: `;
    return `<li>${escapeXhtml(head)}${escapeXhtml(c.text)}</li>`;
  });
  return items.length === 0 ? [] : ["<ul>", ...items, "</ul>"];
}

/** The page body in Confluence storage format; NFC-normalised, one block per line, ends with `\n`. */
export function renderPage(input: PageInput): string {
  const { contract, language } = input;
  const labels = LABELS[language];
  const messages: MessageLookup = new Map(contract.messages.map((m) => [m.id, m]));
  const line = signoffLine(contract.feature.id, input.contractVersion, input.contentHash);
  const lines = [
    `<h1>${escapeXhtml(contract.feature.title)}</h1>`,
    paragraph(`${labels.version}: ${input.contractVersion}`),
    ...section(labels.signoffHeading, [
      paragraph(labels.signoffIntro),
      `<p><code>${escapeXhtml(line)}</code></p>`,
    ]),
    ...section(
      labels.requirements,
      contract.requirements.flatMap((r) => requirementLines(r, language, messages, labels)),
    ),
    ...section(
      labels.messages,
      contract.messages.flatMap((m) => messageLines(m, language, labels)),
    ),
    ...section(
      labels.openQuestions,
      contract.openQuestions.flatMap((q) => openQuestionLines(q, labels)),
    ),
    ...section(
      labels.supportingMaterial,
      contract.supportingMaterial.flatMap((s) => [
        heading(3, s.id, s.title, undefined, labels),
        ...(s.ref === undefined ? [] : [paragraph(s.ref)]),
      ]),
    ),
    ...section(labels.carried, carriedLines(input.carriedComments, labels)),
  ];
  return `${lines.join("\n")}\n`.normalize("NFC");
}
