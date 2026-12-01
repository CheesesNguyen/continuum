import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from "docx";
import { partOrPlaceholder, placeholder, renderAcceptanceCriterion } from "../render/ears.ts";
import type { MessageLookup } from "../render/ears.ts";
import type { Language } from "../schemas/common.ts";
import type { RequiredReviewer } from "../schemas/config.ts";
import type { Message } from "../schemas/message.ts";
import type { Field } from "../schemas/field.ts";
import { NONE } from "../schemas/field.ts";
import type { Requirement } from "../schemas/contract.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import type { DocxLabels } from "./labels.ts";
import { LABELS } from "./labels.ts";

// `continuum export docx` (REV-07, SC6): a Contract Version as a Word document, for the people
// who sign on paper. Returns bytes; `io/export-write.ts` writes them. The only file that imports
// `docx` and the only one allowed to assign `globalThis.Date` (eslint.config.js, W0-5): the
// library stamps `new Date()` into docProps/core.xml and, through fflate, `Date.now()` into every
// zip entry, so the clock is frozen at `publishedAt` while the zip is built. That swap is not
// reentrant: one export per process, never two at once.

export interface DocxInput {
  readonly version: ContractVersion;
  readonly language: Language;
  readonly reviewers: readonly RequiredReviewer[];
  /** The feature's Decisions; only those the version published (`version.decisions`) are shown. */
  readonly decisions: readonly Decision[];
}

const FONT = "Arial";
const BODY_SIZE = 22;
const PAGE_WIDTH_DXA = 9026;
const BULLETS = "continuum-bullets";
const HEADER_FILL = "D9E2F3";
const CELL_MARGIN_DXA = 80;
const THIN_BORDER = { style: BorderStyle.SINGLE, size: 4, color: "999999" } as const;
const CELL_BORDERS = {
  top: THIN_BORDER,
  bottom: THIN_BORDER,
  left: THIN_BORDER,
  right: THIN_BORDER,
} as const;
const LIMIT_KEYS = [
  "minLength",
  "maxLength",
  "min",
  "max",
  "maxItems",
  "maxSizeMb",
  "allowed",
] as const;

type Block = Paragraph | Table | TableOfContents;

const text = (value: string, options: { bold?: boolean } = {}): TextRun =>
  new TextRun({ text: value.normalize("NFC"), ...options });

const body = (value: string): Paragraph => new Paragraph({ children: [text(value)] });

type Level = (typeof HeadingLevel)[keyof typeof HeadingLevel];

const heading = (value: string, level: Level): Paragraph =>
  new Paragraph({ heading: level, children: [text(value)] });

const bullet = (id: string, value: string): Paragraph =>
  new Paragraph({
    numbering: { reference: BULLETS, level: 0 },
    children: [text(id, { bold: true }), text(`: ${value}`)],
  });

function cell(value: string, width: number, isHeader: boolean): TableCell {
  return new TableCell({
    borders: CELL_BORDERS,
    width: { size: width, type: WidthType.DXA },
    margins: { top: CELL_MARGIN_DXA, bottom: CELL_MARGIN_DXA, left: 100, right: 100 },
    ...(isHeader ? { shading: { fill: HEADER_FILL, type: ShadingType.CLEAR, color: "auto" } } : {}),
    children: [new Paragraph({ children: [text(value, { bold: isHeader })] })],
  });
}

/** A table with a shaded header row; columns share the page width in the given proportions. */
function tableOf(
  header: readonly string[],
  rows: readonly (readonly string[])[],
  weights: readonly number[],
): Table {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const widths = weights.map((weight) => Math.floor((PAGE_WIDTH_DXA * weight) / total));
  const line = (cells: readonly string[], isHeader: boolean) =>
    new TableRow({
      tableHeader: isHeader,
      cantSplit: true,
      children: cells.map((value, index) => cell(value, widths[index] ?? 0, isHeader)),
    });
  return new Table({
    width: { size: widths.reduce((sum, width) => sum + width, 0), type: WidthType.DXA },
    columnWidths: widths,
    rows: [line(header, true), ...rows.map((row) => line(row, false))],
  });
}

