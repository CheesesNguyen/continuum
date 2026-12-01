import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint, type Linter } from "eslint";
import tseslint from "typescript-eslint";
import { describe, expect, test } from "vitest";
import { renderKiroRequirements } from "../../src/adapters/kiro/spec-render.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import type { Language } from "../../src/schemas/common.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import { Decision } from "../../src/schemas/decision.ts";
import { buildVersion } from "../../src/version/publish.ts";

// P3-03: the Kiro `requirements.md` is one-way derived output of a published Contract Version
// (D2, D3, D6). These tests pin the mapping in the Phase 3 plan; the goldens are the review copy.

const FIXTURES = new URL("../fixtures/", import.meta.url);
const GOLDEN = new URL("./golden/kiro/", import.meta.url);
const REPO_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const PUBLISHED_AT = new Date("2026-12-01T00:00:00Z");
const READINESS = { passed: true, findings: 0 } as const;
const LINT_TIMEOUT_MS = 30_000;

function loadContract(relativePath: string): Contract {
  const text = readFileSync(new URL(relativePath, FIXTURES), "utf8");
  const result = loadYaml(text, Contract, relativePath);
  if (!result.ok) throw new Error(`fixture ${relativePath} does not load`);
  return result.value;
}

function loadDecisions(relativeDir: string): Decision[] {
  const dir = new URL(relativeDir, FIXTURES);
  return readdirSync(dir).map((file) => {
    const result = loadYaml(readFileSync(new URL(file, dir), "utf8"), Decision, file);
    if (!result.ok) throw new Error(`decision ${file} does not load`);
    return result.value;
  });
}

interface PublishStep {
  readonly contract: Contract;
  readonly decisions: readonly Decision[];
}

/** Publishes each step in turn, as `continuum publish` would, and returns the last version. */
function publishAll(steps: readonly PublishStep[]): ContractVersion {
  const history = steps.reduce<readonly ContractVersion[]>((published, step) => {
    const built = buildVersion({
      ...step,
      history: published,
      readiness: READINESS,
      now: PUBLISHED_AT,
    });
    if ("refused" in built) throw new Error("a fixture step publishes nothing");
    return [...published, built];
  }, []);
  const latest = history.at(-1);
  if (latest === undefined) throw new Error("no steps");
  return latest;
}

const DIRECTORY_DECISIONS = loadDecisions("features/directory-search/resolved/decisions/");
const DIRECTORY_SEARCH = publishAll([
  { contract: loadContract("features/directory-search/as-found/contract.yaml"), decisions: [] },
  {
    contract: loadContract("features/directory-search/resolved/contract.yaml"),
    decisions: DIRECTORY_DECISIONS,
  },
]);
const ROOM_BOOKING = publishAll([
  { contract: loadContract("features/room-booking-series/v1.contract.yaml"), decisions: [] },
  { contract: loadContract("features/room-booking-series/v2.contract.yaml"), decisions: [] },
]);
const MINIMAL = publishAll([
  { contract: loadContract("synthetic/minimal-valid.yaml"), decisions: [] },
]);

const PUBLIC_FIXTURES: readonly (readonly [string, ContractVersion, Language])[] = [
  ["directory-search", DIRECTORY_SEARCH, "vi"],
  ["room-booking-series", ROOM_BOOKING, "vi"],
];

function golden(name: string): string {
  return readFileSync(new URL(`${name}.requirements.md`, GOLDEN), "utf8");
}

