import { describe, expect, test } from "vitest";
import { z } from "zod";
import { loadYaml } from "../../src/io/yaml.ts";
import { contentHash } from "../../src/version/hash.ts";

const ANY_VALUE = z.unknown();

/** Loads YAML text with a permissive schema and returns the content hash of the result. */
function hashOfYaml(text: string): string {
  const loaded = loadYaml(text, ANY_VALUE, "fixture.yaml");
  if (!loaded.ok) throw new Error(`fixture did not load: ${JSON.stringify(loaded.errors)}`);
  return contentHash(loaded.value);
}

const BLOCK_STYLE = `feature:
  id: directory-search
  tags:
    - search
    - contacts
ready: true
`;

describe("contentHash of loaded YAML", () => {
  test("is the same for flow and block style", () => {
    // Arrange
    const flow = "{feature: {id: directory-search, tags: [search, contacts]}, ready: true}\n";

    // Act / Assert
    expect(hashOfYaml(flow)).toBe(hashOfYaml(BLOCK_STYLE));
  });

  test("is the same with and without comments", () => {
    const commented = `# Contract for the directory search
feature:
  id: directory-search # stable ID
  tags:
    # ordered by priority
    - search
    - contacts
ready: true # BA confirmed
`;

    expect(hashOfYaml(commented)).toBe(hashOfYaml(BLOCK_STYLE));
  });

  test("is the same for quoted and plain scalars", () => {
    const quoted = `"feature":
  'id': "directory-search"
  tags:
    - 'search'
    - "contacts"
ready: true
`;

    expect(hashOfYaml(quoted)).toBe(hashOfYaml(BLOCK_STYLE));
  });

  test("is the same for CRLF and LF inside a block scalar", () => {
    const lf = "response: |\n  Hiển thị kết quả\n\n  theo tên\nready: true\n";
    const crlf = lf.replaceAll("\n", "\r\n");

    expect(hashOfYaml(crlf)).toBe(hashOfYaml(lf));
  });

  test("changes when an interior blank line is removed from a block scalar", () => {
    const withBlank = "response: |\n  Hiển thị kết quả\n\n  theo tên\n";
    const withoutBlank = "response: |\n  Hiển thị kết quả\n  theo tên\n";

    expect(hashOfYaml(withoutBlank)).not.toBe(hashOfYaml(withBlank));
  });
});
