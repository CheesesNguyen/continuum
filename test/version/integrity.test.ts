import { describe, expect, test } from "vitest";
import type { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { SignoffRecord } from "../../src/schemas/signoff.ts";
import type { VersionSource, VersionsInput } from "../../src/version/integrity.ts";
import { checkSignoffs, checkVersions } from "../../src/version/integrity.ts";
import { buildVersion } from "../../src/version/publish.ts";

const DIR = ".continuum/features/alpha";
const DEC_ID = "DEC-20261129-aaaa";
const DEC_FILE = `${DIR}/decisions/${DEC_ID}.yaml`;
const NOW = new Date("2026-11-29T15:00:00Z");

const contract: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
};

const decision: Decision = {
  schemaVersion: 1,
  id: DEC_ID,
  feature: "alpha",
  what: "Use email",
  raisedBy: "BA",
  decidedBy: "PO",
  why: "Simple",
  createdAt: "2026-11-29T10:00:00Z",
  provenance: "stated",
};

/** Paths joined with "." map to a line; others are line 1. Column is always 2. */
function source<T>(file: string, value: T, lines: Record<string, number> = {}): VersionSource<T> {
  return { file, value, locate: (path) => ({ line: lines[path.join(".")] ?? 1, column: 2 }) };
}

function next(history: readonly ContractVersion[], title: string): ContractVersion {
  const result = buildVersion({
    contract: { ...contract, feature: { ...contract.feature, title } },
    decisions: [decision],
    history,
    readiness: { passed: true, findings: 0 },
    now: NOW,
  });
  if ("refused" in result) throw new Error("expected a new version");
  return result;
}

/** v1, v2, v3, each listing the one Decision, chained correctly. */
function history(): ContractVersion[] {
  const v1 = next([], "one");
  const v2 = next([v1], "two");
  return [v1, v2, next([v1, v2], "three")];
}

const versionFile = (version: ContractVersion, name = version.version) =>
  source(`${DIR}/versions/${name}.yaml`, version, { contentHash: 4, previous: 6, version: 3 });

function input(versions: readonly ContractVersion[], overrides: Partial<VersionsInput> = {}) {
  return {
    versions: versions.map((v) => versionFile(v)),
    decisions: [source(DEC_FILE, decision)],
    failed: new Set<string>(),
    ...overrides,
  };
}

const summary = (findings: ReturnType<typeof checkVersions>) =>
  findings.map((f) => [f.rule, f.kind, f.file, f.line, f.itemId]);

