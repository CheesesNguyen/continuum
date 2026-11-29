import { describe, expect, test } from "vitest";
import { MESSAGE_KINDS, Message, MessageKind } from "../../src/schemas/message.ts";

describe("MessageKind", () => {
  test.each([...MESSAGE_KINDS])("accepts %s", (kind) => {
    expect(MessageKind.safeParse(kind).success).toBe(true);
  });

  test.each(["toast", "Error", ""])("rejects %j", (kind) => {
    expect(MessageKind.safeParse(kind).success).toBe(false);
  });
});

describe("Message", () => {
  test("accepts a ui-text Message with a {name} parameter kept verbatim", () => {
    // Arrange
    const message = {
      id: "MSG-004",
      kind: "ui-text",
      text: "Không tìm thấy kết quả cho {keyword}",
      provenance: "stated",
    };

    // Act
    const result = Message.safeParse(message);

    // Assert
    expect(result.data).toEqual(message);
  });

  test("accepts an error Message with text", () => {
    // Arrange
    const message = {
      id: "MSG-001",
      kind: "error",
      text: "Không tìm thấy kết quả phù hợp.",
      provenance: "stated",
    };

    // Act
    const result = Message.safeParse(message);

    // Assert
    expect(result.data).toEqual(message);
  });

  test("accepts an email Message with recipients, subject and Markdown body", () => {
    // Arrange
    const message = {
      id: "MSG-012",
      kind: "email",
      to: "the person who made the booking",
      cc: "the office group mailbox",
      subject: "[Confirmed] Your booking",
      body: "| Room | Time |\n|---|---|\n| A1 | 09:00 |\n",
      provenance: "confirmed",
    };

    // Act
    const result = Message.safeParse(message);

    // Assert
    expect(result.data).toEqual(message);
  });

  test("accepts a draft Message without text", () => {
    expect(
      Message.safeParse({ id: "MSG-003", kind: "notice", provenance: "ai-inferred" }).success,
    ).toBe(true);
  });

  test.each([
    ["id", "MSG-1"],
    ["id", "MSG-000"],
    ["kind", "toast"],
    ["text", ""],
    ["subject", " "],
    ["provenance", "inferred"],
  ])("rejects %s = %j", (key, value) => {
    // Arrange
    const message = {
      id: "MSG-001",
      kind: "error",
      text: "Oops",
      provenance: "stated",
      [key]: value,
    };

    // Act
    const result = Message.safeParse(message);

    // Assert
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([key]);
  });

  test("rejects an unknown key such as bcc", () => {
    // Act
    const result = Message.safeParse({
      id: "MSG-001",
      kind: "email",
      bcc: "audit",
      provenance: "stated",
    });

    // Assert
    expect(result.error?.issues[0]).toMatchObject({ code: "unrecognized_keys", keys: ["bcc"] });
  });
});