function limitsText(field: Field, language: Language, labels: DocxLabels): string {
  const { limits } = field;
  if (limits === NONE) return labels.none;
  const parts = LIMIT_KEYS.flatMap((key) => {
    const value = limits?.[key];
    if (value === undefined) return [];
    return [`${key} ${Array.isArray(value) ? value.join(", ") : String(value)}`];
  });
  return parts.length === 0 ? placeholder("limits", language) : parts.join("; ");
}

function attribute(
  value: string | number | boolean | undefined,
  name: string,
  language: Language,
  labels: DocxLabels,
): string {
  if (value === undefined) return placeholder(name, language);
  return value === NONE ? labels.none : String(value);
}

function fieldRow(field: Field, language: Language, labels: DocxLabels): string[] {
  const mandatory =
    field.mandatory === undefined
      ? placeholder("mandatory", language)
      : labels[field.mandatory ? "yes" : "no"];
  return [
    field.id,
    field.name,
    field.type,
    mandatory,
    limitsText(field, language, labels),
    attribute(field.format, "format", language, labels),
    attribute(field.default, "default", language, labels),
  ];
}

function requirementBlocks(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
): Block[] {
  const labels = LABELS[language];
  const part = (name: "title" | "priority" | "independentTest"): string =>
    partOrPlaceholder(requirement[name], name, language);
  const story =
    requirement.kind === "story"
      ? [
          body(
            labels.story(
              partOrPlaceholder(requirement.story?.who, "who", language),
              partOrPlaceholder(requirement.story?.what, "what", language),
              partOrPlaceholder(requirement.story?.why, "why", language),
            ),
          ),
        ]
      : [];
  const fields = requirement.fields ?? [];
  const acceptance =
    requirement.acceptanceCriteria.length === 0
      ? [body(placeholder("acceptanceCriteria", language))]
      : requirement.acceptanceCriteria.map((ac) =>
          bullet(ac.id, renderAcceptanceCriterion(ac, language, messages)),
        );
  return [
    heading(`${requirement.id} ${part("title")}`, HeadingLevel.HEADING_2),
    ...story,
    body(`${labels.priority}: ${part("priority")}`),
    body(`${labels.independentTest}: ${part("independentTest")}`),
    ...(fields.length === 0
      ? []
      : [
          heading(labels.fields, HeadingLevel.HEADING_3),
          tableOf(
            labels.fieldColumns,
            fields.map((field) => fieldRow(field, language, labels)),
            [14, 14, 9, 10, 20, 15, 15],
          ),
        ]),
    heading(labels.acceptanceCriteria, HeadingLevel.HEADING_3),
    ...acceptance,
  ];
}

function messageText(message: Message): string {
  if (message.kind !== "email") return message.text ?? "";
  const lines = [
    message.to === undefined ? "" : `To: ${message.to}`,
    message.cc === undefined ? "" : `Cc: ${message.cc}`,
    message.subject === undefined ? "" : `Subject: ${message.subject}`,
    message.body?.trim() ?? "",
  ];
  return lines.filter((line) => line !== "").join(" | ");
}

function coverBlocks(input: DocxInput, labels: DocxLabels): Block[] {
  const { version } = input;
  const { readiness } = version;
  const readinessText = readiness.passed
    ? labels.readinessPassed
    : labels.readinessFindings(readiness.findings);
  return [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      alignment: AlignmentType.LEFT,
      children: [text(version.contract.feature.title)],
    }),
    body(`${labels.cover.version}: ${version.version}`),
    body(`${labels.cover.hash}: ${version.contentHash}`),
    body(`${labels.cover.publishedAt}: ${version.publishedAt}`),
    body(`${labels.cover.readiness}: ${readinessText}`),
    ...(version.contract.feature.summary === undefined
      ? []
      : [body(version.contract.feature.summary.trim())]),
  ];
}

