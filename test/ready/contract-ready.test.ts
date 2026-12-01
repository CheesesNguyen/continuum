import { describe, expect, test } from "vitest";
import type { Classification } from "../../src/diff/classify.ts";
import type { LoadedFile } from "../../src/gate/integrity.ts";
import type { ContractReadyInput, VerifiedSignoff } from "../../src/ready/contract-ready.ts";
import {
  CLARIFICATION_ONLY,
  isContractReady,
  NO_REQUIRED_REVIEWERS,
  readinessByVersion,
  isVerifiedSignoff,
  SIGNOFF_VERIFICATION_LATER,
  snapshotGate,
  VERIFIED_SIGNOFF,
} from "../../src/ready/contract-ready.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { SignoffRecord } from "../../src/schemas/signoff.ts";
import { buildVersion } from "../../src/version/publish.ts";

// --- Test helpers ---------------------------------------------------------------------------------

/**
 * A branded Sign-off built directly in a test. In src/ only `verifySignoffs` may set the brand
 * (test/ready/verified-signoff-guard.test.ts), from raw Review Surface evidence.
 */
function verified(reviewerId: string, version: ContractVersion): VerifiedSignoff {
  return {
    reviewerId,
    contractVersion: version.version,
    contentHash: version.contentHash,
    [VERIFIED_SIGNOFF]: true,
  };
}

const AT = { line: 1, column: 1 };
const loaded = <T>(file: string, value: T): LoadedFile<T> => ({ file, value, locate: () => AT });

const DEC_ID = "DEC-20261129-aaaa";
const NOW = new Date("2026-11-29T15:00:00Z");
const OWNER = "business-owner";

/** A Contract that passes the Readiness Gate: one constraint with one ubiquitous AC. */
function passingContract(response = "end a session after 30 minutes without activity"): Contract {
  return {
    schemaVersion: 1,
    feature: { id: "alpha", title: "Alpha" },
    requirements: [
      {
        id: "REQ-001",
        kind: "constraint",
        title: "Sessions expire",
        priority: "P1",
        independentTest: "Sign in, wait 31 minutes and expect the sign-in page",
        provenance: "stated",
        acceptanceCriteria: [
          { id: "REQ-001.AC-01", pattern: "ubiquitous", response, provenance: "stated" },
        ],
      },
    ],
    messages: [],
    supportingMaterial: [],
    openQuestions: [],
  };
}

/** passingContract plus OQ-001, resolved by DEC_ID when `isResolved`. */
function contractWithQuestion(isResolved: boolean): Contract {
  const question = {
    id: "OQ-001",
    kind: "question" as const,
    question: "How long is a session?",
    resolvedBy: isResolved ? DEC_ID : null,
  };
  return { ...passingContract(), openQuestions: [question] };
}

const DECISION: Decision = {
  schemaVersion: 1,
  id: DEC_ID,
  feature: "alpha",
  what: "Sessions last 30 minutes",
  raisedBy: "Tester",
  decidedBy: "BA",
  why: "Matches the security policy",
  resolves: ["OQ-001"],
  createdAt: "2026-11-29T10:00:00Z",
  provenance: "stated",
};

/** Publishes each contract in turn (with `decisions`), as `publish` would. */
function publishAll(
  contracts: readonly Contract[],
  decisions: readonly Decision[] = [],
): ContractVersion[] {
  return contracts.reduce<ContractVersion[]>((history, contract) => {
    const built = buildVersion({
      contract,
      decisions,
      history,
      readiness: { passed: true, findings: 0 },
      now: NOW,
    });
    if ("refused" in built) throw new Error("test versions must differ");
    return [...history, built];
  }, []);
}

/** The first `count` versions, typed as present (publishAll always returns one per contract). */
function versionsOf(contracts: readonly Contract[], decisions: readonly Decision[] = []) {
  return publishAll(contracts, decisions) as [ContractVersion, ...ContractVersion[]];
}

