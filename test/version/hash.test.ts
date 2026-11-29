import { describe, expect, test } from "vitest";
import { contentHash } from "../../src/version/hash.ts";

const HASH_PATTERN = /^sha256:[0-9a-f]{64}$/;
const NGUYEN_NFC = "Nguyễn";
const NGUYEN_NFD = "Nguyễn";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

const base = {
  feature: { id: "directory-search", title: `Tìm ${NGUYEN_NFC}` },
  acceptanceCriteria: [
    { id: "AC-001", pattern: "event", response: "show results\n\nsorted by name" },
    { id: "AC-002", pattern: "ubiquitous", response: "log the query" },
  ],
  ready: true,
};

describe("contentHash — format", () => {
  test("returns sha256: followed by 64 lowercase hex characters", () => {
    expect(contentHash(base)).toMatch(HASH_PATTERN);
  });
});

describe("contentHash — stable across formatting", () => {
  test("ignores object key order", () => {
    const reordered = {
      ready: true,
      acceptanceCriteria: base.acceptanceCriteria.map((ac) => ({
        response: ac.response,
        pattern: ac.pattern,
        id: ac.id,
      })),
      feature: { title: base.feature.title, id: base.feature.id },
    };

    expect(contentHash(reordered)).toBe(contentHash(base));
  });

  test("ignores NFC vs NFD Vietnamese text", () => {
    expect(contentHash({ name: NGUYEN_NFD })).toBe(contentHash({ name: NGUYEN_NFC }));
  });

  test("ignores CRLF vs LF line endings", () => {
    expect(contentHash({ t: "a\r\nb\r\n" })).toBe(contentHash({ t: "a\nb\n" }));
  });

  test("ignores trailing spaces", () => {
    expect(contentHash({ t: "a   \nb \t" })).toBe(contentHash({ t: "a\nb" }));
  });

  test("ignores leading and trailing blank lines", () => {
    expect(contentHash({ t: "\n\na\n\n" })).toBe(contentHash({ t: "a" }));
  });

  test("treats -0 the same as 0", () => {
    expect(contentHash({ n: -0 })).toBe(contentHash({ n: 0 }));
  });
});

describe("contentHash — changes with meaning", () => {
  test("changes when one character of a string changes", () => {
    expect(contentHash({ t: "Nguyen" })).not.toBe(contentHash({ t: "Nguyem" }));
  });

  test("changes when array order changes", () => {
    expect(contentHash({ l: [1, 2] })).not.toBe(contentHash({ l: [2, 1] }));
  });

  test("changes when a key is added", () => {
    expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 1, b: null }));
  });

  test("distinguishes true from the string 'true'", () => {
    expect(contentHash({ v: true })).not.toBe(contentHash({ v: "true" }));
  });

  test("changes when an interior blank line is removed", () => {
    expect(contentHash({ t: "a\n\nb" })).not.toBe(contentHash({ t: "a\nb" }));
  });
});

describe("contentHash — purity", () => {
  test("does not mutate a deep-frozen input", () => {
    // Arrange
    const input = deepFreeze({
      b: [{ z: `x${NGUYEN_NFD}  \r\n` }],
      a: -0,
      [NGUYEN_NFD]: undefined,
    });
    const snapshot = JSON.stringify(input);

    // Act
    const hash = contentHash(input);

    // Assert
    expect(hash).toMatch(HASH_PATTERN);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  test("propagates canonicalisation errors", () => {
    expect(() => contentHash({ n: Number.NaN })).toThrow(/non-finite/);
  });
});

describe("contentHash — golden value", () => {
  // Guards against algorithm drift. Changing this value means c14n-v1 output changed:
  // that requires a new CANONICAL_ALGORITHM id (e.g. c14n-v2), never an edit here,
  // because recorded Contract Version hashes would otherwise stop verifying.
  test("matches the recorded hash for a fixed fixture", () => {
    const fixture = {
      version: 1,
      feature: { title: "Danh bạ\u00A0\r\n", id: "directory-search" },
      acceptanceCriteria: [
        { response: "  Hiển thị kết quả \u00A0\n\n  theo tên\u2028", id: "AC-001" },
      ],
      flags: [true, false, null, -0, 2.5],
      note: "a\u2029b",
    };

    expect(contentHash(fixture)).toBe(
      "sha256:a4bfc1f376a22bb2c1af6e674e5c3e44e2e77fb4e98b5a0a7cfe56f991aed777",
    );
  });
});