describe("checkVersions", () => {
  test("finds nothing in an untouched history, given in any order", () => {
    // Arrange
    const [v1, v2, v3] = history();

    // Act
    const findings = checkVersions(input([v3, v1, v2].flatMap((v) => (v ? [v] : []))));

    // Assert
    expect(findings).toEqual([]);
  });

  test("finds nothing when there are no versions", () => {
    expect(checkVersions(input([]))).toEqual([]);
  });

  test("version/hash-mismatch: a published version edited by hand", () => {
    const [v1, v2] = history();
    if (v1 === undefined || v2 === undefined) throw new Error("history");
    const feature = { ...v1.contract.feature, title: "edited by hand" };
    const tampered = { ...v1, contract: { ...v1.contract, feature } };

    const findings = checkVersions(input([tampered, v2]));

    expect(findings).toEqual([
      {
        rule: "version/hash-mismatch",
        kind: "invalid",
        file: `${DIR}/versions/v1.yaml`,
        line: 4,
        column: 2,
        message: "Contract Version v1 was modified after publishing",
      },
    ]);
  });

  test("version/hash-mismatch: an edited Decision entry in the snapshot", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const tampered = { ...v1, decisions: [] };

    expect(summary(checkVersions(input([tampered])))).toEqual([
      ["version/hash-mismatch", "invalid", `${DIR}/versions/v1.yaml`, 4, undefined],
    ]);
  });

  test("readiness and publishedAt are informational: editing them is not a finding (GATE decision)", () => {
    // Arrange: `status` recomputes the Gate from the snapshot; the stored summary is never trusted
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const forged = {
      ...v1,
      readiness: { passed: false, findings: 7 },
      publishedAt: "2020-01-01T00:00:00Z",
    };

    // Act
    const findings = checkVersions(input([forged]));

    // Assert
    expect(findings).toEqual([]);
  });

  test("version/chain: v1 must have previous: null", () => {
    const [v1, v2] = history();
    if (v1 === undefined || v2 === undefined) throw new Error("history");
    const resealed = next([], "one");
    const bad = { ...resealed, previous: { version: "v1", contentHash: v2.contentHash } };

    const findings = checkVersions(input([bad]));

    expect(findings.map((f) => [f.rule, f.line, f.message])).toEqual([
      ["version/chain", 6, "v1 is the first Contract Version, so previous must be null"],
    ]);
  });

  test("version/chain: previous must name the version before", () => {
    const [v1, v2, v3] = history();
    if (v1 === undefined || v2 === undefined || v3 === undefined) throw new Error("history");
    const bad = { ...v3, previous: { version: "v1", contentHash: v1.contentHash } };

    const findings = checkVersions(input([v1, v2, bad]));

    expect(findings.map((f) => [f.rule, f.file, f.message])).toEqual([
      ["version/chain", `${DIR}/versions/v3.yaml`, "v3.previous must name v2, not v1"],
    ]);
  });

  test("version/chain: previous must name v<N-1> even when it is null", () => {
    const [v1, v2] = history();
    if (v1 === undefined || v2 === undefined) throw new Error("history");

    const findings = checkVersions(input([v1, { ...v2, previous: null }]));

    expect(findings.map((f) => [f.rule, f.message])).toEqual([
      ["version/chain", "v2.previous must name v1, not null"],
    ]);
  });

  test("version/chain: previous hash must equal the previous version's hash", () => {
    // Arrange: v1 replaced wholesale (and resealed with a matching hash) after v2 was published
    const [, v2] = history();
    if (v2 === undefined) throw new Error("history");
    const replaced = next([], "a different v1");

    // Act
    const findings = checkVersions(input([replaced, v2]));

    // Assert
    expect(findings.map((f) => [f.rule, f.file, f.message])).toEqual([
      [
        "version/chain",
        `${DIR}/versions/v2.yaml`,
        "v2.previous.contentHash does not match v1: v1 was replaced after v2 was published",
      ],
    ]);
  });

  test("version/gap: a deleted v1 while v2 exists", () => {
    const [, v2, v3] = history();
    if (v2 === undefined || v3 === undefined) throw new Error("history");

    const findings = checkVersions(input([v3, v2]));

    expect(findings.map((f) => [f.rule, f.file, f.line, f.message])).toEqual([
      [
        "version/gap",
        `${DIR}/versions/v3.yaml`,
        3,
        "Contract Versions must run v1 to v3 with no gaps; missing: v1",
      ],
    ]);
  });

  test("version/gap is not checked while a version file failed to load", () => {
    const [, v2] = history();
    if (v2 === undefined) throw new Error("history");

    const findings = checkVersions(input([v2], { failed: new Set(["versions"]) }));

    expect(findings).toEqual([]);
  });

  test("version/file-name: the file name must equal the version", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");

    const findings = checkVersions({ ...input([]), versions: [versionFile(v1, "v1-copy")] });

    expect(findings.map((f) => [f.rule, f.line, f.message])).toEqual([
      [
        "version/file-name",
        3,
        'Contract Version v1 must be stored as "v1.yaml", not "v1-copy.yaml"',
      ],
    ]);
  });

  test("version/decision-changed: a published Decision edited afterwards, reported once in the Decision file", () => {
    const versions = history();
    const edited = { ...decision, what: "Use phone" };

    const findings = checkVersions(input(versions, { decisions: [source(DEC_FILE, edited)] }));

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.itemId, f.message])).toEqual([
      [
        "version/decision-changed",
        "invalid",
        DEC_FILE,
        DEC_ID,
        `Decision "${DEC_ID}" was changed after it was published in v1; record a new Decision instead`,
      ],
    ]);
  });

  test("version/decision-missing: a published Decision deleted afterwards, reported at its entry", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const file = source(`${DIR}/versions/v1.yaml`, v1, { "decisions.0.id": 9 });

    const findings = checkVersions({ ...input([]), versions: [file], decisions: [] });

    expect(findings.map((f) => [f.rule, f.file, f.line, f.itemId, f.message])).toEqual([
      [
        "version/decision-missing",
        `${DIR}/versions/v1.yaml`,
        9,
        DEC_ID,
        `Decision "${DEC_ID}" was published in v1 but no longer exists; Decisions are never deleted`,
      ],
    ]);
  });

  test("version/decision-changed and decision-missing are not checked while a Decision file failed to load", () => {
    const findings = checkVersions(
      input(history(), { decisions: [], failed: new Set(["decisions"]) }),
    );

    expect(findings).toEqual([]);
  });

  test("Decision IDs from a file are quoted, so control characters arrive escaped", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const odd = "DEC-20261129-aaaa\u001b[31m";
    const tampered = { ...v1, decisions: [{ id: odd, contentHash: v1.contentHash }] };

    const findings = checkVersions({ ...input([]), versions: [versionFile(tampered)] });

    const changed = findings.find((f) => f.rule === "version/decision-missing");
    expect(changed?.message).toContain(JSON.stringify(odd));
  });
});

