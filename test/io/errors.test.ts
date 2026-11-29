import { describe, expect, test } from "vitest";
import { formatLocatedError, sortLocatedErrors, type LocatedError } from "../../src/io/errors.ts";

const base: LocatedError = {
  file: "contract.yaml",
  line: 3,
  column: 5,
  path: "requirements[0].id",
  message: "Invalid input",
  code: "schema",
};

describe("formatLocatedError", () => {
  test("prints file:line:col, then the item path and the message", () => {
    // Arrange
    const error = base;

    // Act
    const line = formatLocatedError(error);

    // Assert
    expect(line).toBe("contract.yaml:3:5 requirements[0].id: Invalid input");
  });

  test("omits the path prefix for a document-level error", () => {
    const error: LocatedError = { ...base, path: "", message: "bad document" };

    expect(formatLocatedError(error)).toBe("contract.yaml:3:5 bad document");
  });
});

describe("sortLocatedErrors", () => {
  test("orders by line, then column, then path, without mutating the input", () => {
    // Arrange
    const errors: readonly LocatedError[] = [
      { ...base, line: 9, column: 1, path: "a" },
      { ...base, line: 2, column: 7, path: "b" },
      { ...base, line: 2, column: 7, path: "a" },
      { ...base, line: 2, column: 3, path: "z" },
    ];
    const snapshot = JSON.stringify(errors);

    // Act
    const sorted = sortLocatedErrors(errors);

    // Assert
    expect(sorted.map((e) => `${String(e.line)}:${String(e.column)}:${e.path}`)).toEqual([
      "2:3:z",
      "2:7:a",
      "2:7:b",
      "9:1:a",
    ]);
    expect(JSON.stringify(errors)).toBe(snapshot);
  });

  test("breaks remaining ties by message so the order never depends on input order", () => {
    const first: LocatedError = { ...base, message: "a message" };
    const second: LocatedError = { ...base, message: "b message" };

    expect(sortLocatedErrors([second, first])).toEqual([first, second]);
    expect(sortLocatedErrors([first, second])).toEqual([first, second]);
  });
});
