import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { loadYaml } from "../../src/io/yaml.ts";
import {
  escapeXhtml,
  renderPage,
  type CarriedComment,
  type PageInput,
} from "../../src/review/render-page.ts";
import { parseSignoffLine, signoffLine } from "../../src/review/signoff-line.ts";
import { Contract } from "../../src/schemas/contract.ts";

const HASH = `sha256:${"0123456789abcdef".repeat(4)}`;

function loadContract(relativePath: string): Contract {
  const text = readFileSync(new URL(`../fixtures/${relativePath}`, import.meta.url), "utf8");
  const result = loadYaml(text, Contract, relativePath);
  if (!result.ok) throw new Error(`fixture ${relativePath} does not load`);
  return result.value;
}

function golden(name: string): string {
  return readFileSync(new URL(`../fixtures/review/${name}`, import.meta.url), "utf8");
}

const MINIMAL = loadContract("synthetic/minimal-valid.yaml");

const CARRIED: readonly CarriedComment[] = [
  {
    ref: "C1",
    onVersion: "v1",
    anchor: "REQ-001.AC-02",
    author: "Reviewer One",
    text: "Should the message say <which> field?",
  },
  { ref: "C2", onVersion: "v1", anchor: null, author: "Reviewer Two", text: "Out of scope?" },
];

function input(overrides: Partial<PageInput> = {}): PageInput {
  return {
    contract: MINIMAL,
    language: "en",
    contractVersion: "v2",
    contentHash: HASH,
    carriedComments: [],
    ...overrides,
  };
}

describe("signoffLine", () => {
  test("renders the grammar with the first 16 hex digits of the hash", () => {
    // Act
    const line = signoffLine("password-reset", "v2", HASH);

    // Assert
    expect(line).toBe("continuum sign-off password-reset v2 sha256:0123456789abcdef");
  });

  test("parses what it renders", () => {
    // Act
    const parsed = parseSignoffLine(signoffLine("password-reset", "v2", HASH));

    // Assert
    expect(parsed).toEqual({
      feature: "password-reset",
      contractVersion: "v2",
      hashPrefix: "sha256:0123456789abcdef",
    });
  });

  test("tolerates surrounding and repeated whitespace", () => {
    // Act
    const parsed = parseSignoffLine(
      "  continuum   sign-off password-reset\n v2  sha256:0123456789abcdef \n",
    );

    // Assert
    expect(parsed?.contractVersion).toBe("v2");
  });

  test.each([
    "continuum sign-off password-reset v2 sha256:0123456789abcde",
    "continuum sign-off password-reset v2 sha256:0123456789abcdeg",
    "continuum sign-off password-reset v0 sha256:0123456789abcdef",
    "continuum sign-off Password_Reset v2 sha256:0123456789abcdef",
    "continuum sign-off password-reset v2 sha256:0123456789abcdef extra",
    "I approve",
  ])("returns undefined for %s", (text) => {
    // Act / Assert
    expect(parseSignoffLine(text)).toBeUndefined();
  });
});

describe("escapeXhtml", () => {
  test("removes XML 1.0 control characters and keeps tab, newline and escapes", () => {
    // Act
    const text = escapeXhtml("a\u0000b\u0008c\u000Bd\u000Ce\u001Ff\tg\nh<&>");

    // Assert
    expect(text).toBe("abcdef\tg\nh&lt;&amp;&gt;");
  });
});