describe("checkSignoffs", () => {
  const SIGNOFF_DIR = `${DIR}/signoffs`;

  function signoff(version: ContractVersion, overrides: Partial<SignoffRecord> = {}) {
    return {
      schemaVersion: 1 as const,
      feature: "alpha",
      reviewerId: "business-owner",
      reviewer: "Business owner",
      contractVersion: version.version,
      contentHash: version.contentHash,
      recordedAt: "2026-11-29T16:00:00Z",
      verification: "unverified" as const,
      ...overrides,
    };
  }

  const signoffFile = (record: SignoffRecord, name?: string) =>
    source(
      `${SIGNOFF_DIR}/${name ?? `${record.reviewerId}--${record.contractVersion}`}.yaml`,
      record,
      { contractVersion: 5, contentHash: 6, reviewerId: 4 },
    );

  function signoffInput(
    versions: readonly ContractVersion[],
    signoffs: readonly VersionSource<SignoffRecord>[],
    failed: ReadonlySet<string> = new Set(),
  ) {
    return { versions: versions.map((v) => versionFile(v)), signoffs, failed };
  }

  test("finds nothing for Sign-offs of existing versions with matching hashes", () => {
    // Arrange
    const versions = history();
    const records = versions.map((v) => signoffFile(signoff(v)));

    // Act
    const findings = checkSignoffs(signoffInput(versions, records));

    // Assert
    expect(findings).toEqual([]);
  });

  test("signoff/file-name: the file must be <reviewerId>--<contractVersion>.yaml", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");

    const findings = checkSignoffs(
      signoffInput([v1], [signoffFile(signoff(v1), "business-owner--v2")]),
    );

    expect(findings.map((f) => [f.rule, f.kind, f.file, f.line, f.message])).toEqual([
      [
        "signoff/file-name",
        "invalid",
        `${SIGNOFF_DIR}/business-owner--v2.yaml`,
        4,
        'Sign-off record of "business-owner" for v1 must be stored as "business-owner--v1.yaml", not "business-owner--v2.yaml"',
      ],
    ]);
  });

  test("signoff/unknown-version: no such published version", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const record = signoff(v1, { contractVersion: "v99" });

    const findings = checkSignoffs(signoffInput([v1], [signoffFile(record)]));

    expect(findings.map((f) => [f.rule, f.file, f.line, f.message])).toEqual([
      [
        "signoff/unknown-version",
        `${SIGNOFF_DIR}/business-owner--v99.yaml`,
        5,
        'Sign-off record of "business-owner" names v99, but there is no versions/v99.yaml',
      ],
    ]);
  });

  test("signoff/unknown-version is not checked while a version file failed to load", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const record = signoff(v1, { contractVersion: "v99" });

    const findings = checkSignoffs(
      signoffInput([v1], [signoffFile(record)], new Set(["versions"])),
    );

    expect(findings).toEqual([]);
  });

  test("signoff/hash-mismatch: the recorded hash is not that version's hash", () => {
    const [v1, v2] = history();
    if (v1 === undefined || v2 === undefined) throw new Error("history");
    const record = signoff(v1, { contentHash: v2.contentHash });

    const findings = checkSignoffs(signoffInput([v1, v2], [signoffFile(record)]));

    expect(findings.map((f) => [f.rule, f.file, f.line, f.message])).toEqual([
      [
        "signoff/hash-mismatch",
        `${SIGNOFF_DIR}/business-owner--v1.yaml`,
        6,
        'Sign-off record of "business-owner" has a contentHash that is not the hash of v1; it signs off other content',
      ],
    ]);
  });

  test("reviewer IDs from a file are quoted, so control characters arrive escaped", () => {
    const [v1] = history();
    if (v1 === undefined) throw new Error("history");
    const odd = "bo\u001b[31m";
    const record = signoff(v1, { reviewerId: odd, contractVersion: "v7" });

    const findings = checkSignoffs(signoffInput([v1], [signoffFile(record, "x")]));

    expect(findings.length).toBe(2);
    expect(findings.every((f) => f.message.includes(JSON.stringify(odd)))).toBe(true);
  });
});
