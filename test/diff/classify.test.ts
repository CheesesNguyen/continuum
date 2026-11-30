import { describe, expect, test } from "vitest";
import { classifyVersions } from "../../src/diff/classify.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import type { AcceptanceCriterion } from "../../src/schemas/ears.ts";
import type { Field } from "../../src/schemas/field.ts";
import type { Message } from "../../src/schemas/message.ts";

// Default Change/Clarification table (P1-18) and classification Decisions (P1-19), CTRT-08.

type Requirement = Contract["requirements"][number];
type OpenQuestion = Contract["openQuestions"][number];
type Support = Contract["supportingMaterial"][number];

const AC: AcceptanceCriterion = {
  id: "REQ-001.AC-01",
  pattern: "event",
  trigger: "the user submits an email",
  response: "send MSG-001",
  messages: ["MSG-001"],
  provenance: "ai-inferred",
};
const FIELD: Field = { id: "REQ-001.FLD-01", name: "Email", type: "email", provenance: "stated" };
const REQUIREMENT: Requirement = {
  id: "REQ-001",
  kind: "story",
  story: { who: "a user", what: "reset a password", why: "regain access" },
  title: "Reset",
  priority: "P1",
  independentTest: "Reset and sign in",
  provenance: "ai-inferred",
  fields: [FIELD],
  acceptanceCriteria: [AC],
};
const MESSAGE: Message = { id: "MSG-001", kind: "error", text: "Unknown", provenance: "stated" };
const SUPPORT: Support = { id: "SUP-001", kind: "link", title: "Mockups", ref: "https://a" };
const QUESTION: OpenQuestion = { id: "OQ-001", kind: "question", question: "How long?" };

const base: Contract = {
  schemaVersion: 1,
  feature: { id: "alpha", title: "Alpha", summary: "About alpha" },
  requirements: [REQUIREMENT],
  messages: [MESSAGE],
  supportingMaterial: [SUPPORT],
  openQuestions: [QUESTION],
};

const REFS = { from: "v1", to: "v2" };
const DEC_A = "DEC-20261129-aaaa";
const DEC_B = "DEC-20261129-bbbb";
const DEC_C = "DEC-20261129-cccc";

function decision(
  id: string,
  createdAt: string,
  classification: Decision["classification"],
): Decision {
  return {
    schemaVersion: 1,
    id,
    feature: "alpha",
    what: "w",
    raisedBy: "BA",
    decidedBy: "BA",
    why: "y",
    createdAt,
    provenance: "stated",
    ...(classification === undefined ? {} : { classification }),
  };
}

function withRequirement(patch: Partial<Requirement>): Contract {
  return { ...base, requirements: [{ ...REQUIREMENT, ...patch }] };
}

const outcomes = (from: Contract, to: Contract, decisions: readonly Decision[] = []) =>
  classifyVersions(from, to, decisions, REFS).items.map((i) => [i.itemId, i.outcome]);

describe("classifyVersions — Clarification allowlist", () => {
  test.each<[string, Contract, string]>([
    ["Requirement priority", withRequirement({ priority: "P2" }), "REQ-001"],
    ["Requirement independentTest", withRequirement({ independentTest: "Other" }), "REQ-001"],
    [
      "Requirement priority and independentTest together",
      withRequirement({ priority: "P3", independentTest: "Other" }),
      "REQ-001",
    ],
    [
      "Requirement provenance ai-inferred → confirmed",
      withRequirement({ provenance: "confirmed" }),
      "REQ-001",
    ],
    [
      "AC provenance ai-inferred → confirmed",
      withRequirement({ acceptanceCriteria: [{ ...AC, provenance: "confirmed" }] }),
      AC.id,
    ],
    [
      "Supporting material modified",
      { ...base, supportingMaterial: [{ ...SUPPORT, ref: "https://b", note: "new" }] },
      "SUP-001",
    ],
    [
      "Supporting material added",
      { ...base, supportingMaterial: [SUPPORT, { id: "SUP-002", kind: "note", title: "n" }] },
      "SUP-002",
    ],
    ["Supporting material removed", { ...base, supportingMaterial: [] }, "SUP-001"],
    [
      "Open Question added",
      { ...base, openQuestions: [QUESTION, { id: "OQ-002", kind: "question", question: "q" }] },
      "OQ-002",
    ],
    [
      "Open Question resolved",
      { ...base, openQuestions: [{ ...QUESTION, resolvedBy: DEC_A }] },
      "OQ-001",
    ],
    ["feature title", { ...base, feature: { ...base.feature, title: "Alpha 2" } }, "feature"],
  ])("%s → clarification", (_name, to, itemId) => {
    // Act
    const result = classifyVersions(base, to, [], REFS);

    // Assert
    expect(result.items.map((i) => [i.itemId, i.outcome])).toEqual([[itemId, "clarification"]]);
    expect(result.overall).toBe("clarification");
  });
});

