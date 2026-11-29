import { describe, expect, test } from "vitest";
import { renderAcceptanceCriterion } from "../../src/render/ears.ts";
import type { Language } from "../../src/schemas/common.ts";
import type { AcceptanceCriterion, EarsPattern } from "../../src/schemas/ears.ts";
import type { Message } from "../../src/schemas/message.ts";

type Parts = Omit<AcceptanceCriterion, "id" | "pattern" | "provenance">;

function ac(pattern: EarsPattern, parts: Parts = {}): AcceptanceCriterion {
  return { id: "REQ-001.AC-01", pattern, provenance: "stated", ...parts };
}

function lookup(...messages: Message[]): ReadonlyMap<string, Message> {
  return new Map(messages.map((message) => [message.id, message]));
}

describe("renderAcceptanceCriterion: one template per pattern and language", () => {
  test.each<[EarsPattern, Parts, Language, string]>([
    ["ubiquitous", { response: "log every login" }, "en", "The system shall log every login."],
    ["ubiquitous", { response: "ghi nhật ký" }, "vi", "Hệ thống phải ghi nhật ký."],
    [
      "event",
      { trigger: "the user clicks Save", response: "store the form" },
      "en",
      "When the user clicks Save, the system shall store the form.",
    ],
    [
      "event",
      { trigger: "người dùng nhấn Lưu", response: "lưu biểu mẫu" },
      "vi",
      "Khi người dùng nhấn Lưu, hệ thống phải lưu biểu mẫu.",
    ],
    [
      "state",
      { state: "the user is offline", response: "queue edits" },
      "en",
      "While the user is offline, the system shall queue edits.",
    ],
    [
      "state",
      { state: "người dùng ngoại tuyến", response: "xếp hàng thay đổi" },
      "vi",
      "Trong khi người dùng ngoại tuyến, hệ thống phải xếp hàng thay đổi.",
    ],
    [
      "unwanted",
      { condition: "the email is unknown", response: "show MSG-001" },
      "en",
      "If the email is unknown, then the system shall show MSG-001.",
    ],
    [
      "unwanted",
      { condition: "email không tồn tại", response: "hiển thị MSG-001" },
      "vi",
      "Nếu email không tồn tại thì hệ thống phải hiển thị MSG-001.",
    ],
    [
      "optional",
      { feature: "SSO is enabled", response: "hide the password box" },
      "en",
      "Where SSO is enabled, the system shall hide the password box.",
    ],
    [
      "optional",
      { feature: "SSO", response: "ẩn ô mật khẩu" },
      "vi",
      "Đối với trường hợp có SSO, hệ thống phải ẩn ô mật khẩu.",
    ],
  ])("%s in %s", (pattern, parts, language, expected) => {
    // Act
    const rendered = renderAcceptanceCriterion(ac(pattern, parts), language);

    // Assert
    expect(rendered).toBe(expected);
  });
});

describe("renderAcceptanceCriterion: parts the pattern does not use stay visible", () => {
  test.each<[EarsPattern, Parts, Language, string]>([
    [
      "ubiquitous",
      { condition: "the network is down", response: "retry" },
      "en",
      'The system shall retry. ‹unused condition: "the network is down"›',
    ],
    [
      "ubiquitous",
      { condition: "mạng bị ngắt", response: "thử lại" },
      "vi",
      'Hệ thống phải thử lại. ‹không dùng condition: "mạng bị ngắt"›',
    ],
    [
      "event",
      { trigger: "T", state: "the form is locked", response: "R" },
      "en",
      'When T, the system shall R. ‹unused state: "the form is locked"›',
    ],
    [
      "unwanted",
      { condition: "C", feature: "F", response: "R" },
      "vi",
      'Nếu C thì hệ thống phải R. ‹không dùng feature: "F"›',
    ],
  ])("%s with an extra part in %s shows a marker", (pattern, parts, language, expected) => {
    // Act
    const rendered = renderAcceptanceCriterion(ac(pattern, parts), language);

    // Assert
    expect(rendered).toBe(expected);
  });

  test("lists unused parts in the fixed order trigger, state, condition, feature", () => {
    // Arrange
    const criterion = ac("ubiquitous", {
      feature: "F",
      condition: "C",
      state: "S",
      trigger: "T",
      response: "R",
    });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en");

    // Assert
    expect(rendered).toBe(
      'The system shall R. ‹unused trigger: "T"› ‹unused state: "S"›' +
        ' ‹unused condition: "C"› ‹unused feature: "F"›',
    );
  });

  test("shows the marker after the sentence and before referenced Messages", () => {
    // Arrange
    const criterion = ac("optional", {
      feature: "SSO",
      trigger: "the user logs in.",
      response: "skip the password",
      messages: ["MSG-001"],
    });
    const notice: Message = { id: "MSG-001", kind: "notice", text: "Hi", provenance: "stated" };

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en", lookup(notice));

    // Assert
    expect(rendered).toBe(
      'Where SSO, the system shall skip the password. ‹unused trigger: "the user logs in"›' +
        ' — MSG-001: "Hi"',
    );
  });

  test("collapses whitespace inside an unused part so the AC stays on one line", () => {
    // Act
    const rendered = renderAcceptanceCriterion(
      ac("ubiquitous", { state: "the form\n  is locked\n", response: "R" }),
      "en",
    );

    // Assert
    expect(rendered).toBe('The system shall R. ‹unused state: "the form is locked"›');
  });

  test("a blank unused part shows no marker", () => {
    // Act
    const rendered = renderAcceptanceCriterion(
      ac("ubiquitous", { state: " ", response: "R" }),
      "en",
    );

    // Assert
    expect(rendered).toBe("The system shall R.");
  });

  test("a complex AC uses every part, so it never shows a marker", () => {
    // Arrange
    const criterion = ac("complex", {
      feature: "F",
      state: "S",
      trigger: "T",
      condition: "C",
      response: "R",
    });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "vi");

    // Assert
    expect(rendered).not.toContain("‹");
  });
});

