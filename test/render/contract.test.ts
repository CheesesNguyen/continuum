import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { loadYaml } from "../../src/io/yaml.ts";
import { renderContract } from "../../src/render/contract.ts";
import { Contract } from "../../src/schemas/contract.ts";

function loadContract(relativePath: string): Contract {
  const text = readFileSync(new URL(`../fixtures/${relativePath}`, import.meta.url), "utf8");
  const result = loadYaml(text, Contract, relativePath);
  if (!result.ok) throw new Error(`fixture ${relativePath} does not load`);
  return result.value;
}

const MINIMAL = loadContract("synthetic/minimal-valid.yaml");
const DRAFT = loadContract("synthetic/incomplete-draft.yaml");
const RESOLVED = loadContract("features/directory-search/resolved/contract.yaml");

const MINIMAL_EN = [
  "# Password reset",
  "",
  "## REQ-001 Request a reset link",
  "",
  "As a registered user, I want reset my password by email, so that regain access to my account.",
  "Priority: P1",
  "Independent test: Request a reset for a known account and log in with the new password",
  "",
  "Fields:",
  "- REQ-001.FLD-01 Email (type: email; mandatory: yes; limits: maxLength 255; format: —; default: —)",
  "",
  "Acceptance criteria:",
  "- REQ-001.AC-01: When the user submits a known email address, the system shall send MSG-002 to" +
    ' that address. — MSG-002: "Reset your password"',
  "- REQ-001.AC-02: If the email address matches no account, then the system shall show MSG-001" +
    ' and send no email. — MSG-001: "We could not find an account with that email address."',
  "",
  "## REQ-002 Reset links expire",
  "",
  "Priority: ‹missing: priority›",
  "Independent test: ‹missing: independentTest›",
  "",
  "Acceptance criteria:",
  "- REQ-002.AC-01: The system shall reject a reset link older than 30 minutes.",
  "",
  "## Open Questions",
  "",
  "- OQ-001 (question, unresolved): Should a used reset link stay valid until it expires?",
  "",
  "## Supporting material",
  "",
  "- SUP-001 Reset screen mockups",
  "",
].join("\n");