describe("renderPage", () => {
  test("matches the English golden", () => {
    // Act
    const page = renderPage(input({ carriedComments: CARRIED }));

    // Assert
    expect(page).toBe(golden("page-minimal-en.xhtml.txt"));
  });

  test("matches the Vietnamese golden", () => {
    // Act
    const page = renderPage(input({ language: "vi", carriedComments: CARRIED }));

    // Assert
    expect(page).toBe(golden("page-minimal-vi.xhtml.txt"));
  });

  test("is byte-identical across runs", () => {
    // Act / Assert
    expect(renderPage(input({ carriedComments: CARRIED }))).toBe(
      renderPage(input({ carriedComments: CARRIED })),
    );
  });

  test("renders every item ID as a heading with an anchor", () => {
    // Arrange
    const ids = [
      "REQ-001",
      "REQ-001.FLD-01",
      "REQ-001.AC-01",
      "REQ-001.AC-02",
      "REQ-002",
      "REQ-002.AC-01",
      "MSG-001",
      "MSG-002",
      "OQ-001",
      "SUP-001",
    ];

    // Act
    const page = renderPage(input());

    // Assert
    for (const id of ids) {
      expect(page).toMatch(
        new RegExp(
          `<h[2-4]><ac:structured-macro ac:name="anchor"[^>]*><ac:parameter ac:name="">${id.replace(".", "\\.")}</ac:parameter></ac:structured-macro>${id.replace(".", "\\.")}[ <]`,
        ),
      );
    }
  });

  test("marks AI-inferred items visibly and nothing else", () => {
    // Act
    const page = renderPage(input());
    const marked = page.split("\n").filter((line) => line.includes("AI-inferred"));

    // Assert
    expect(marked).toHaveLength(2);
    expect(marked[0]).toContain("REQ-002");
    expect(marked[1]).toContain("REQ-002.AC-01");
  });

  test("marks AI-inferred items in Vietnamese", () => {
    // Act
    const page = renderPage(input({ language: "vi" }));

    // Assert
    expect(page).toContain("AI suy luận");
    expect(page).not.toContain("AI-inferred");
  });

  test("shows the Sign-off line exactly once, equal to the grammar", () => {
    // Arrange
    const line = signoffLine("password-reset", "v2", HASH);

    // Act
    const page = renderPage(input());

    // Assert
    expect(page.split(line)).toHaveLength(2);
    expect(page).toContain(`<code>${line}</code>`);
  });

  test("puts carried-forward comments in their own section with origin version", () => {
    // Act
    const page = renderPage(input({ carriedComments: CARRIED }));

    // Assert
    expect(page).toContain("Carried-forward comments");
    expect(page).toContain("C1");
    expect(page).toContain("v1");
    expect(page).toContain("Should the message say &lt;which&gt; field?");
  });

  test("omits the carried-forward section when there are no comments", () => {
    // Act / Assert
    expect(renderPage(input())).not.toContain("Carried-forward");
  });

  test("escapes <, & and ]]> in Contract text, including Vietnamese and {name} parameters", () => {
    // Arrange
    const hostile = {
      ...MINIMAL,
      feature: { ...MINIMAL.feature, title: "Đặt lại <mật khẩu> & ]]> thử" },
      messages: MINIMAL.messages.map((m) =>
        m.id === "MSG-001" ? { ...m, text: "Chào {name}: a < b && c ]]> d" } : m,
      ),
    } satisfies Contract;

    // Act
    const page = renderPage(input({ contract: hostile, language: "vi" }));

    // Assert
    expect(page).toContain("Đặt lại &lt;mật khẩu&gt; &amp; ]]&gt; thử");
    expect(page).toContain("Chào {name}: a &lt; b &amp;&amp; c ]]&gt; d");
    expect(page).not.toContain("]]>");
    expect(page).not.toMatch(/<mật|& |&&/u);
  });

  test("escapes comment author and text", () => {
    // Arrange
    const comment: CarriedComment = {
      ref: "C9",
      onVersion: "v1",
      anchor: null,
      author: "A & <B>",
      text: "x ]]> y",
    };

    // Act
    const page = renderPage(input({ carriedComments: [comment] }));

    // Assert
    expect(page).toContain("A &amp; &lt;B&gt;");
    expect(page).toContain("x ]]&gt; y");
  });

  test("renders a draft with placeholders without throwing", () => {
    // Act
    const page = renderPage(input({ contract: loadContract("synthetic/incomplete-draft.yaml") }));

    // Assert
    expect(page).toContain("‹missing");
  });
});
