import type { Language } from "../schemas/common.ts";

// The words of the exported document, per Contract language. Identifiers (item IDs, enum values,
// reviewer ids) are never translated; only the headings and column titles are.

export interface DocxLabels {
  readonly cover: Readonly<Record<"version" | "hash" | "publishedAt" | "readiness", string>>;
  readonly contents: string;
  readonly requirements: string;
  readonly priority: string;
  readonly independentTest: string;
  readonly fields: string;
  readonly acceptanceCriteria: string;
  readonly messages: string;
  readonly openQuestions: string;
  readonly decisions: string;
  readonly supportingMaterial: string;
  readonly signOff: string;
  readonly signOffNote: string;
  readonly unresolved: string;
  readonly resolvedBy: string;
  readonly readinessPassed: string;
  readonly readinessFindings: (count: number) => string;
  readonly yes: string;
  readonly no: string;
  readonly none: string;
  readonly story: (who: string, what: string, why: string) => string;
  readonly fieldColumns: readonly [string, string, string, string, string, string, string];
  readonly messageColumns: readonly [string, string, string];
  readonly decisionColumns: readonly [string, string, string, string];
  readonly questionColumns: readonly [string, string, string, string];
  readonly materialColumns: readonly [string, string, string];
  readonly signOffColumns: readonly [string, string, string, string, string];
}

export const LABELS: Readonly<Record<Language, DocxLabels>> = {
  en: {
    cover: {
      version: "Contract Version",
      hash: "Content hash",
      publishedAt: "Published at",
      readiness: "Readiness Gate at publish",
    },
    contents: "Contents",
    requirements: "Requirements",
    priority: "Priority",
    independentTest: "Independent test",
    fields: "Fields",
    acceptanceCriteria: "Acceptance criteria",
    messages: "Messages",
    openQuestions: "Open Questions",
    decisions: "Decisions",
    supportingMaterial: "Supporting material",
    signOff: "Sign-off",
    signOffNote: "Signature and date are filled in by hand when the Sign-off is on paper.",
    unresolved: "unresolved",
    resolvedBy: "resolved by",
    readinessPassed: "passed",
    readinessFindings: (count) => `${String(count)} ${count === 1 ? "finding" : "findings"}`,
    yes: "yes",
    no: "no",
    none: "none",
    story: (who, what, why) => `As ${who}, I want ${what}, so that ${why}.`,
    fieldColumns: ["ID", "Name", "Type", "Mandatory", "Limits", "Format", "Default"],
    messageColumns: ["ID", "Kind", "Text"],
    decisionColumns: ["ID", "Decision", "Decided by", "Why"],
    questionColumns: ["ID", "Kind", "Question", "Status"],
    materialColumns: ["ID", "Title", "Reference"],
    signOffColumns: ["Reviewer", "ID", "Role", "Signature", "Date"],
  },
  vi: {
    cover: {
      version: "Phiên bản Hợp đồng",
      hash: "Mã băm nội dung",
      publishedAt: "Công bố lúc",
      readiness: "Cổng sẵn sàng khi công bố",
    },
    contents: "Mục lục",
    requirements: "Yêu cầu",
    priority: "Độ ưu tiên",
    independentTest: "Kiểm thử độc lập",
    fields: "Trường dữ liệu",
    acceptanceCriteria: "Tiêu chí chấp nhận",
    messages: "Thông điệp",
    openQuestions: "Câu hỏi mở",
    decisions: "Quyết định",
    supportingMaterial: "Tài liệu bổ trợ",
    signOff: "Xác nhận",
    signOffNote: "Chữ ký và ngày được điền tay khi xác nhận bằng giấy.",
    unresolved: "chưa giải quyết",
    resolvedBy: "đã giải quyết bởi",
    readinessPassed: "đạt",
    readinessFindings: (count) => `${String(count)} phát hiện`,
    yes: "có",
    no: "không",
    none: "không",
    story: (who, what, why) => `Là ${who}, tôi muốn ${what}, để ${why}.`,
    fieldColumns: ["ID", "Tên", "Kiểu", "Bắt buộc", "Giới hạn", "Định dạng", "Mặc định"],
    messageColumns: ["ID", "Loại", "Nội dung"],
    decisionColumns: ["ID", "Quyết định", "Người quyết định", "Lý do"],
    questionColumns: ["ID", "Loại", "Câu hỏi", "Trạng thái"],
    materialColumns: ["ID", "Tiêu đề", "Tham chiếu"],
    signOffColumns: ["Người duyệt", "ID", "Vai trò", "Chữ ký", "Ngày"],
  },
};