describe("renderAcceptanceCriterion: complex in EARS order", () => {
  const F = { feature: "F" };
  const S = { state: "S" };
  const T = { trigger: "T" };
  const C = { condition: "C" };

  test.each<[Parts, string, string]>([
    [{}, "The system shall R.", "Hệ thống phải R."],
    [F, "Where F, the system shall R.", "Đối với trường hợp có F, hệ thống phải R."],
    [S, "While S, the system shall R.", "Trong khi S, hệ thống phải R."],
    [T, "When T, the system shall R.", "Khi T, hệ thống phải R."],
    [C, "If C, then the system shall R.", "Nếu C thì hệ thống phải R."],
    [
      { ...F, ...S },
      "Where F, while S, the system shall R.",
      "Đối với trường hợp có F, trong khi S, hệ thống phải R.",
    ],
    [
      { ...F, ...T },
      "Where F, when T, the system shall R.",
      "Đối với trường hợp có F, khi T, hệ thống phải R.",
    ],
    [
      { ...F, ...C },
      "Where F, if C, then the system shall R.",
      "Đối với trường hợp có F, nếu C thì hệ thống phải R.",
    ],
    [
      { ...S, ...T },
      "While S, when T, the system shall R.",
      "Trong khi S, khi T, hệ thống phải R.",
    ],
    [
      { ...S, ...C },
      "While S, if C, then the system shall R.",
      "Trong khi S, nếu C thì hệ thống phải R.",
    ],
    [{ ...T, ...C }, "When T, if C, then the system shall R.", "Khi T, nếu C thì hệ thống phải R."],
    [
      { ...F, ...S, ...T },
      "Where F, while S, when T, the system shall R.",
      "Đối với trường hợp có F, trong khi S, khi T, hệ thống phải R.",
    ],
    [
      { ...F, ...S, ...C },
      "Where F, while S, if C, then the system shall R.",
      "Đối với trường hợp có F, trong khi S, nếu C thì hệ thống phải R.",
    ],
    [
      { ...F, ...T, ...C },
      "Where F, when T, if C, then the system shall R.",
      "Đối với trường hợp có F, khi T, nếu C thì hệ thống phải R.",
    ],
    [
      { ...S, ...T, ...C },
      "While S, when T, if C, then the system shall R.",
      "Trong khi S, khi T, nếu C thì hệ thống phải R.",
    ],
    [
      { ...F, ...S, ...T, ...C },
      "Where F, while S, when T, if C, then the system shall R.",
      "Đối với trường hợp có F, trong khi S, khi T, nếu C thì hệ thống phải R.",
    ],
  ])("parts %o", (parts, english, vietnamese) => {
    // Arrange
    const criterion = ac("complex", { ...parts, response: "R" });

    // Act
    const rendered = {
      en: renderAcceptanceCriterion(criterion, "en"),
      vi: renderAcceptanceCriterion(criterion, "vi"),
    };

    // Assert
    expect(rendered).toEqual({ en: english, vi: vietnamese });
  });

  test("ignores key order in the stored AC", () => {
    // Arrange
    const criterion = ac("complex", { condition: "C", trigger: "T", response: "R", state: "S" });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en");

    // Assert
    expect(rendered).toBe("While S, when T, if C, then the system shall R.");
  });
});

