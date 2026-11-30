import { describe, expect, test } from "vitest";
import type { Contract } from "../../src/schemas/contract.ts";
import { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import { contentHash } from "../../src/version/hash.ts";
import {
  buildVersion,
  decisionHash,
  publishedDecisions,
  utcSeconds,
  versionHash,
} from "../../src/version/publish.ts";

const NOW = new Date("2026-11-29T15:04:05.678Z");
const PASSED = { passed: true, findings: 0 };

const contract: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha" },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      provenance: "stated",
      acceptanceCriteria: [
        { id: "REQ-001.AC-01", pattern: "ubiquitous", response: "log in", provenance: "stated" },
      ],
    },
  ],
  messages: [],
  supportingMaterial: [],
  openQuestions: [],
};

function decision(id: string, what = "Use email"): Decision {
  return {
    schemaVersion: 1,
    id,
    feature: "alpha",
    what,
    raisedBy: "BA",
    decidedBy: "PO",
    why: "Simple",
    createdAt: "2026-11-29T10:00:00Z",
    provenance: "stated",
  };
}

function editAc(source: Contract, response: string): Contract {
  const [requirement] = source.requirements;
  if (requirement === undefined) throw new Error("fixture has a requirement");
  const [ac] = requirement.acceptanceCriteria;
  if (ac === undefined) throw new Error("fixture has an AC");
  return {
    ...source,
    requirements: [{ ...requirement, acceptanceCriteria: [{ ...ac, response }] }],
  };
}

type Input = Parameters<typeof buildVersion>[0];

function publish(input: Partial<Input> = {}): ReturnType<typeof buildVersion> {
  return buildVersion({
    contract,
    decisions: [],
    history: [],
    readiness: PASSED,
    now: NOW,
    ...input,
  });
}

function published(input: Partial<Input> = {}): ContractVersion {
  const result = publish(input);
  if ("refused" in result) throw new Error("expected a new version");
  return result;
}

describe("decisionHash and publishedDecisions", () => {
  test("hashes the parsed Decision object", () => {
    const value = decision("DEC-20261129-aaaa");

    expect(decisionHash(value)).toBe(contentHash(value));
  });

  test("lists every Decision as {id, contentHash}, sorted by id", () => {
    const b = decision("DEC-20261129-bbbb");
    const a = decision("DEC-20261129-aaaa");

    const listed = publishedDecisions([b, a]);

    expect(listed).toEqual([
      { id: "DEC-20261129-aaaa", contentHash: contentHash(a) },
      { id: "DEC-20261129-bbbb", contentHash: contentHash(b) },
    ]);
  });

  test("versionHash is the content hash of { contract, decisions }", () => {
    const decisions = publishedDecisions([decision("DEC-20261129-aaaa")]);

    expect(versionHash(contract, decisions)).toBe(contentHash({ contract, decisions }));
  });
});

describe("buildVersion", () => {
  test("publishes v1 with no previous version when there is no history", () => {
    // Arrange
    const decisions = [decision("DEC-20261129-aaaa")];

    // Act
    const v1 = published({ decisions });

    // Assert
    const listed = publishedDecisions(decisions);
    expect(v1).toEqual({
      schemaVersion: 1,
      version: "v1",
      contentHash: versionHash(contract, listed),
      algorithm: "c14n-v1",
      previous: null,
      publishedAt: "2026-11-29T15:04:05Z",
      readiness: PASSED,
      decisions: listed,
      contract,
    });
    expect(ContractVersion.parse(v1)).toEqual(v1);
  });

  test("keys come out in a fixed order", () => {
    expect(Object.keys(published())).toEqual([
      "schemaVersion",
      "version",
      "contentHash",
      "algorithm",
      "previous",
      "publishedAt",
      "readiness",
      "decisions",
      "contract",
    ]);
  });

  test("publishes v2 after an AC edit, chained to v1 with a different hash", () => {
    const v1 = published();

    const v2 = published({ contract: editAc(contract, "log out"), history: [v1] });

    expect(v2.version).toBe("v2");
    expect(v2.contentHash).not.toBe(v1.contentHash);
    expect(v2.previous).toEqual({ version: "v1", contentHash: v1.contentHash });
  });

  test("numbers after the highest version whatever the history order", () => {
    const v1 = published();
    const v2 = published({ contract: editAc(contract, "two"), history: [v1] });

    const v3 = published({ contract: editAc(contract, "three"), history: [v2, v1] });

    expect(v3.version).toBe("v3");
    expect(v3.previous).toEqual({ version: "v2", contentHash: v2.contentHash });
  });

  test("numbers v10 after v9, not by text order", () => {
    const v9 = { ...published(), version: "v9", contentHash: `sha256:${"9".repeat(64)}` };
    const v10 = { ...published(), version: "v10", contentHash: `sha256:${"a".repeat(64)}` };

    const next = published({ history: [v10, v9] });

    expect(next.version).toBe("v11");
    expect(next.previous?.version).toBe("v10");
  });

  test("refuses when the draft equals the latest version", () => {
    const v1 = published();

    const result = publish({ history: [v1], now: new Date("2027-01-01T00:00:00Z") });

    expect(result).toEqual({ refused: "unchanged", latest: "v1" });
  });

  test("a Decision change alone publishes a new version", () => {
    const v1 = published({ decisions: [decision("DEC-20261129-aaaa")] });

    const v2 = publish({
      decisions: [decision("DEC-20261129-aaaa"), decision("DEC-20261129-bbbb")],
      history: [v1],
    });

    expect(v2).toMatchObject({ version: "v2" });
  });

  test("an edit back to an older version's content still publishes (only the latest counts)", () => {
    const v1 = published();
    const v2 = published({ contract: editAc(contract, "changed"), history: [v1] });

    const v3 = published({ history: [v1, v2] });

    expect(v3.version).toBe("v3");
    expect(v3.contentHash).toBe(v1.contentHash);
  });

  test("records the Readiness Gate result without requiring a pass", () => {
    const v1 = published({ readiness: { passed: false, findings: 53 } });

    expect(v1.readiness).toEqual({ passed: false, findings: 53 });
  });

  test("writes publishedAt from the injected clock, to the second, in UTC", () => {
    const v1 = published({ now: new Date("2026-12-31T23:59:59.999Z") });

    expect(v1.publishedAt).toBe("2026-12-31T23:59:59Z");
  });

  test("never mutates its inputs", () => {
    const decisions = Object.freeze([decision("DEC-20261129-bbbb"), decision("DEC-20261129-aaaa")]);
    const frozen = Object.freeze(structuredClone(contract));

    published({ contract: frozen, decisions });

    expect(decisions.map((d) => d.id)).toEqual(["DEC-20261129-bbbb", "DEC-20261129-aaaa"]);
  });
});

describe("utcSeconds (L3: one clock truncation)", () => {
  test("cuts an instant to the second in UTC", () => {
    expect(utcSeconds(new Date("2026-11-30T09:15:30.999Z"))).toBe("2026-11-30T09:15:30Z");
    expect(utcSeconds(new Date("2026-11-30T09:15:30.000Z"))).toBe("2026-11-30T09:15:30Z");
  });
});
