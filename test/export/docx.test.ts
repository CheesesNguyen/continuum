import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { describe, expect, test, vi } from "vitest";
import { buildDocx } from "../../src/export/docx.ts";
import { loadYaml } from "../../src/io/yaml.ts";
import type { RequiredReviewer } from "../../src/schemas/config.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import { buildVersion } from "../../src/version/publish.ts";
import { partText, unzip } from "../helpers/zip.ts";

// P4-15 (REV-07, SC6): the Contract Version as a .docx. Text checks read `word/document.xml`;
// determinism compares bytes, because the library stamps the clock into the file (W0-5).

const FIXTURE = fileURLToPath(new URL("../fixtures/synthetic/minimal-valid.yaml", import.meta.url));
const loaded = loadYaml(readFileSync(FIXTURE, "utf8"), Contract, "minimal-valid.yaml");
if (!loaded.ok) throw new Error("synthetic contract does not load");
const CONTRACT = loaded.value;

const PUBLISHED_AT = new Date("2026-11-29T15:00:00Z");
const DECISION: Decision = {
  schemaVersion: 1,
  id: "DEC-20261129-7f3a",
  feature: "password-reset",
  what: "Reset links last 30 minutes",
  raisedBy: "Tester",
  decidedBy: "BA",
  why: "Security asked for a short window & the BA agreed <final>",
  createdAt: "2026-11-29T14:00:00Z",
  provenance: "stated",
};
const REVIEWERS: RequiredReviewer[] = [
  { id: "business-owner", name: "Linh Tran", role: "BA", confluenceUser: "linh.tran" },
  { id: "tester-lead", name: "Minh Le", role: "Tester", confluenceUser: "minh.le" },
];

function versionOf(contract: Contract = CONTRACT, decisions: Decision[] = [DECISION]) {
  const built = buildVersion({
    contract,
    decisions,
    history: [],
    readiness: { passed: true, findings: 0 },
    now: PUBLISHED_AT,
  });
  if ("refused" in built) throw new Error("unexpected");
  return built;
}

const input = (version: ContractVersion, language: "vi" | "en" = "en") => ({
  version,
  language,
  reviewers: REVIEWERS,
  decisions: [DECISION],
});

async function documentXml(version: ContractVersion, language: "vi" | "en" = "en") {
  return partText(await buildDocx(input(version, language)), "word/document.xml");
}

const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

describe("buildDocx — content", () => {
  test("is a zip with the OOXML parts and no folder entries", async () => {
    const bytes = await buildDocx(input(versionOf()));

    const names = unzip(bytes).map((entry) => entry.name);
    expect(Buffer.from(bytes).subarray(0, 2).toString()).toBe("PK");
    expect(names).toContain("word/document.xml");
    expect(names).toContain("[Content_Types].xml");
    expect(names.filter((name) => name.endsWith("/"))).toEqual([]);
  });

  test("holds every item ID of the Contract", async () => {
    const xml = await documentXml(versionOf());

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
      DECISION.id,
    ];
    expect(ids.filter((id) => !xml.includes(id))).toEqual([]);
  });

  test("holds every Required Reviewer row with a blank signature and date", async () => {
    const xml = await documentXml(versionOf());

    expect(xml).toContain("Linh Tran");
    expect(xml).toContain("Minh Le");
    expect(xml).toContain("business-owner");
    expect(xml).toContain("Tester");
  });

  test("the cover has the feature, version, content hash and publishedAt", async () => {
    const version = versionOf();

    const xml = await documentXml(version);

    expect(xml).toContain("Password reset");
    expect(xml).toContain(version.version);
    expect(xml).toContain(version.contentHash);
    expect(xml).toContain("2026-11-29T15:00:00Z");
  });

  test("renders the acceptance criteria in English", async () => {
    const xml = await documentXml(versionOf(), "en");

    expect(xml).toContain("When the user submits a known email address");
    expect(xml).toContain("Acceptance criteria");
  });

  test("renders the acceptance criteria in Vietnamese", async () => {
    const xml = await documentXml(versionOf(), "vi");

    expect(xml).toContain("Tiêu chí chấp nhận");
    expect(xml).toContain("Khi ");
    expect(xml).not.toContain("Acceptance criteria");
  });

  test("escapes XML-special characters in text and keeps the well-formed parts", async () => {
    const bytes = await buildDocx(input(versionOf()));

    const xml = partText(bytes, "word/document.xml");
    expect(xml).toContain("&amp; the BA agreed &lt;final&gt;");
    expect(xml).not.toContain("<final>");
  });

  test("lists a Decision only when the version published it", async () => {
    const version = versionOf(CONTRACT, []);

    const xml = await documentXml(version);

    expect(xml).not.toContain(DECISION.id);
  });

  test("a Contract with no Required Reviewers still has an empty Sign-off table", async () => {
    const bytes = await buildDocx({ ...input(versionOf()), reviewers: [] });

    expect(partText(bytes, "word/document.xml")).toContain("Sign-off");
  });

  test("has a table of contents field and heading styles", async () => {
    const bytes = await buildDocx(input(versionOf()));

    expect(partText(bytes, "word/document.xml")).toContain("TOC");
    expect(partText(bytes, "word/styles.xml")).toContain('w:styleId="Heading1"');
  });
});

describe("buildDocx — determinism (W0-5)", () => {
  test("two runs at different clock times give identical bytes", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
      const first = await buildDocx(input(versionOf()));
      vi.setSystemTime(new Date("2031-06-06T12:34:56Z"));
      const second = await buildDocx(input(versionOf()));

      expect(sha(first)).toBe(sha(second));
      expect(Buffer.compare(Buffer.from(first), Buffer.from(second))).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test("the file dates are publishedAt, not the clock", async () => {
    const bytes = await buildDocx(input(versionOf()));

    expect(partText(bytes, "docProps/core.xml")).toContain("2026-11-29T15:00:00.000Z");
    const stamps = new Set(
      unzip(bytes).map((entry) => `${String(entry.dosDate)}:${String(entry.dosTime)}`),
    );
    expect(stamps.size).toBe(1);
  });

  test("restores Date afterwards", async () => {
    const original = globalThis.Date;

    await buildDocx(input(versionOf()));

    expect(globalThis.Date).toBe(original);
    expect(new Date().getFullYear()).toBeGreaterThanOrEqual(2026);
  });

  test("restores Date when the build throws", async () => {
    const original = globalThis.Date;
    const broken = { ...versionOf(), publishedAt: "not a date" };

    await expect(buildDocx(input(broken))).rejects.toThrow();

    expect(globalThis.Date).toBe(original);
  });
});
