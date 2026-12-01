import { describe, expect, test } from "vitest";
import {
  createItemIdFactory,
  defaultRandomHex4,
  isValidItemIdDate,
  ItemIdError,
} from "../../src/ids/item-id.ts";
import { DecisionId, DefectId, EscalationId, TestRunId } from "../../src/schemas/common.ts";

const fixedClock = (iso: string) => () => new Date(iso);
const fixedHex = (hex: string) => () => hex;

describe("createItemIdFactory", () => {
  test("is deterministic with a fixed clock and random source", () => {
    // Arrange
    const create = createItemIdFactory({
      now: fixedClock("2026-11-29T10:00:00Z"),
      randomHex4: fixedHex("7f3a"),
    });

    // Act
    const ids = [create("DEC"), create("DEC"), create("ESC"), create("DEF")];

    // Assert
    expect(ids).toEqual([
      "DEC-20261129-7f3a",
      "DEC-20261129-7f3a",
      "ESC-20261129-7f3a",
      "DEF-20261129-7f3a",
    ]);
  });

  test("produces IDs accepted by the matching schemas", () => {
    const create = createItemIdFactory({
      now: fixedClock("2026-01-05T00:00:00Z"),
      randomHex4: fixedHex("00af"),
    });

    expect(DecisionId.safeParse(create("DEC")).success).toBe(true);
    expect(EscalationId.safeParse(create("ESC")).success).toBe(true);
    expect(TestRunId.safeParse(create("RUN")).success).toBe(true);
    expect(DefectId.safeParse(create("DEF")).success).toBe(true);
  });

  test("takes the date in UTC, not local time", () => {
    // 23:30 UTC on Nov 29 is already Nov 30 in UTC+7.
    const create = createItemIdFactory({
      now: fixedClock("2026-11-29T23:30:00Z"),
      randomHex4: fixedHex("0001"),
    });

    expect(create("DEC")).toBe("DEC-20261129-0001");
  });

  test("IDs sort by time when compared as strings within one prefix", () => {
    // Arrange
    const at = (iso: string, hex: string) =>
      createItemIdFactory({ now: fixedClock(iso), randomHex4: fixedHex(hex) })("DEF");
    const chronological = [
      at("2025-12-31T23:59:59Z", "ffff"),
      at("2026-01-01T00:00:00Z", "0000"),
      at("2026-02-10T00:00:00Z", "a000"),
      at("2026-10-01T00:00:00Z", "0000"),
      at("2026-11-29T00:00:00Z", "1234"),
    ];

    // Act
    const sorted = [...chronological].sort();

    // Assert
    expect(sorted).toEqual(chronological);
  });

  test.each(["7F3A", "7f3", "7f3a0", "zzzz", "", " 7f3"])("rejects random output %j", (bad) => {
    // Arrange
    const create = createItemIdFactory({
      now: fixedClock("2026-11-29T00:00:00Z"),
      randomHex4: fixedHex(bad),
    });

    // Act
    const act = () => create("DEC");

    // Assert
    expect(act).toThrow(ItemIdError);
    expect(act).toThrow(/randomHex4/);
    expect(act).toThrow(expect.objectContaining({ code: "invalid-random" }) as Error);
  });

  test("rejects an invalid clock value", () => {
    const create = createItemIdFactory({
      now: () => new Date(Number.NaN),
      randomHex4: fixedHex("0000"),
    });

    expect(() => create("DEC")).toThrow(ItemIdError);
    expect(() => create("DEC")).toThrow(expect.objectContaining({ code: "invalid-date" }) as Error);
  });

  test("rejects a year that does not fit four digits", () => {
    const create = createItemIdFactory({
      now: fixedClock("+010000-01-01T00:00:00Z"),
      randomHex4: fixedHex("0000"),
    });

    expect(() => create("DEC")).toThrow(/four digits/);
  });

  test("rejects year 0000 (years start at 0001)", () => {
    // Arrange
    const create = createItemIdFactory({
      now: fixedClock("0000-06-15T00:00:00Z"),
      randomHex4: fixedHex("0000"),
    });

    // Act
    const act = () => create("DEC");

    // Assert
    expect(act).toThrow(ItemIdError);
    expect(act).toThrow(expect.objectContaining({ code: "invalid-date" }) as Error);
  });

  test("accepts year 0001", () => {
    const create = createItemIdFactory({
      now: fixedClock("0001-01-01T00:00:00Z"),
      randomHex4: fixedHex("0000"),
    });

    expect(create("DEC")).toBe("DEC-00010101-0000");
  });

  test("rejects an unknown prefix", () => {
    const create = createItemIdFactory({
      now: fixedClock("2026-11-29T00:00:00Z"),
      randomHex4: fixedHex("0000"),
    });

    expect(() => create("REQ" as "DEC")).toThrow(ItemIdError);
    expect(() => create("REQ" as "DEC")).toThrow(
      expect.objectContaining({ code: "invalid-prefix" }) as Error,
    );
  });
});

describe("defaultRandomHex4", () => {
  test("returns four lowercase hex characters", () => {
    for (let i = 0; i < 50; i += 1) {
      expect(defaultRandomHex4()).toMatch(/^[0-9a-f]{4}$/);
    }
  });
});

describe("isValidItemIdDate", () => {
  test.each([
    ["DEC-20240229-0000", true],
    ["DEC-00010101-0000", true],
    ["DEC-00000101-0000", false],
    ["DEC-00000229-0000", false],
    ["DEC-20000229-0000", true],
    ["DEC-20260228-0000", true],
    ["DEC-20260229-0000", false],
    ["DEC-19000229-0000", false],
    ["ESC-20261130-abcd", true],
    ["ESC-20261131-abcd", false],
    ["DEF-20260431-abcd", false],
    ["DEC-20261332-0000", false],
    ["DEC-20261301-0000", false],
    ["DEC-20260001-0000", false],
    ["DEC-20260100-0000", false],
    ["DEC-20261129-7F3A", false],
    ["REQ-001", false],
    ["", false],
  ])("%s → %s", (id, expected) => {
    expect(isValidItemIdDate(id)).toBe(expected);
  });
});
