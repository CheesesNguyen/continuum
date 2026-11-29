import type { Language } from "../schemas/common.ts";
import type {
  Contract,
  OpenQuestion,
  Requirement,
  Story,
  SupportingMaterial,
} from "../schemas/contract.ts";
import type { Field, FieldLimits } from "../schemas/field.ts";
import { NONE } from "../schemas/field.ts";
import type { MessageLookup } from "./ears.ts";
import { partOrPlaceholder, placeholder, renderAcceptanceCriterion } from "./ears.ts";

// Renders a whole Contract as deterministic, Markdown-like plain text for `status --contract` and
// the Review Surface. Drafts render with visible placeholders and never throw. Enum values (Field
// type, Open Question kind, priority) stay as stored: they are identifiers, not prose.

interface Labels {
  readonly story: (who: string, what: string, why: string) => string;
  readonly priority: string;
  readonly independentTest: string;
  readonly fields: string;
  readonly acceptanceCriteria: string;
  readonly openQuestions: string;
  readonly supportingMaterial: string;
  readonly unresolved: string;
  readonly resolvedBy: string;
  readonly yes: string;
  readonly no: string;
  readonly field: Readonly<Record<"type" | "mandatory" | "limits" | "format" | "default", string>>;
}

const LABELS: Readonly<Record<Language, Labels>> = {
  en: {
    story: (who, what, why) => `As ${who}, I want ${what}, so that ${why}.`,
    priority: "Priority",
    independentTest: "Independent test",
    fields: "Fields:",
    acceptanceCriteria: "Acceptance criteria:",
    openQuestions: "## Open Questions",
    supportingMaterial: "## Supporting material",
    unresolved: "unresolved",
    resolvedBy: "resolved by",
    yes: "yes",
    no: "no",
    field: {
      type: "type",
      mandatory: "mandatory",
      limits: "limits",
      format: "format",
      default: "default",
    },
  },
  vi: {
    story: (who, what, why) => `Là ${who}, tôi muốn ${what}, để ${why}.`,
    priority: "Độ ưu tiên",
    independentTest: "Kiểm thử độc lập",
    fields: "Trường dữ liệu:",
    acceptanceCriteria: "Tiêu chí chấp nhận:",
    openQuestions: "## Câu hỏi mở",
    supportingMaterial: "## Tài liệu bổ trợ",
    unresolved: "chưa giải quyết",
    resolvedBy: "đã giải quyết bởi",
    yes: "có",
    no: "không",
    field: {
      type: "kiểu",
      mandatory: "bắt buộc",
      limits: "giới hạn",
      format: "định dạng",
      default: "mặc định",
    },
  },
};

/** Printed for an attribute the BA stated has no value (`none`). */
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

type Section = readonly string[];

function storyLine(story: Story | undefined, language: Language): string {
  const part = (name: keyof Story): string => partOrPlaceholder(story?.[name], name, language);
  return LABELS[language].story(part("who"), part("what"), part("why"));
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

function fieldLine(field: Field, language: Language): string {
  const labels = LABELS[language];
  const mandatory =
    field.mandatory === undefined
      ? placeholder("mandatory", language)
      : labels[field.mandatory ? "yes" : "no"];
  const attributes = [
    `${labels.field.type}: ${field.type}`,
    `${labels.field.mandatory}: ${mandatory}`,
    `${labels.field.limits}: ${limitsText(field.limits, language)}`,
    `${labels.field.format}: ${attributeText(field.format, "format", language)}`,
    `${labels.field.default}: ${attributeText(field.default, "default", language)}`,
  ];
  return `- ${field.id} ${field.name} (${attributes.join("; ")})`;
}

function acceptanceSection(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
): Section {
  const lines = requirement.acceptanceCriteria.map(
    (ac) => `- ${ac.id}: ${renderAcceptanceCriterion(ac, language, messages)}`,
  );
  const body = lines.length > 0 ? lines : [`- ${placeholder("acceptanceCriteria", language)}`];
  return [LABELS[language].acceptanceCriteria, ...body];
}

function requirementSections(
  requirement: Requirement,
  language: Language,
  messages: MessageLookup,
): Section[] {
  const labels = LABELS[language];
  const part = (name: "title" | "priority" | "independentTest"): string =>
    partOrPlaceholder(requirement[name], name, language);
  const summary = [
    ...(requirement.kind === "story" ? [storyLine(requirement.story, language)] : []),
    `${labels.priority}: ${part("priority")}`,
    `${labels.independentTest}: ${part("independentTest")}`,
  ];
  const fields = requirement.fields ?? [];
  return [
    [`## ${requirement.id} ${part("title")}`],
    summary,
    ...(fields.length > 0 ? [[labels.fields, ...fields.map((f) => fieldLine(f, language))]] : []),
    acceptanceSection(requirement, language, messages),
  ];
}

function openQuestionLine(question: OpenQuestion, language: Language): string {
  const labels = LABELS[language];
  const status =
    question.resolvedBy == null ? labels.unresolved : `${labels.resolvedBy} ${question.resolvedBy}`;
  return `- ${question.id} (${question.kind}, ${status}): ${question.question}`;
}

function listSections<T>(heading: string, items: readonly T[], line: (item: T) => string) {
  return items.length === 0 ? [] : [[heading], items.map(line)];
}

const supportingLine = (material: SupportingMaterial): string =>
  `- ${material.id} ${material.title}`;

/** The Contract as deterministic plain text in `language`; NFC-normalised, ends with a newline. */
export function renderContract(contract: Contract, language: Language): string {
  const labels = LABELS[language];
  const messages: MessageLookup = new Map(contract.messages.map((m) => [m.id, m]));
  const sections: Section[] = [
    [`# ${contract.feature.title}`],
    ...contract.requirements.flatMap((r) => requirementSections(r, language, messages)),
    ...listSections(labels.openQuestions, contract.openQuestions, (q) =>
      openQuestionLine(q, language),
    ),
    ...listSections(labels.supportingMaterial, contract.supportingMaterial, supportingLine),
  ];
  return `${sections.map((section) => section.join("\n")).join("\n\n")}\n`.normalize("NFC");
}