/** The Markdown section that starts with `## <headingStart>`, up to the next `## ` heading. */
function section(rendered: string, headingStart: string): string {
  const found = rendered
    .split(/^(?=## )/mu)
    .filter((part) => part.startsWith(`## ${headingStart}`));
  expect(found).toHaveLength(1);
  return found[0] ?? "";
}

function occurrences(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** The version with a new feature title, first Requirement title and first Requirement's Field names. */
function withTitles(version: ContractVersion, title: string, fieldName: string): ContractVersion {
  const [first, ...rest] = version.contract.requirements;
  if (first === undefined) throw new Error("fixture has no Requirement");
  const fields = (first.fields ?? []).map((field) => ({ ...field, name: fieldName }));
  return {
    ...version,
    contract: {
      ...version.contract,
      feature: { ...version.contract.feature, title },
      requirements: [{ ...first, title, fields }, ...rest],
    },
  };
}

describe("renderKiroRequirements", () => {
  test.each(PUBLIC_FIXTURES)("matches the golden for %s", (name, version, language) => {
    // Act
    const rendered = renderKiroRequirements(version, language);

    // Assert
    expect(rendered).toBe(golden(name));
  });

  test.each(PUBLIC_FIXTURES)("is NFC, ends with one newline and is stable (%s)", (_, v, lang) => {
    // Act
    const first = renderKiroRequirements(v, lang);
    const second = renderKiroRequirements(structuredClone(v), lang);

    // Assert
    expect(first).toBe(second);
    expect(first.normalize("NFC")).toBe(first);
    expect(first.endsWith("\n")).toBe(true);
    expect(first.endsWith("\n\n")).toBe(false);
  });

  test.each(PUBLIC_FIXTURES)("starts with the generated header (%s)", (_, version, language) => {
    // Arrange
    const sentence =
      `continuum: generated from ${version.contract.feature.id} ${version.version} ` +
      `${version.contentHash}; edits are overwritten; change the Contract with the ` +
      `continuum-ba skill`;

    // Act
    const lines = renderKiroRequirements(version, language).split("\n");

    // Assert
    expect(lines[0]).toBe(`<!-- ${sentence} -->`);
    expect(lines.slice(1, 4)).toEqual(["", sentence, ""]);
    expect(lines[4]).toBe(`# ${version.contract.feature.title}`);
  });

  test.each(PUBLIC_FIXTURES)("puts every Contract ID where the mapping says (%s)", (_, v, lang) => {
    // Act
    const rendered = renderKiroRequirements(v, lang);

    // Assert
    for (const requirement of v.contract.requirements) {
      const body = section(rendered, `${requirement.id} `);
      requirement.acceptanceCriteria.forEach((ac, index) => {
        expect(body).toContain(`\n${String(index + 1)}. ${ac.id}: `);
        expect(occurrences(rendered, `. ${ac.id}: `)).toBe(1);
      });
      for (const field of requirement.fields ?? []) {
        expect(body).toContain(`\n| ${field.id} | `);
        expect(occurrences(rendered, `| ${field.id} |`)).toBe(1);
      }
    }
    for (const message of v.contract.messages) {
      expect(occurrences(rendered, `\n- ${message.id} (${message.kind}): `)).toBe(1);
    }
    for (const material of v.contract.supportingMaterial) {
      expect(occurrences(rendered, `\n- ${material.id} `)).toBe(1);
    }
  });

  test("renders a story Requirement and a constraint in English", () => {
    // Act
    const rendered = renderKiroRequirements(MINIMAL, "en");

    // Assert
    expect(section(rendered, "REQ-001 ")).toBe(
      [
        "## REQ-001 Request a reset link",
        "",
        "As a registered user, I want reset my password by email, so that regain access to my" +
          " account.",
        "",
        "- Priority: P1",
        "- Independent test: Request a reset for a known account and log in with the new password",
        "",
        "### Fields",
        "",
        "| ID | Name | Type | Mandatory | Limits | Format | Default |",
        "| --- | --- | --- | --- | --- | --- | --- |",
        "| REQ-001.FLD-01 | Email | email | yes | maxLength 255 | — | — |",
        "",
        "### Acceptance criteria",
        "",
        "1. REQ-001.AC-01: When the user submits a known email address, the system shall send" +
          ' MSG-002 to that address. — MSG-002: "Reset your password"',
        "2. REQ-001.AC-02: If the email address matches no account, then the system shall show" +
          ' MSG-001 and send no email. — MSG-001: "We could not find an account with that email' +
          ' address."',
        "",
        "",
      ].join("\n"),
    );
    expect(section(rendered, "REQ-002 ")).toBe(
      [
        "## REQ-002 Reset links expire",
        "",
        "- Priority: ‹missing: priority›",
        "- Independent test: ‹missing: independentTest›",
        "",
        "### Acceptance criteria",
        "",
        "1. REQ-002.AC-01: The system shall reject a reset link older than 30 minutes.",
        "",
        "",
      ].join("\n"),
    );
  });

  test("lists Messages, open questions and supporting material in their own sections", () => {
    // Act
    const rendered = renderKiroRequirements(MINIMAL, "en");

    // Assert
    expect(section(rendered, "Messages")).toBe(
      [
        "## Messages",
        "",
        '- MSG-001 (error): "We could not find an account with that email address."',
        '- MSG-002 (email): "Reset your password"',
        "",
        "",
      ].join("\n"),
    );
    expect(section(rendered, "Open questions")).toBe(
      "## Open questions\n\n- OQ-001: Should a used reset link stay valid until it expires?\n\n",
    );
    expect(section(rendered, "Supporting material")).toBe(
      "## Supporting material\n\n" +
        "- SUP-001 Reset screen mockups: https://example.com/mockups/password-reset\n",
    );
  });

  test("leaves out open questions a Decision resolved", () => {
    // Arrange
    const resolved = DIRECTORY_SEARCH.contract.openQuestions.filter((q) => q.resolvedBy != null);

    // Act
    const rendered = renderKiroRequirements(DIRECTORY_SEARCH, "vi");

    // Assert
    expect(resolved.length).toBeGreaterThan(0);
    for (const question of resolved) expect(rendered).not.toContain(question.id);
    expect(rendered).not.toContain("## Câu hỏi mở");
  });

  test("exports no Decision, provenance or Sign-off text", () => {
    // Act
    const rendered = renderKiroRequirements(DIRECTORY_SEARCH, "vi");

    // Assert
    expect(DIRECTORY_SEARCH.decisions.length).toBeGreaterThan(0);
    expect(rendered).not.toMatch(/DEC-\d/u);
    expect(rendered).not.toContain("[fixture-only]");
    expect(rendered).not.toMatch(/provenance|ai-inferred|stated|sign-?off|publishedAt|readiness/iu);
  });

  test("Markdown or HTML in titles cannot break the header comment or a table", () => {
    // Arrange
    const hostile = "Evil --> <!-- # title | with | pipes\n## injected heading";
    const version = withTitles(MINIMAL, hostile, "a | b --> c");

    // Act
    const rendered = renderKiroRequirements(version, "en");
    const lines = rendered.split("\n");

    // Assert
    expect(occurrences(rendered, "<!--")).toBe(1);
    expect(occurrences(rendered, "-->")).toBe(1);
    expect(lines[0]?.endsWith(" -->")).toBe(true);
    expect(lines.filter((line) => line.startsWith("## injected"))).toHaveLength(0);
    expect(lines.filter((line) => line.startsWith("# "))).toHaveLength(1);
    for (const row of lines.filter((line) => line.startsWith("| "))) {
      expect(row.replaceAll("\\|", "").split("|")).toHaveLength(9);
    }
    expect(rendered).toContain("| a \\| b --&gt; c |");
  });

  test("a backslash before a pipe in a Field name cannot end the table cell", () => {
    // Arrange: in GFM `\\` is an escaped backslash, so a `|` after it would end the cell.
    const version = withTitles(MINIMAL, "Request a reset link", "a\\|b \\");

    // Act
    const rows = renderKiroRequirements(version, "en")
      .split("\n")
      .filter((line) => line.startsWith("| "));

    // Assert: drop every escaped pair (`\\` or `\|`) before counting the real separators.
    for (const row of rows) {
      expect(row.replace(/\\[\\|]/gu, "").split("|")).toHaveLength(9);
    }
    expect(rows).toContain(
      "| REQ-001.FLD-01 | a\\\\\\|b \\\\ | email | yes | maxLength 255 | — | — |",
    );
  });

  test("renders in the language it is given", () => {
    // Act
    const rendered = renderKiroRequirements(MINIMAL, "vi");

    // Assert
    expect(rendered).toContain("\n### Tiêu chí chấp nhận\n");
    expect(rendered).toContain("\n### Trường dữ liệu\n");
    expect(rendered).toContain("\n## Thông điệp\n");
    expect(rendered).toContain("\n1. REQ-001.AC-01: Khi the user submits a known email address,");
    expect(rendered).toContain("\nLà a registered user, tôi muốn reset my password by email,");
  });
});

// Boundary C1b lives in eslint.config.js (owned by P3-01): only the renderer may read schemas/
// types and render/ears.ts; every other adapters/kiro/ file stays wiring only.
describe("lint boundary for the Kiro spec renderer", { timeout: LINT_TIMEOUT_MS }, () => {
  const eslint = new ESLint({
    cwd: REPO_ROOT,
    overrideConfig: tseslint.configs.disableTypeChecked as Linter.Config,
  });

  async function importErrors(filePath: string, code: string): Promise<number> {
    const [result] = await eslint.lintText(code, { filePath });
    return (result?.messages ?? []).filter((m) => m.ruleId === "no-restricted-imports").length;
  }

  const RENDERER = "src/adapters/kiro/spec-render.ts";
  const OTHER = "src/adapters/kiro/x.ts";
  const typeImport = (from: string) => `import type { T } from "${from}";\nexport type U = T;\n`;
  const valueImport = (from: string) => `import * as m from "${from}";\nexport const u = m;\n`;

  test.each([
    [RENDERER, typeImport("../../schemas/contract-version.ts")],
    [RENDERER, valueImport("../../render/ears.ts")],
  ])("%s may import: %s", async (filePath, code) => {
    expect(await importErrors(filePath, code)).toBe(0);
  });

  test.each([
    [RENDERER, valueImport("../../render/contract.ts")],
    [RENDERER, valueImport("../../io/yaml.ts")],
    [RENDERER, valueImport("../../version/publish.ts")],
    [RENDERER, valueImport("node:fs")],
    [OTHER, typeImport("../../schemas/contract-version.ts")],
    [OTHER, valueImport("../../render/ears.ts")],
  ])("%s may not import: %s", async (filePath, code) => {
    expect(await importErrors(filePath, code)).toBeGreaterThan(0);
  });
});
