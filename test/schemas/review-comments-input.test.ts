import { describe, expect, test } from "vitest";
import { z } from "zod";
import { ReviewCommentsInput } from "../../src/schemas/review-comments-input.ts";

// What the BA's agent records after `comments.fetch` (P4-08). Shaped so mcp-atlassian v0.24.8
// output fits it as is (SPIKES answer 2, F5): no username, no comment version, no UTC time.

const FOOTER = { id: "800001", location: "footer", author: "Reviewer One", text: "Looks fine." };

const MCP_SHAPED = {
  pageId: "700100",
  comments: [
    FOOTER,
    {
      id: "800002",
      location: "inline",
      author: "Reviewer Two",
      text: "Which field?",
      selection: "send no email",
      resolved: true,
      createdAt: "2026-03-11 10:00:00 ICT",
    },
    {
      id: "800003",
      location: "footer",
      author: "Reviewer One",
      text: "Agreed.",
      parentId: "800001",
    },
  ],
};

describe("ReviewCommentsInput", () => {
  test("accepts MCP-shaped comments with no username, version or UTC time", () => {
    // Act
    const result = ReviewCommentsInput.safeParse(MCP_SHAPED);

    // Assert
    expect(result.success).toBe(true);
  });

  test("accepts an optional username and a truncated flag", () => {
    // Arrange
    const input = {
      pageId: "700100",
      truncated: true,
      comments: [{ ...FOOTER, username: "reviewer.one" }],
    };

    // Act
    const result = ReviewCommentsInput.safeParse(input);

    // Assert
    expect(result.success).toBe(true);
  });

  test("accepts an empty comment list", () => {
    expect(ReviewCommentsInput.safeParse({ pageId: "700100", comments: [] }).success).toBe(true);
  });

  test.each([
    ["an unknown key", { ...MCP_SHAPED, extra: 1 }],
    ["a non-numeric page ID", { ...MCP_SHAPED, pageId: "abc" }],
    ["an unknown location", { pageId: "700100", comments: [{ ...FOOTER, location: "page" }] }],
    ["a blank author", { pageId: "700100", comments: [{ ...FOOTER, author: "  " }] }],
    ["a blank text", { pageId: "700100", comments: [{ ...FOOTER, text: "" }] }],
    ["an unknown comment key", { pageId: "700100", comments: [{ ...FOOTER, version: 2 }] }],
    ["a non-numeric parent ID", { pageId: "700100", comments: [{ ...FOOTER, parentId: "x" }] }],
  ])("refuses %s", (_name, input) => {
    expect(ReviewCommentsInput.safeParse(input).success).toBe(false);
  });

  test("exports to a closed JSON Schema", () => {
    // Act
    const schema = z.toJSONSchema(ReviewCommentsInput, { target: "draft-2020-12" });

    // Assert
    expect(schema.additionalProperties).toBe(false);
  });
});