const versionFile = (v: ContractVersion) =>
  loaded(`.continuum/features/alpha/versions/${v.version}.yaml`, v);

const decisionFiles = (decisions: readonly Decision[]) =>
  decisions.map((d) => loaded(`.continuum/features/alpha/decisions/${d.id}.yaml`, d));

const classifiedAs = (overall: Classification["overall"]) => (): Classification => ({
  items: [],
  overall,
});

const PASSED = { passed: true, findings: 0, reasons: [] };

function readyInput(
  version: ContractVersion,
  overrides: Partial<ContractReadyInput> = {},
): ContractReadyInput {
  return {
    version: { version: version.version, contentHash: version.contentHash },
    gate: PASSED,
    signoffs: [verified(OWNER, version)],
    requiredReviewers: [OWNER],
    ...overrides,
  };
}

// --- snapshotGate ---------------------------------------------------------------------------------

describe("snapshotGate — the Readiness Gate recomputed on a published snapshot", () => {
  test("passes a snapshot whose contract passes the Gate", () => {
    // Arrange
    const [v1] = versionsOf([passingContract()]);

    // Act
    const gate = snapshotGate(versionFile(v1), []);

    // Assert
    expect(gate).toEqual(PASSED);
  });

  test("runs the Gate with the Decisions the snapshot lists, found by ID", () => {
    // Arrange
    const [v1] = versionsOf([contractWithQuestion(true)], [DECISION]);

    // Act
    const gate = snapshotGate(versionFile(v1), decisionFiles([DECISION]));

    // Assert
    expect(gate).toEqual(PASSED);
  });

  test("fails when a Decision the snapshot lists is missing from decisions/", () => {
    // Arrange
    const [v1] = versionsOf([contractWithQuestion(true)], [DECISION]);

    // Act
    const gate = snapshotGate(versionFile(v1), []);

    // Assert
    expect(gate).toEqual({
      passed: false,
      findings: 1,
      reasons: [`v1 lists ${DEC_ID}, which is missing from decisions/`],
    });
  });

  test("fails when a listed Decision has changed since the snapshot was published", () => {
    // Arrange
    const [v1] = versionsOf([contractWithQuestion(true)], [DECISION]);
    const edited = { ...DECISION, why: "Matches the new policy" };

    // Act
    const gate = snapshotGate(versionFile(v1), decisionFiles([edited]));

    // Assert
    expect(gate.passed).toBe(false);
    expect(gate.reasons).toEqual([`${DEC_ID} has changed since v1 was published`]);
  });

  test("ignores Decisions the snapshot does not list", () => {
    // Arrange: v1 was published before the Decision existed
    const [v1] = versionsOf([contractWithQuestion(true)]);

    // Act
    const gate = snapshotGate(versionFile(v1), decisionFiles([DECISION]));

    // Assert
    expect(gate.passed).toBe(false);
    expect(gate.findings).toBe(1);
  });

  test("ignores a stored readiness.passed: true when the recomputed Gate fails", () => {
    // Arrange: published with an open question, but the snapshot claims a pass
    const [v1] = versionsOf([contractWithQuestion(false)]);
    const forged = { ...v1, readiness: { passed: true, findings: 0 } };

    // Act
    const gate = snapshotGate(versionFile(forged), []);

    // Assert
    expect(gate).toEqual({ passed: false, findings: 1, reasons: [] });
  });

  test("locates snapshot findings under the version file's `contract` key", () => {
    // Arrange
    const [v1] = versionsOf([contractWithQuestion(false)]);
    const paths: PropertyKey[][] = [];
    const file: LoadedFile<ContractVersion> = {
      file: "versions/v1.yaml",
      value: v1,
      locate: (path) => {
        paths.push([...path]);
        return AT;
      },
    };

    // Act
    snapshotGate(file, []);

    // Assert
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path[0] === "contract")).toBe(true);
  });
});

// --- isContractReady ------------------------------------------------------------------------------