describe("renderContract", () => {
  test("renders the minimal synthetic Contract in English", () => {
    // Act
    const rendered = renderContract(MINIMAL, "en");

    // Assert
    expect(rendered).toBe(MINIMAL_EN);
  });

  test("renders the minimal synthetic Contract with Vietnamese wording", () => {
    // Act
    const lines = renderContract(MINIMAL, "vi").split("\n");

    // Assert
    expect(lines).toContain(
      "Là a registered user, tôi muốn reset my password by email, để regain access to my account.",
    );
    expect(lines).toContain("Độ ưu tiên: P1");
    expect(lines).toContain("Độ ưu tiên: ‹thiếu: priority›");
    expect(lines).toContain(
      "Kiểm thử độc lập: Request a reset for a known account and log in with the new password",
    );
    expect(lines).toContain(
      "- REQ-001.FLD-01 Email (kiểu: email; bắt buộc: có; giới hạn: maxLength 255;" +
        " định dạng: —; mặc định: —)",
    );
    expect(lines).toContain(
      "- REQ-002.AC-01: Hệ thống phải reject a reset link older than 30 minutes.",
    );
    expect(lines).toContain(
      "- OQ-001 (question, chưa giải quyết): Should a used reset link stay valid until it expires?",
    );
    expect(lines).toEqual(
      expect.arrayContaining([
        "Trường dữ liệu:",
        "Tiêu chí chấp nhận:",
        "## Câu hỏi mở",
        "## Tài liệu bổ trợ",
      ]),
    );
  });

  test("renders an incomplete draft with placeholders and never throws", () => {
    // Act
    const rendered = renderContract(DRAFT, "en");

    // Assert
    expect(rendered).toBe(
      [
        "# Password reset",
        "",
        "## REQ-001 ‹missing: title›",
        "",
        "As a registered user, I want ‹missing: what›, so that ‹missing: why›.",
        "Priority: ‹missing: priority›",
        "Independent test: ‹missing: independentTest›",
        "",
        "Fields:",
        "- REQ-001.FLD-01 Email (type: email; mandatory: ‹missing: mandatory›;" +
          " limits: ‹missing: limits›; format: ‹missing: format›; default: ‹missing: default›)",
        "",
        "Acceptance criteria:",
        "- REQ-001.AC-01: When the user submits a known email address, the system shall" +
          " ‹missing: response›.",
        "",
        "## REQ-002 ‹missing: title›",
        "",
        "Priority: ‹missing: priority›",
        "Independent test: ‹missing: independentTest›",
        "",
        "Acceptance criteria:",
        "- ‹missing: acceptanceCriteria›",
        "",
      ].join("\n"),
    );
  });

  test("renders a story kind without a story as three placeholders", () => {
    // Arrange
    const [first] = DRAFT.requirements;
    if (first === undefined) throw new Error("fixture has no Requirement");
    const contract: Contract = {
      ...DRAFT,
      requirements: [{ ...first, story: undefined }],
    };

    // Act
    const lines = renderContract(contract, "vi").split("\n");

    // Assert
    expect(lines).toContain("Là ‹thiếu: who›, tôi muốn ‹thiếu: what›, để ‹thiếu: why›.");
  });

  test("renders every Field attribute shape", () => {
    // Arrange
    const [first] = MINIMAL.requirements;
    if (first === undefined) throw new Error("fixture has no Requirement");
    const contract: Contract = {
      ...MINIMAL,
      requirements: [
        {
          ...first,
          fields: [
            {
              id: "REQ-001.FLD-01",
              name: "Kind",
              type: "enum",
              mandatory: false,
              limits: { allowed: ["Tất cả", "A / B"], maxItems: 2 },
              format: "free text",
              default: 3,
              provenance: "stated",
            },
            {
              id: "REQ-001.FLD-02",
              name: "Flag",
              type: "boolean",
              limits: {},
              default: false,
              provenance: "stated",
            },
          ],
        },
      ],
    };

    // Act
    const lines = renderContract(contract, "en").split("\n");

    // Assert
    expect(lines).toContain(
      "- REQ-001.FLD-01 Kind (type: enum; mandatory: no; limits: maxItems 2," +
        ' allowed ["Tất cả", "A / B"]; format: free text; default: 3)',
    );
    expect(lines).toContain(
      "- REQ-001.FLD-02 Flag (type: boolean; mandatory: ‹missing: mandatory›;" +
        " limits: ‹missing: limits›; format: ‹missing: format›; default: false)",
    );
  });

  test("shows the resolving Decision of a resolved Open Question", () => {
    // Arrange
    const contract: Contract = {
      ...MINIMAL,
      openQuestions: [
        {
          id: "OQ-001",
          kind: "reviewer-conflict",
          question: "Which wins?",
          resolvedBy: "DEC-20261129-7f3a",
        },
      ],
    };

    // Act
    const rendered = { en: renderContract(contract, "en"), vi: renderContract(contract, "vi") };

    // Assert
    expect(rendered.en).toContain(
      "- OQ-001 (reviewer-conflict, resolved by DEC-20261129-7f3a): Which wins?",
    );
    expect(rendered.vi).toContain(
      "- OQ-001 (reviewer-conflict, đã giải quyết bởi DEC-20261129-7f3a): Which wins?",
    );
  });

  test("is deterministic and NFC-normalised", () => {
    // Arrange
    const decomposed: Contract = {
      ...MINIMAL,
      feature: { ...MINIMAL.feature, title: "Đặt lại mật khẩu".normalize("NFD") },
    };

    // Act
    const first = renderContract(decomposed, "vi");
    const second = renderContract(decomposed, "vi");

    // Assert
    expect(first).toBe(second);
    expect(first.startsWith("# Đặt lại mật khẩu\n")).toBe(true);
  });

  test("renders the resolved directory-search Contract without any placeholder", () => {
    // Act
    const rendered = renderContract(RESOLVED, "vi");

    // Assert
    expect(rendered).not.toContain("‹");
    expect(rendered.startsWith(`# ${RESOLVED.feature.title}\n`)).toBe(true);
    const acIds = RESOLVED.requirements.flatMap((r) => r.acceptanceCriteria.map((a) => a.id));
    const missingAcs = acIds.filter((id) => !rendered.includes(`- ${id}: `));
    expect(missingAcs).toEqual([]);
    expect(rendered).not.toMatch(/hệ thống phải hệ thống phải/iu);
  });
});