describe("renderAcceptanceCriterion: missing parts", () => {
  test.each<[EarsPattern, Language, string]>([
    ["ubiquitous", "en", "The system shall ‹missing: response›."],
    ["ubiquitous", "vi", "Hệ thống phải ‹thiếu: response›."],
    ["event", "en", "When ‹missing: trigger›, the system shall ‹missing: response›."],
    ["event", "vi", "Khi ‹thiếu: trigger›, hệ thống phải ‹thiếu: response›."],
    ["state", "en", "While ‹missing: state›, the system shall ‹missing: response›."],
    ["state", "vi", "Trong khi ‹thiếu: state›, hệ thống phải ‹thiếu: response›."],
    ["unwanted", "en", "If ‹missing: condition›, then the system shall ‹missing: response›."],
    ["unwanted", "vi", "Nếu ‹thiếu: condition› thì hệ thống phải ‹thiếu: response›."],
    ["optional", "en", "Where ‹missing: feature›, the system shall ‹missing: response›."],
    ["optional", "vi", "Đối với trường hợp có ‹thiếu: feature›, hệ thống phải ‹thiếu: response›."],
    ["complex", "en", "The system shall ‹missing: response›."],
    ["complex", "vi", "Hệ thống phải ‹thiếu: response›."],
  ])("%s in %s with no parts renders placeholders", (pattern, language, expected) => {
    // Act
    const rendered = renderAcceptanceCriterion(ac(pattern), language);

    // Assert
    expect(rendered).toBe(expected);
  });

  test("a present precondition with a missing response keeps the precondition", () => {
    // Act
    const rendered = renderAcceptanceCriterion(ac("event", { trigger: "T" }), "en");

    // Assert
    expect(rendered).toBe("When T, the system shall ‹missing: response›.");
  });

  test("a blank part (possible only without the schema) renders the placeholder", () => {
    // Act
    const rendered = renderAcceptanceCriterion(ac("event", { trigger: " ", response: "R" }), "en");

    // Assert
    expect(rendered).toBe("When ‹missing: trigger›, the system shall R.");
  });
});

describe("renderAcceptanceCriterion: punctuation and wording", () => {
  test.each<[string, string]>([
    ["store the form.", "The system shall store the form."],
    ["lưu biểu mẫu。", "The system shall lưu biểu mẫu."],
    ["wait...", "The system shall wait..."],
    ["  store the form. \n", "The system shall store the form."],
    ["store v1.2 of the form", "The system shall store v1.2 of the form."],
  ])("response %j renders without a doubled full stop", (response, expected) => {
    // Act
    const rendered = renderAcceptanceCriterion(ac("ubiquitous", { response }), "en");

    // Assert
    expect(rendered).toBe(expected);
  });

  test("strips one trailing full stop from every precondition part", () => {
    // Arrange
    const criterion = ac("complex", {
      feature: "F.",
      state: "S。",
      trigger: "T.",
      condition: "C.",
      response: "R.",
    });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en");

    // Assert
    expect(rendered).toBe("Where F, while S, when T, if C, then the system shall R.");
  });

  test("keeps the case of every part", () => {
    // Arrange
    const criterion = ac("event", { trigger: "The User clicks SAVE", response: "Store it" });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en");

    // Assert
    expect(rendered).toBe("When The User clicks SAVE, the system shall Store it.");
  });

  test.each<[string, Language, string]>([
    ["the system shall store the form", "en", "The system shall store the form."],
    ["The System SHALL store the form", "en", "The system shall store the form."],
    ["hệ thống phải lưu biểu mẫu", "vi", "Hệ thống phải lưu biểu mẫu."],
    ["Hệ thống phải lưu biểu mẫu", "vi", "Hệ thống phải lưu biểu mẫu."],
    ["HỆ THỐNG PHẢI lưu biểu mẫu", "vi", "Hệ thống phải lưu biểu mẫu."],
    ["the system shall store the form", "vi", "Hệ thống phải the system shall store the form."],
  ])("response %j in %s does not repeat the shall phrase", (response, language, expected) => {
    // Act
    const rendered = renderAcceptanceCriterion(ac("ubiquitous", { response }), language);

    // Assert
    expect(rendered).toBe(expected);
  });

  test("keeps a response that only mentions the system", () => {
    // Act
    const rendered = renderAcceptanceCriterion(
      ac("event", { trigger: "T", response: "the system shows a list" }),
      "en",
    );

    // Assert
    expect(rendered).toBe("When T, the system shall the system shows a list.");
  });
});