describe("isContractReady — Gate passes and every Required Reviewer signed off, verified", () => {
  const [first, second] = versionsOf([
    passingContract(),
    passingContract("end a session after 15 minutes"),
  ]) as [ContractVersion, ContractVersion];

  test("is Ready when the Gate passes and every Required Reviewer has a verified Sign-off", () => {
    // Arrange
    const input = readyInput(first, {
      signoffs: [verified(OWNER, first), verified("tech-lead", first)],
      requiredReviewers: [OWNER, "tech-lead"],
    });

    // Act
    const result = isContractReady(input);

    // Assert
    expect(result).toEqual({ ready: true, reasons: [] });
  });

  test("is not Ready when the recomputed Gate fails, whatever the Sign-offs", () => {
    // Arrange
    const gate = { passed: false, findings: 3, reasons: [] };

    // Act
    const result = isContractReady(readyInput(first, { gate }));

    // Assert
    expect(result).toEqual({ ready: false, reasons: ["Readiness Gate fails on v1: 3 findings"] });
  });

  test("lists the snapshot Gate's own reasons after the Gate summary", () => {
    // Arrange
    const gate = { passed: false, findings: 1, reasons: ["v1 lists X, which is missing"] };

    // Act
    const result = isContractReady(readyInput(first, { gate }));

    // Assert
    expect(result.reasons).toEqual([
      "Readiness Gate fails on v1: 1 finding",
      "v1 lists X, which is missing",
    ]);
  });

  test("a Gate failing only on a missing Decision gives that reason, with no finding count", () => {
    // Arrange
    const gate = { passed: false, findings: 0, reasons: ["v1 lists X, which is missing"] };

    // Act
    const result = isContractReady(readyInput(first, { gate }));

    // Assert
    expect(result).toEqual({ ready: false, reasons: ["v1 lists X, which is missing"] });
  });

  test("is not Ready when no Required Reviewers are configured", () => {
    // Act
    const result = isContractReady(readyInput(first, { requiredReviewers: [], signoffs: [] }));

    // Assert
    expect(result).toEqual({
      ready: false,
      reasons: [NO_REQUIRED_REVIEWERS, SIGNOFF_VERIFICATION_LATER],
    });
  });

  test("names every Required Reviewer with no verified Sign-off for that version", () => {
    // Arrange
    const input = readyInput(first, { requiredReviewers: [OWNER, "tech-lead"] });

    // Act
    const result = isContractReady(input);

    // Assert
    expect(result).toEqual({
      ready: false,
      reasons: ['no verified Sign-off from "tech-lead" for v1', SIGNOFF_VERIFICATION_LATER],
    });
  });

  test("does not count a Sign-off of v1 for v2 (SC3)", () => {
    // Act
    const result = isContractReady(readyInput(second, { signoffs: [verified(OWNER, first)] }));

    // Assert
    expect(result).toEqual({
      ready: false,
      reasons: [`no verified Sign-off from "${OWNER}" for v2`, SIGNOFF_VERIFICATION_LATER],
    });
  });

  test("does not count a Sign-off that names the version but carries another hash", () => {
    // Arrange
    const wrongHash = { ...verified(OWNER, first), contentHash: second.contentHash };

    // Act
    const result = isContractReady(readyInput(first, { signoffs: [wrongHash] }));

    // Assert
    expect(result.ready).toBe(false);
  });

  test("a repo Sign-off record is not a VerifiedSignoff: the compiler refuses it", () => {
    // Arrange
    const record: SignoffRecord = {
      schemaVersion: 1,
      feature: "alpha",
      reviewerId: OWNER,
      reviewer: "Business owner",
      contractVersion: "v1",
      contentHash: first.contentHash,
      recordedAt: "2026-11-29T16:00:00Z",
      verification: "unverified",
    };

    // Act: `tsc` fails here if the brand on VerifiedSignoff ever disappears
    // @ts-expect-error -- a repo record is never a VerifiedSignoff
    const signoffs: VerifiedSignoff[] = [record];

    // Assert
    expect(signoffs).toHaveLength(1);
  });

  test("an unbranded object with the right fields never counts, whatever a cast says (M2)", () => {
    // Arrange: what `JSON.parse(text) as ContractReadyInput` would hand over
    const text = JSON.stringify([
      { reviewerId: OWNER, contractVersion: "v1", contentHash: first.contentHash },
    ]);
    const parsed: unknown = JSON.parse(text);
    const signoffs = parsed as ContractReadyInput["signoffs"];

    // Act
    const result = isContractReady(readyInput(first, { signoffs }));

    // Assert
    expect(result.ready).toBe(false);
    expect(result.reasons).toContain(`no verified Sign-off from "${OWNER}" for v1`);
  });

  test("a brand copied through JSON or a spread of a parsed file is gone", () => {
    // Arrange
    const real = verified(OWNER, first);

    // Act
    const throughJson: unknown = JSON.parse(JSON.stringify(real));
    const spread = { ...(throughJson as object) };

    // Assert
    expect(isVerifiedSignoff(real)).toBe(true);
    expect(isVerifiedSignoff(throughJson)).toBe(false);
    expect(isVerifiedSignoff(spread)).toBe(false);
    expect(isVerifiedSignoff({ ...real, [VERIFIED_SIGNOFF]: "true" })).toBe(false);
    expect(isVerifiedSignoff(null)).toBe(false);
  });
});