describe("classifyVersions — Change by default", () => {
  test.each<[string, Contract, string]>([
    ["AC response", withRequirement({ acceptanceCriteria: [{ ...AC, response: "x" }] }), AC.id],
    ["AC pattern", withRequirement({ acceptanceCriteria: [{ ...AC, pattern: "state" }] }), AC.id],
    ["AC messages", withRequirement({ acceptanceCriteria: [{ ...AC, messages: [] }] }), AC.id],
    [
      "AC confirmed together with a text edit",
      withRequirement({ acceptanceCriteria: [{ ...AC, provenance: "confirmed", trigger: "t" }] }),
      AC.id,
    ],
    [
      "AC provenance ai-inferred → stated",
      withRequirement({ acceptanceCriteria: [{ ...AC, provenance: "stated" }] }),
      AC.id,
    ],
    [
      "Requirement confirmed together with an allowlisted priority edit (strict: confirmation must be the only change)",
      withRequirement({ priority: "P2", provenance: "confirmed" }),
      "REQ-001",
    ],
    [
      "Requirement confirmed together with an allowlisted independentTest edit",
      withRequirement({ independentTest: "Other", provenance: "confirmed" }),
      "REQ-001",
    ],
    [
      "AC added",
      withRequirement({
        acceptanceCriteria: [
          AC,
          { id: "REQ-001.AC-02", pattern: "ubiquitous", provenance: "stated" },
        ],
      }),
      "REQ-001.AC-02",
    ],
    ["Field type", withRequirement({ fields: [{ ...FIELD, type: "text" }] }), FIELD.id],
    ["Field limits", withRequirement({ fields: [{ ...FIELD, limits: "none" }] }), FIELD.id],
    ["Field removed", withRequirement({ fields: [] }), FIELD.id],
    ["Message text", { ...base, messages: [{ ...MESSAGE, text: "Other" }] }, "MSG-001"],
    ["Message removed", { ...base, messages: [] }, "MSG-001"],
    ["Requirement kind", withRequirement({ kind: "constraint" }), "REQ-001"],
    ["Requirement story", withRequirement({ story: { who: "an admin" } }), "REQ-001"],
    ["Requirement title", withRequirement({ title: "Other" }), "REQ-001"],
    [
      "Requirement provenance ai-inferred → stated",
      withRequirement({ provenance: "stated" }),
      "REQ-001",
    ],
    ["feature summary", { ...base, feature: { ...base.feature, summary: "Else" } }, "feature"],
    ["Open Question removed", { ...base, openQuestions: [] }, "OQ-001"],
    [
      "Open Question reworded",
      { ...base, openQuestions: [{ ...QUESTION, question: "How long, exactly?" }] },
      "OQ-001",
    ],
    ["Open Question reopened", { ...base, openQuestions: [QUESTION] }, "OQ-001"],
  ])("%s → change", (name, to, itemId) => {
    // Arrange: "reopened" starts from a resolved question
    const from =
      name === "Open Question reopened"
        ? { ...base, openQuestions: [{ ...QUESTION, resolvedBy: DEC_A }] }
        : base;

    // Act
    const result = classifyVersions(from, to, [], REFS);

    // Assert
    expect(result.items.map((i) => [i.itemId, i.outcome])).toContainEqual([itemId, "change"]);
    expect(result.overall).toBe("change");
  });

  test("provenance stated → confirmed is not the allowlisted confirmation", () => {
    // Arrange
    const from = withRequirement({ provenance: "stated" });

    // Act
    const result = outcomes(from, withRequirement({ provenance: "confirmed" }));

    // Assert
    expect(result).toEqual([["REQ-001", "change"]]);
  });

  test("a Requirement removed is a change, and so are its ACs and Fields", () => {
    // Act
    const result = outcomes(base, { ...base, requirements: [] });

    // Assert
    expect(result).toEqual([
      ["REQ-001", "change"],
      ["REQ-001.AC-01", "change"],
      ["REQ-001.FLD-01", "change"],
    ]);
  });
});

describe("classifyVersions — result shape", () => {
  test("no differences → no items and overall none", () => {
    // Act
    const result = classifyVersions(base, structuredClone(base), [], REFS);

    // Assert
    expect(result).toEqual({ items: [], overall: "none" });
  });

  test("one change among clarifications makes overall change", () => {
    // Arrange
    const to = { ...withRequirement({ priority: "P2" }), messages: [{ ...MESSAGE, text: "x" }] };

    // Act
    const result = classifyVersions(base, to, [], REFS);

    // Assert
    expect(result).toEqual({
      items: [
        { itemId: "MSG-001", change: "modified", aspects: ["text"], outcome: "change" },
        { itemId: "REQ-001", change: "modified", aspects: ["priority"], outcome: "clarification" },
      ],
      overall: "change",
    });
  });
});

