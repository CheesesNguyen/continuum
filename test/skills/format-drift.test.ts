import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { FIELD_TYPES } from "../../src/schemas/field.ts";
import { MESSAGE_KINDS } from "../../src/schemas/message.ts";

// N3 (W2 recheck): the format references distilled into the skills must keep naming exactly the
// Field types and Message kinds the schema accepts. The skills are read as written: no marker.

const SKILLS = fileURLToPath(new URL("../../skills/", import.meta.url));
const REFERENCES = [
  "continuum-elicit/references/contract-format.md",
  "continuum-decompose/references/contract-format.md",
] as const;

const BACKTICKED = /`([^`]+)`/g;
const sorted = (values: readonly string[]): string[] => [...values].sort();

/** The text of section `## <name>` or `### <name>`, up to the next heading of that level or higher. */
function section(text: string, name: string): string {
  const match = new RegExp(`^(#{2,3}) ${name}\\s*$`, "m").exec(text);
  if (match?.index === undefined) throw new Error(`no "${name}" section`);
  const level = match[1]?.length ?? 2;
  const rest = text.slice(match.index + match[0].length);
  const next = new RegExp(`^#{1,${String(level)}} `, "m").exec(rest);
  return next === null ? rest : rest.slice(0, next.index);
}

const backticked = (text: string): string[] =>
  [...text.matchAll(BACKTICKED)].map((m) => m[1] ?? "");

/**
 * The backticked values that follow `` `<key>` is one of`` (or `is`) up to the end of that
 * sentence, or the values in the row of a table whose first cell is `` `<key>` ``.
 */
function enumValues(sectionText: string, key: string): string[] {
  const row = new RegExp(`^\\| \`${key}\` \\|([^\\n]+)$`, "m").exec(sectionText);
  if (row?.[1] !== undefined) return backticked(row[1]);
  const sentence = new RegExp(`\`${key}\` is (?:one of )?([\\s\\S]*?)(?:\\.\\s|\\.$|\\(|:)`).exec(
    sectionText,
  );
  if (sentence?.[1] !== undefined) return backticked(sentence[1]);
  return [];
}

/** Message kinds: the `kind is …` sentence, else the first cells of the Kind table. */
function messageKinds(sectionText: string): string[] {
  const listed = enumValues(sectionText, "kind");
  if (listed.length > 0) return listed;
  return [...sectionText.matchAll(/^\| `([a-z-]+)` \|/gm)].map((m) => m[1] ?? "");
}

describe.each(REFERENCES)("%s agrees with the schema (N3)", (file) => {
  const text = readFileSync(join(SKILLS, file), "utf8");

  test("lists exactly the Field types", () => {
    expect(sorted(enumValues(section(text, "Field"), "type"))).toEqual(sorted(FIELD_TYPES));
  });

  test("lists exactly the Message kinds", () => {
    expect(sorted(messageKinds(section(text, "Message")))).toEqual(sorted(MESSAGE_KINDS));
  });
});

describe("the drift parser itself", () => {
  test("finds a sentence list and a table row, and notices a missing or extra value", () => {
    const list = "### Field\n\n- `type` is one of `text`, `date`.\n";
    const table = "## Field\n\n| `type` | `text`, `date`, `blob` |\n";

    expect(enumValues(section(list, "Field"), "type")).toEqual(["text", "date"]);
    expect(enumValues(section(table, "Field"), "type")).toEqual(["text", "date", "blob"]);
    expect(() => section(list, "Message")).toThrow('no "Message" section');
  });

  test("reads Message kinds from a kind table when there is no sentence", () => {
    const table = "## Message\n\n| Kind | Use |\n| --- | --- |\n| `error` | x |\n| `email` | y |\n";

    expect(messageKinds(section(table, "Message"))).toEqual(["error", "email"]);
  });
});
