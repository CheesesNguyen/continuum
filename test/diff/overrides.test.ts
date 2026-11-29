import { describe, expect, test } from "vitest";
import { resolveOverrides, sameTimeConflicts } from "../../src/diff/overrides.ts";
import type { Decision } from "../../src/schemas/decision.ts";

// Classification Decisions applied in time order (P1-19): latest wins, a same-time tie is reported.

const DEC_A = "DEC-20261129-aaaa";
const DEC_B = "DEC-20261129-bbbb";
const DEC_C = "DEC-20261129-cccc";
const REFS = { from: "v1", to: "v2" };

function decision(
  id: string,
  createdAt: string,
  items: string[],
  outcome: "change" | "clarification",
  refs = REFS,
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
    classification: { ...refs, items, outcome },
  };
}

describe("resolveOverrides", () => {
  test("returns the latest outcome per item with the Decision that set it", () => {
    // Arrange
    const decisions = [
      decision(DEC_B, "2026-11-30T00:00:00Z", ["MSG-001"], "change"),
      decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001", "MSG-002"], "clarification"),
    ];

    // Act
    const result = resolveOverrides(decisions, REFS);

    // Assert
    expect(Object.fromEntries(result)).toEqual({
      "MSG-001": { outcome: "change", decidedBy: DEC_B },
      "MSG-002": { outcome: "clarification", decidedBy: DEC_A },
    });
  });

  test("a same-time tie on one item gives change with no deciding Decision", () => {
    // Arrange
    const decisions = [
      decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001"], "clarification"),
      decision(DEC_B, "2026-11-29T00:00:00.000Z", ["MSG-001", "MSG-002"], "clarification"),
    ];

    // Act
    const result = resolveOverrides(decisions, REFS);

    // Assert
    expect(result.get("MSG-001")).toEqual({ outcome: "change" });
    expect(result.get("MSG-002")).toEqual({ outcome: "clarification", decidedBy: DEC_B });
  });

  test("ignores Decisions for other versions and an item listed twice by one Decision", () => {
    // Arrange
    const decisions = [
      decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001", "MSG-001"], "clarification"),
      decision(DEC_B, "2026-11-30T00:00:00Z", ["MSG-001"], "change", { from: "v2", to: "v3" }),
    ];

    // Act
    const result = resolveOverrides(decisions, REFS);

    // Assert
    expect(Object.fromEntries(result)).toEqual({
      "MSG-001": { outcome: "clarification", decidedBy: DEC_A },
    });
  });

  test("a tie stays a change even when a later Decision lists the item", () => {
    // Arrange
    const decisions = [
      decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001"], "clarification"),
      decision(DEC_B, "2026-11-29T00:00:00Z", ["MSG-001"], "change"),
      decision(DEC_C, "2026-11-30T00:00:00Z", ["MSG-001"], "clarification"),
    ];

    // Act
    const result = resolveOverrides(decisions, REFS);

    // Assert
    expect(result.get("MSG-001")).toEqual({ outcome: "change" });
  });

  test("ignores ai-inferred Decisions entirely", () => {
    // Arrange
    const decisions = [
      {
        ...decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001"], "clarification"),
        provenance: "ai-inferred" as const,
      },
    ];

    // Act
    const result = resolveOverrides(decisions, REFS);

    // Assert
    expect(result.size).toBe(0);
  });
});

describe("resolveOverrides and sameTimeConflicts agree", () => {
  test.each([
    [
      "a plain tie",
      [
        ["2026-11-29T00:00:00Z", "clarification"],
        ["2026-11-29T00:00:00Z", "change"],
      ],
    ],
    [
      "a tie followed by a later Decision",
      [
        ["2026-11-29T00:00:00Z", "clarification"],
        ["2026-11-29T00:00:00Z", "change"],
        ["2026-11-30T00:00:00Z", "clarification"],
      ],
    ],
    [
      "a later Decision followed by an even later tie",
      [
        ["2026-11-29T00:00:00Z", "clarification"],
        ["2026-11-30T00:00:00Z", "change"],
        ["2026-11-30T00:00:00Z", "clarification"],
      ],
    ],
    [
      "no tie",
      [
        ["2026-11-29T00:00:00Z", "clarification"],
        ["2026-11-30T00:00:00Z", "change"],
      ],
    ],
  ] as const)("%s", (_name, rows) => {
    // Arrange
    const ids = [DEC_A, DEC_B, DEC_C];
    const decisions = rows.map(([createdAt, outcome], i) =>
      decision(ids[i] ?? DEC_A, createdAt, ["MSG-001"], outcome),
    );

    // Act
    const override = resolveOverrides(decisions, REFS).get("MSG-001");
    const conflicts = sameTimeConflicts(decisions);

    // Assert: a conflict is reported exactly when the item is decided by no Decision
    expect(conflicts.length > 0).toBe(override?.decidedBy === undefined);
  });
});

describe("sameTimeConflicts", () => {
  test("names every Decision and item in a same-time tie, per version pair", () => {
    // Arrange
    const decisions = [
      decision(DEC_C, "2026-11-29T00:00:00Z", ["MSG-001"], "change"),
      decision(DEC_A, "2026-11-29T00:00:00.000Z", ["MSG-001", "MSG-002"], "clarification"),
      decision(DEC_B, "2026-11-29T00:00:00Z", ["MSG-001"], "change", { from: "v2", to: "v3" }),
      decision("DEC-20261129-dddd", "2026-11-29T00:00:01Z", ["MSG-002"], "change"),
    ];

    // Act
    const result = sameTimeConflicts(decisions);

    // Assert
    expect(result).toEqual([
      { from: "v1", to: "v2", itemId: "MSG-001", decisionIds: [DEC_A, DEC_C] },
    ]);
  });

  test("ai-inferred Decisions never tie", () => {
    // Arrange
    const decisions = [
      decision(DEC_A, "2026-11-29T00:00:00Z", ["MSG-001"], "clarification"),
      {
        ...decision(DEC_B, "2026-11-29T00:00:00Z", ["MSG-001"], "change"),
        provenance: "ai-inferred" as const,
      },
    ];

    // Act
    const result = sameTimeConflicts(decisions);

    // Assert
    expect(result).toEqual([]);
  });

  test("no classification Decisions → no conflicts", () => {
    // Act
    const result = sameTimeConflicts([]);

    // Assert
    expect(result).toEqual([]);
  });
});