describe("renderAcceptanceCriterion: referenced Messages", () => {
  const ERROR: Message = {
    id: "MSG-001",
    kind: "error",
    text: "Unknown email.",
    provenance: "stated",
  };
  const EMAIL: Message = {
    id: "MSG-002",
    kind: "email",
    to: "the user",
    subject: "Reset your password",
    body: "Use the link.",
    provenance: "stated",
  };
  const UI_TEXT: Message = { id: "MSG-003", kind: "ui-text", text: "Search", provenance: "stated" };
  const NOTICE: Message = { id: "MSG-004", kind: "notice", text: "Saved", provenance: "stated" };

  test("appends each Message's text in the listed order, using an email's subject", () => {
    // Arrange
    const criterion = ac("ubiquitous", {
      response: "show them",
      messages: ["MSG-004", "MSG-002", "MSG-001", "MSG-003"],
    });

    // Act
    const rendered = renderAcceptanceCriterion(
      criterion,
      "en",
      lookup(ERROR, EMAIL, UI_TEXT, NOTICE),
    );

    // Assert
    expect(rendered).toBe(
      'The system shall show them. — MSG-004: "Saved" — MSG-002: "Reset your password"' +
        ' — MSG-001: "Unknown email." — MSG-003: "Search"',
    );
  });

  test.each<[Language, string]>([
    ["en", 'The system shall R. — MSG-001: "Unknown email." — MSG-099: ‹unknown: MSG-099›'],
    ["vi", 'Hệ thống phải R. — MSG-001: "Unknown email." — MSG-099: ‹không tồn tại: MSG-099›'],
  ])("marks an unknown Message ID in %s", (language, expected) => {
    // Arrange
    const criterion = ac("ubiquitous", { response: "R", messages: ["MSG-001", "MSG-099"] });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, language, lookup(ERROR));

    // Assert
    expect(rendered).toBe(expected);
  });

  test("marks a draft Message that has no text or subject yet", () => {
    // Arrange
    const draftError: Message = { id: "MSG-005", kind: "error", provenance: "ai-inferred" };
    const draftEmail: Message = { id: "MSG-006", kind: "email", provenance: "ai-inferred" };
    const criterion = ac("ubiquitous", { response: "R", messages: ["MSG-005", "MSG-006"] });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "vi", lookup(draftError, draftEmail));

    // Assert
    expect(rendered).toBe("Hệ thống phải R. — MSG-005: ‹thiếu: text› — MSG-006: ‹thiếu: subject›");
  });

  test("collapses every whitespace run in Message text so the AC stays on one line", () => {
    // Arrange
    const multiline: Message = {
      id: "MSG-007",
      kind: "notice",
      text: "Line one.\n\n  Line\ttwo\r\n",
      provenance: "stated",
    };
    const email: Message = {
      id: "MSG-008",
      kind: "email",
      subject: " Reset\n your password ",
      provenance: "stated",
    };
    const criterion = ac("ubiquitous", { response: "R", messages: ["MSG-007", "MSG-008"] });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en", lookup(multiline, email));

    // Assert
    expect(rendered).toBe(
      'The system shall R. — MSG-007: "Line one. Line two" — MSG-008: "Reset your password"',
    );
    expect(rendered).not.toMatch(/[\n\r\t]/u);
  });

  test("appends nothing when no Message lookup is given", () => {
    // Arrange
    const criterion = ac("ubiquitous", { response: "R", messages: ["MSG-001"] });

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "en");

    // Assert
    expect(rendered).toBe("The system shall R.");
  });

  test("appends nothing when the AC lists no Messages", () => {
    // Act
    const rendered = renderAcceptanceCriterion(
      ac("ubiquitous", { response: "R", messages: [] }),
      "en",
      lookup(ERROR),
    );

    // Assert
    expect(rendered).toBe("The system shall R.");
  });
});

describe("renderAcceptanceCriterion: Unicode normalisation", () => {
  test("renders decomposed (NFD) Vietnamese input as composed (NFC) text", () => {
    // Arrange
    const nfd = (text: string): string => text.normalize("NFD");
    const criterion = ac("event", {
      trigger: nfd("người dùng nhấn Lưu"),
      response: nfd("hệ thống phải lưu biểu mẫu"),
      messages: ["MSG-001"],
    });
    const message: Message = {
      id: "MSG-001",
      kind: "notice",
      text: nfd("Đã lưu"),
      provenance: "stated",
    };

    // Act
    const rendered = renderAcceptanceCriterion(criterion, "vi", lookup(message));

    // Assert
    const expected = 'Khi người dùng nhấn Lưu, hệ thống phải lưu biểu mẫu. — MSG-001: "Đã lưu"';
    expect(rendered).toBe(expected.normalize("NFC"));
    expect(rendered).not.toBe(nfd(expected));
  });
});