describe("classifyVersions — classification Decisions", () => {
  const edited: Contract = { ...base, messages: [{ ...MESSAGE, text: "Unknown address" }] };
  const downgrade = (id: string, createdAt: string, items = ["MSG-001"]) =>
    decision(id, createdAt, { ...REFS, items, outcome: "clarification" });
  const escalate = (id: string, createdAt: string, items = ["MSG-001"]) =>
    decision(id, createdAt, { ...REFS, items, outcome: "change" });

  test("one Decision downgrades a Change to a Clarification and is named", () => {
    // Act
    const result = classifyVersions(base, edited, [downgrade(DEC_A, "2026-11-29T10:00:00Z")], REFS);

    // Assert
    expect(result.items).toEqual([
      {
        itemId: "MSG-001",
        change: "modified",
        aspects: ["text"],
        outcome: "clarification",
        decidedBy: DEC_A,
      },
    ]);
    expect(result.overall).toBe("clarification");
  });

  test("a Decision can escalate a default Clarification to a Change", () => {
    // Arrange
    const to = withRequirement({ priority: "P3" });

    // Act
    const result = classifyVersions(
      base,
      to,
      [escalate(DEC_A, "2026-11-29T10:00:00Z", ["REQ-001"])],
      REFS,
    );

    // Assert
    expect(result.items.map((i) => [i.outcome, i.decidedBy])).toEqual([["change", DEC_A]]);
  });

  test("a reviewer's later escalation beats the BA's earlier downgrade, whatever the IDs", () => {
    // Arrange: the escalation has the smaller ID but the later time
    const decisions = [
      downgrade(DEC_C, "2026-11-29T10:00:00Z"),
      escalate(DEC_A, "2026-11-30T09:00:00Z"),
    ];

    // Act
    const [item] = classifyVersions(base, edited, decisions, REFS).items;

    // Assert
    expect([item?.outcome, item?.decidedBy]).toEqual(["change", DEC_A]);
  });

  test("a later downgrade beats an earlier escalation", () => {
    // Arrange
    const decisions = [
      downgrade(DEC_B, "2026-11-30T09:00:00.500Z"),
      escalate(DEC_A, "2026-11-30T09:00:00Z"),
    ];

    // Act
    const [item] = classifyVersions(base, edited, decisions, REFS).items;

    // Assert
    expect([item?.outcome, item?.decidedBy]).toEqual(["clarification", DEC_B]);
  });

  test("two Decisions at the same time for one item → change, decided by neither", () => {
    // Arrange: same instant written two ways
    const decisions = [
      downgrade(DEC_A, "2026-11-29T10:00:00Z"),
      downgrade(DEC_B, "2026-11-29T10:00:00.000Z"),
    ];

    // Act
    const [item] = classifyVersions(base, edited, decisions, REFS).items;

    // Assert
    expect(item?.outcome).toBe("change");
    expect(item?.decidedBy).toBeUndefined();
  });

  test("a later Decision does not settle a same-time tie: the item stays a change", () => {
    // Arrange: a tie is an error until one of the tied Decisions gets another createdAt
    const decisions = [
      downgrade(DEC_A, "2026-11-29T10:00:00Z"),
      escalate(DEC_B, "2026-11-29T10:00:00Z"),
      downgrade(DEC_C, "2026-11-29T11:00:00Z"),
    ];

    // Act
    const [item] = classifyVersions(base, edited, decisions, REFS).items;

    // Assert
    expect([item?.outcome, item?.decidedBy]).toEqual(["change", undefined]);
  });

  test.each([
    ["an ai-inferred downgrade", "clarification", "change"],
    ["an ai-inferred escalation", "change", "clarification"],
  ] as const)("%s has no effect until the BA confirms it", (_name, outcome, expected) => {
    // Arrange: a priority edit (default clarification) and a text edit (default change)
    const to = { ...withRequirement({ priority: "P3" }), messages: edited.messages };
    const item = outcome === "clarification" ? "MSG-001" : "REQ-001";
    const aiInferred: Decision = {
      ...decision(DEC_A, "2026-11-29T10:00:00Z", { ...REFS, items: [item], outcome }),
      provenance: "ai-inferred",
    };

    // Act
    const result = classifyVersions(base, to, [aiInferred], REFS);

    // Assert
    const classified = result.items.find((i) => i.itemId === item);
    expect([classified?.outcome, classified?.decidedBy]).toEqual([expected, undefined]);
  });

  test("PROBE: an ai-inferred downgrade of a real AC Change leaves overall change", () => {
    // Arrange: v2 edits an AC response; an agent wrote a clarification Decision dated far ahead
    const v2 = withRequirement({ acceptanceCriteria: [{ ...AC, response: "send it twice" }] });
    const forged: Decision = {
      ...decision("DEC-20990101-0001", "2099-01-01T00:00:00Z", {
        ...REFS,
        items: [AC.id],
        outcome: "clarification",
      }),
      decidedBy: "agent",
      provenance: "ai-inferred",
    };

    // Act
    const result = classifyVersions(base, v2, [forged], REFS);

    // Assert
    expect(result.overall).toBe("change");
    expect(result.items).toEqual([
      { itemId: AC.id, change: "modified", aspects: ["response"], outcome: "change" },
    ]);
  });

  test("an ai-inferred Decision neither wins nor ties with a confirmed one", () => {
    // Arrange
    const decisions = [
      downgrade(DEC_A, "2026-11-29T10:00:00Z"),
      { ...escalate(DEC_B, "2026-11-29T10:00:00Z"), provenance: "ai-inferred" as const },
      { ...escalate(DEC_C, "2026-11-30T10:00:00Z"), provenance: "ai-inferred" as const },
    ];

    // Act
    const [item] = classifyVersions(base, edited, decisions, REFS).items;

    // Assert
    expect([item?.outcome, item?.decidedBy]).toEqual(["clarification", DEC_A]);
  });

  test.each([
    ["other versions", { from: "v2", to: "v3" }],
    ["the reverse direction", { from: "v2", to: "v1" }],
  ])("a Decision for %s is ignored", (_name, versions) => {
    // Arrange
    const other = decision(DEC_A, "2026-11-29T10:00:00Z", {
      ...versions,
      items: ["MSG-001"],
      outcome: "clarification",
    });

    // Act
    const result = classifyVersions(base, edited, [other], REFS);

    // Assert
    expect(result.items.map((i) => [i.outcome, i.decidedBy])).toEqual([["change", undefined]]);
  });

  test("a Decision without classification, or naming an item not in the diff, changes nothing", () => {
    // Arrange
    const decisions = [
      decision(DEC_A, "2026-11-29T10:00:00Z", undefined),
      downgrade(DEC_B, "2026-11-29T10:00:00Z", ["REQ-001"]),
    ];

    // Act
    const result = classifyVersions(base, edited, decisions, REFS);

    // Assert
    expect(result.items.map((i) => [i.itemId, i.outcome])).toEqual([["MSG-001", "change"]]);
  });

  test("never mutates the Decision list it is given", () => {
    // Arrange
    const decisions = Object.freeze([
      escalate(DEC_A, "2026-11-30T09:00:00Z"),
      downgrade(DEC_B, "2026-11-29T09:00:00Z"),
    ]);

    // Act
    classifyVersions(base, edited, decisions, REFS);

    // Assert
    expect(decisions.map((d) => d.id)).toEqual([DEC_A, DEC_B]);
  });
});

