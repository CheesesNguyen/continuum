import { describe, expect, test } from "vitest";
import { z } from "zod";
import { SCHEMA_REGISTRY } from "../../src/schemas/registry.ts";

/** Each format and the file it describes, relative to `.continuum/` or the feature folder. */
const EXPECTED_LOCATIONS = [
  ["Contract", "contract.yaml"],
  ["Decision", "decisions/DEC-*.yaml"],
  ["Escalation", "escalations/ESC-*.yaml"],
  ["Defect", "defects/DEF-*.yaml"],
  ["TestSpec", "test-spec.yaml"],
  ["SignoffRecord", "signoffs/<reviewerId>--v<N>.yaml"],
  ["WorkflowState", "state/<role>.yaml"],
  ["ContractVersion", "versions/v<N>.yaml"],
  ["ReviewState", "state/review.yaml"],
  ["CommentLedger", "review/comments.yaml"],
  ["DevPlan", "dev/plan.yaml"],
  ["TestRun", "test-runs/RUN-*.yaml"],
  ["Config", ".continuum/config.yaml"],
  [
    "GitPlan",
    "publish and sync plans the CLI emits for the BA Workflow Skill to run; never stored",
  ],
  ["GateFindings", "gate record input"],
  ["TestResultsInput", "tester results input"],
] as const;

const EXPECTED_NAMES = EXPECTED_LOCATIONS.map(([name]) => name);

describe("schema registry", () => {
  test("lists every top-level format in a stable order", () => {
    expect(SCHEMA_REGISTRY.map((entry) => entry.name)).toEqual(EXPECTED_NAMES);
  });

  test("names are unique", () => {
    // Arrange
    const names = SCHEMA_REGISTRY.map((entry) => entry.name);

    // Assert
    expect(new Set(names).size).toBe(names.length);
  });

  test("descriptions are unique", () => {
    // Arrange
    const descriptions = SCHEMA_REGISTRY.map((entry) => entry.description);

    // Assert
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });

  test.each(EXPECTED_LOCATIONS)(
    "%s's description starts with its file location (or purpose) %s",
    (name, location) => {
      // Act
      const entry = SCHEMA_REGISTRY.find((candidate) => candidate.name === name);

      // Assert
      expect(entry?.description.startsWith(location)).toBe(true);
    },
  );

  test.each(SCHEMA_REGISTRY.map((entry) => [entry.name, entry] as const))(
    "%s exports to a closed Draft 2020-12 JSON Schema",
    (_name, entry) => {
      // Act
      const jsonSchema = z.toJSONSchema(entry.schema);

      // Assert
      expect(jsonSchema.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
      // A discriminated union (GitPlan) exports as oneOf; each branch must be closed.
      const branches = (jsonSchema.oneOf as { additionalProperties?: unknown }[] | undefined) ?? [
        jsonSchema,
      ];
      expect(branches.map((branch) => branch.additionalProperties)).toEqual(
        branches.map(() => false),
      );
    },
  );

  test("the list and its entries are frozen", () => {
    expect(Object.isFrozen(SCHEMA_REGISTRY)).toBe(true);
    expect(SCHEMA_REGISTRY.every((entry) => Object.isFrozen(entry))).toBe(true);
  });
});