// --- readinessByVersion ---------------------------------------------------------------------------

describe("readinessByVersion — Contract Ready down the version chain", () => {
  const contracts = [passingContract(), passingContract("end a session after 15 minutes")];
  const third = passingContract("end a session after 10 minutes");

  function chain(
    versions: readonly ContractVersion[],
    signoffs: readonly VerifiedSignoff[],
    classify: Parameters<typeof readinessByVersion>[1] = classifiedAs("clarification"),
  ) {
    const input = {
      versions: versions.map(versionFile),
      decisions: [],
      signoffs,
      requiredReviewers: [OWNER],
    };
    return readinessByVersion(input, classify);
  }

  test("returns one entry per version, ordered by number", () => {
    // Arrange
    const [v1, v2] = versionsOf(contracts) as [ContractVersion, ContractVersion];

    // Act
    const result = chain([v2, v1], []);

    // Assert
    expect(result.map((entry) => entry.version)).toEqual(["v1", "v2"]);
  });

  test("v1 is Ready when its Gate passes and every Required Reviewer signed it off", () => {
    // Arrange
    const [v1] = versionsOf(contracts.slice(0, 1));

    // Act
    const [entry] = chain([v1], [verified(OWNER, v1)]);

    // Assert
    expect(entry).toEqual({
      version: "v1",
      contentHash: v1.contentHash,
      gate: PASSED,
      ready: { ready: true, reasons: [] },
    });
  });

  test("v2 with a Change is not Ready, and v1's Sign-off does not count for it (SC3)", () => {
    // Arrange
    const versions = versionsOf(contracts);

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])], classifiedAs("change"));

    // Assert
    expect(result[0]?.ready.ready).toBe(true);
    expect(result[1]?.ready).toEqual({
      ready: false,
      reasons: [
        `no verified Sign-off from "${OWNER}" for v2`,
        SIGNOFF_VERIFICATION_LATER,
        "v2 has a Change from v1: it needs a fresh Sign-off",
      ],
    });
  });

  test("v2 with Clarifications only inherits Contract Ready from v1", () => {
    // Arrange
    const versions = versionsOf(contracts);

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])]);

    // Assert
    expect(result[1]?.ready).toEqual({ ready: true, reasons: [CLARIFICATION_ONLY("v1")] });
    expect(CLARIFICATION_ONLY("v1")).toBe("inherits Contract Ready from v1: Clarification only");
  });

  test("v2 with no classified difference (only a Decision changed) inherits Ready too", () => {
    // Arrange
    const versions = versionsOf(contracts);

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])], classifiedAs("none"));

    // Assert
    expect(result[1]?.ready.ready).toBe(true);
  });

  test("inheritance applies recursively: v3 inherits through v2 from v1", () => {
    // Arrange
    const versions = versionsOf([...contracts, third]);

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])]);

    // Assert
    expect(result[2]?.ready).toEqual({ ready: true, reasons: [CLARIFICATION_ONLY("v2")] });
  });

  test("a Change in the middle stops inheritance for every later version", () => {
    // Arrange
    const versions = versionsOf([...contracts, third]);
    const classify = (_from: Contract, _to: Contract, _d: unknown, refs: { to: string }) =>
      classifiedAs(refs.to === "v2" ? "change" : "clarification")();

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])], classify);

    // Assert
    expect(result.map((entry) => entry.ready.ready)).toEqual([true, false, false]);
  });

  test("a Clarification-only version whose own Gate fails does not inherit Ready", () => {
    // Arrange: v2 adds an unresolved Open Question
    const versions = versionsOf([passingContract(), contractWithQuestion(false)]);

    // Act
    const result = chain(versions, [verified(OWNER, versions[0])]);

    // Assert
    expect(result[1]?.ready.ready).toBe(false);
    expect(result[1]?.ready.reasons[0]).toBe("Readiness Gate fails on v2: 1 finding");
  });

  test("a version that is Ready on its own is not reported as inherited", () => {
    // Arrange
    const versions = versionsOf(contracts);
    const signoffs = versions.map((version) => verified(OWNER, version));

    // Act
    const result = chain(versions, signoffs);

    // Assert
    expect(result[1]?.ready).toEqual({ ready: true, reasons: [] });
  });

  test("passes both contracts, every Decision and the version names to the classifier", () => {
    // Arrange
    const versions = versionsOf(contracts);
    const calls: unknown[][] = [];
    const classify = (...args: unknown[]) => {
      calls.push(args);
      return classifiedAs("clarification")();
    };
    const input = {
      versions: versions.map(versionFile),
      decisions: decisionFiles([DECISION]),
      signoffs: [verified(OWNER, versions[0])],
      requiredReviewers: [OWNER],
    };

    // Act
    readinessByVersion(input, classify);

    // Assert
    expect(calls).toEqual([[contracts[0], contracts[1], [DECISION], { from: "v1", to: "v2" }]]);
  });

  test("never classifies when the previous version is not Ready", () => {
    // Arrange
    const versions = versionsOf(contracts);
    let calls = 0;
    const classify = () => {
      calls += 1;
      return classifiedAs("clarification")();
    };

    // Act
    const result = chain(versions, [], classify);

    // Assert
    expect(calls).toBe(0);
    expect(result.map((entry) => entry.ready.ready)).toEqual([false, false]);
  });

  test("a version whose v(N-1) is not in the list (a gap) inherits nothing", () => {
    // Arrange
    const versions = versionsOf([...contracts, third]);
    const withGap = [versions[0], versions[2] as ContractVersion];

    // Act
    const result = chain(withGap, [verified(OWNER, versions[0])]);

    // Assert
    expect(result.map((entry) => entry.ready.ready)).toEqual([true, false]);
  });

  test("uses classifyVersions from src/diff when no classifier is given", () => {
    // Arrange
    const versions = versionsOf(contracts);
    const input = {
      versions: versions.map(versionFile),
      decisions: [],
      signoffs: [verified(OWNER, versions[0])],
      requiredReviewers: [OWNER],
    };

    // Act
    const result = readinessByVersion(input);

    // Assert: whatever the real classifier says, v2 gets a definite answer with a reason
    expect(result).toHaveLength(2);
    expect(result[1]?.ready.reasons.length).toBeGreaterThan(0);
  });
});