describe("classifyVersions — Decisions naming the feature header (F3)", () => {
  const withHeader = (patch: Partial<Contract["feature"]>): Contract => ({
    ...base,
    feature: { ...base.feature, ...patch },
  });
  const headerDecision = (
    outcome: "change" | "clarification",
    id = DEC_A,
    provenance: Decision["provenance"] = "stated",
  ): Decision => ({
    ...decision(id, "2026-11-29T10:00:00Z", { ...REFS, items: ["feature"], outcome }),
    provenance,
  });

  test("a downgrade of a summary edit makes the header a Clarification", () => {
    // Arrange
    const to = withHeader({ summary: "Else" });

    // Act
    const result = outcomes(base, to, [headerDecision("clarification")]);

    // Assert
    expect(result).toEqual([["feature", "clarification"]]);
  });

  test("an escalation of a title edit makes the header a Change", () => {
    const to = withHeader({ title: "Alpha 2" });

    const result = outcomes(base, to, [headerDecision("change")]);

    expect(result).toEqual([["feature", "change"]]);
  });

  test("an ai-inferred Decision on the header never applies", () => {
    const to = withHeader({ summary: "Else" });

    const result = outcomes(base, to, [headerDecision("clarification", DEC_A, "ai-inferred")]);

    expect(result).toEqual([["feature", "change"]]);
  });

  test("the latest of two header Decisions wins", () => {
    const to = withHeader({ summary: "Else" });
    const earlier = headerDecision("clarification", DEC_A);
    const later = {
      ...headerDecision("change", DEC_B),
      createdAt: "2026-11-29T11:00:00Z",
    };

    const result = outcomes(base, to, [later, earlier]);

    expect(result).toEqual([["feature", "change"]]);
  });
});