function sections(input: DocxInput, labels: DocxLabels): Block[] {
  const { contract } = input.version;
  const { language } = input;
  const messages: MessageLookup = new Map(contract.messages.map((m) => [m.id, m]));
  const published = new Set(input.version.decisions.map((decision) => decision.id));
  const decisions = input.decisions.filter((decision) => published.has(decision.id));
  const list = <T>(title: string, items: readonly T[], table: (rows: readonly T[]) => Table) =>
    items.length === 0 ? [] : [heading(title, HeadingLevel.HEADING_1), table(items)];
  return [
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [text(labels.contents)] }),
    new TableOfContents(labels.contents, { hyperlink: true, headingStyleRange: "1-2" }),
    heading(labels.requirements, HeadingLevel.HEADING_1),
    ...contract.requirements.flatMap((r) => requirementBlocks(r, language, messages)),
    ...list(labels.messages, contract.messages, (rows) =>
      tableOf(
        labels.messageColumns,
        rows.map((m) => [m.id, m.kind, messageText(m)]),
        [14, 12, 74],
      ),
    ),
    ...list(labels.openQuestions, contract.openQuestions, (rows) =>
      tableOf(
        labels.questionColumns,
        rows.map((q) => [
          q.id,
          q.kind,
          q.question,
          q.resolvedBy == null ? labels.unresolved : `${labels.resolvedBy} ${q.resolvedBy}`,
        ]),
        [14, 16, 46, 24],
      ),
    ),
    ...list(labels.decisions, decisions, (rows) =>
      tableOf(
        labels.decisionColumns,
        rows.map((d) => [d.id, d.what, d.decidedBy, d.why]),
        [22, 28, 15, 35],
      ),
    ),
    ...list(labels.supportingMaterial, contract.supportingMaterial, (rows) =>
      tableOf(
        labels.materialColumns,
        rows.map((m) => [m.id, m.title, m.ref ?? ""]),
        [15, 40, 45],
      ),
    ),
    heading(labels.signOff, HeadingLevel.HEADING_1),
    body(labels.signOffNote),
    tableOf(
      labels.signOffColumns,
      input.reviewers.map((r) => [r.name, r.id, r.role ?? "", "", ""]),
      [24, 18, 12, 28, 18],
    ),
  ];
}

const HEADING_RUN = { font: FONT, bold: true } as const;
const headingStyle = (id: string, size: number, before: number) => ({
  id,
  name: id,
  basedOn: "Normal",
  next: "Normal",
  quickFormat: true,
  run: { ...HEADING_RUN, size },
  paragraph: { spacing: { before, after: 120 }, keepNext: true },
});

function documentOf(input: DocxInput, labels: DocxLabels): Document {
  const { version } = input;
  return new Document({
    creator: "continuum",
    lastModifiedBy: "continuum",
    title: version.contract.feature.title,
    description: `${version.version} ${version.contentHash}`,
    features: { updateFields: true },
    styles: {
      default: { document: { run: { font: FONT, size: BODY_SIZE } } },
      paragraphStyles: [
        headingStyle("Title", 48, 0),
        headingStyle("Heading1", 32, 360),
        headingStyle("Heading2", 28, 240),
        headingStyle("Heading3", 24, 200),
      ],
    },
    numbering: {
      config: [
        {
          reference: BULLETS,
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 720, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [{ children: [...coverBlocks(input, labels), ...sections(input, labels)] }],
  });
}

/** `Date` pinned to one instant: `new Date()` and `Date.now()` both return it. */
function frozenDate(instant: number): DateConstructor {
  const RealDate = globalThis.Date;
  class FrozenDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(instant);
      else super(...(args as [number]));
    }
    static override now(): number {
      return instant;
    }
  }
  return FrozenDate as unknown as DateConstructor;
}

/**
 * The .docx bytes of a Contract Version, byte-identical on every run: the clock is frozen at the
 * version's `publishedAt` while the zip is built, and restored afterwards, also on a throw.
 */
export async function buildDocx(input: DocxInput): Promise<Uint8Array> {
  const instant = Date.parse(input.version.publishedAt);
  if (Number.isNaN(instant)) throw new RangeError("publishedAt is not a date");
  const labels = LABELS[input.language];
  const RealDate = globalThis.Date;
  globalThis.Date = frozenDate(instant);
  try {
    return await Packer.toBuffer(documentOf(input, labels));
  } finally {
    globalThis.Date = RealDate;
  }
}
