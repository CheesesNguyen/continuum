import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import { parse } from "yaml";
import { describe, expect, test } from "vitest";
import { exportSchemas } from "../../src/cli/commands/schema-export.ts";
import {
  buildMergeAbortPlan,
  buildMergeFinishPlan,
  buildPublishPlan,
  buildSyncPlan,
} from "../../src/plan/git-plan.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import { SCHEMA_REGISTRY } from "../../src/schemas/registry.ts";

// SC5 / CTRT-10: every exported JSON Schema compiles under Ajv (strict) and agrees with Zod on
// every fixture that maps to a format. JSON Schema checks structure, not Readiness.

const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));

/** Fixture folder or file prefix -> registry name. Checked in order; first match wins. */
const FORMAT_BY_PATH: readonly (readonly [RegExp, string])[] = [
  [/^synthetic\/decisions\//, "Decision"],
  [/^synthetic\/escalations\//, "Escalation"],
  [/^synthetic\/defects\//, "Defect"],
  [/^synthetic\/test-specs\//, "TestSpec"],
  [/^synthetic\/signoffs\//, "SignoffRecord"],
  [/^synthetic\/state\//, "WorkflowState"],
  [/^synthetic\/review\/(invalid-)?review-state\.yaml$/, "ReviewState"],
  [/^synthetic\/review\/(invalid-)?comments\.yaml$/, "CommentLedger"],
  [/^synthetic\/versions\//, "ContractVersion"],
  [/^synthetic\/dev\/(invalid-)?plan\.yaml$/, "DevPlan"],
  [/^synthetic\/gate-findings\/(invalid-)?findings\.yaml$/, "GateFindings"],
  [/^synthetic\/test-runs\//, "TestRun"],
  [/^synthetic\/test-results\/(invalid-)?results\.yaml$/, "TestResultsInput"],
  [/^synthetic\/gate\/open-questions\/decisions\//, "Decision"],
  [/^synthetic\/gate\/.*\.yaml$/, "Contract"],
  [/^synthetic\/gate\/open-questions\/contract\.yaml$/, "Contract"],
  [/^synthetic\/(minimal-valid|incomplete-draft)\.yaml$/, "Contract"],
  [/^features\/directory-search\/(as-found|resolved)\/contract\.yaml$/, "Contract"],
  [/^features\/directory-search\/resolved\/decisions\//, "Decision"],
  [/^features\/room-booking-series\/v\d+\.contract\.yaml$/, "Contract"],
  [/^features\/(?:dev|tester)-demo\/repo\/\.continuum\/config\.yaml$/, "Config"],
  [
    /^features\/(?:dev|tester)-demo\/repo\/\.continuum\/features\/[^/]+\/contract\.yaml$/,
    "Contract",
  ],
  [/^features\/(?:dev|tester)-demo\/repo\/\.continuum\/features\/[^/]+\/decisions\//, "Decision"],
  [
    /^features\/(?:dev|tester)-demo\/repo\/\.continuum\/features\/[^/]+\/versions\//,
    "ContractVersion",
  ],
  [
    /^features\/(?:dev|tester)-demo\/repo\/\.continuum\/features\/[^/]+\/test-spec\.yaml$/,
    "TestSpec",
  ],
  [/^features\/tester-demo\/repo\/\.continuum\/features\/[^/]+\/defects\//, "Defect"],
  [/^features\/tester-demo\/repo\/\.continuum\/features\/[^/]+\/escalations\//, "Escalation"],
  [/^features\/tester-demo\/repo\/\.continuum\/features\/[^/]+\/test-runs\//, "TestRun"],
  [/^features\/tester-demo\/repo\/\.continuum\/features\/[^/]+\/state\//, "WorkflowState"],
];

/** YAML fixtures that are not a protocol format (expected results, not files a user writes). */
/** Formats no repo fixture holds: Config is built inline, GitPlan is CLI output only. */
const NO_FIXTURE_FORMATS: ReadonlySet<string> = new Set(["Config", "GitPlan"]);

const NOT_A_FORMAT: readonly string[] = [
  "features/directory-search/expected-gate.yaml",
  "features/room-booking-series/expected-classification.yaml",
];

function yamlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return yamlFiles(path);
    return entry.name.endsWith(".yaml") ? [path] : [];
  });
}

const fixtures = yamlFiles(FIXTURES).map((path) => relative(FIXTURES, path).split(sep).join("/"));
const formatOf = (path: string): string | undefined =>
  FORMAT_BY_PATH.find(([pattern]) => pattern.test(path))?.[1];

const ajv = new Ajv2020({ strict: true, allErrors: true });
const schemas = exportSchemas();
const validators = new Map(
  SCHEMA_REGISTRY.map((entry) => [entry.name, ajv.compile(schemas[entry.name] ?? {})] as const),
);
const zodByName = new Map(SCHEMA_REGISTRY.map((entry) => [entry.name, entry.schema] as const));

describe("SC5: exported JSON Schema agrees with Zod", () => {
  test.each(SCHEMA_REGISTRY.map((entry) => entry.name))("%s compiles under Ajv strict", (name) => {
    expect(validators.get(name)).toBeTypeOf("function");
  });

  test("every YAML fixture is either mapped to a format or listed as not a format", () => {
    const unmapped = fixtures.filter((path) => !NOT_A_FORMAT.includes(path) && !formatOf(path));
    expect(unmapped).toEqual([]);
  });

  test("the mapping covers every format that has fixtures", () => {
    const covered = new Set(fixtures.map(formatOf));
    for (const name of SCHEMA_REGISTRY.map((entry) => entry.name).filter(
      (n) => !NO_FIXTURE_FORMATS.has(n),
    )) {
      expect(covered.has(name), name).toBe(true);
    }
  });

  const mapped = fixtures.filter((path) => formatOf(path) !== undefined);
  test.each(mapped)("Zod and Ajv agree on %s", (path) => {
    const format = formatOf(path) ?? "";
    const data: unknown = parse(readFileSync(join(FIXTURES, path), "utf8"), { merge: false });

    const zodOk = zodByName.get(format)?.safeParse(data).success;
    const validate = validators.get(format);
    const ajvOk = validate?.(data);

    expect(ajvOk, JSON.stringify(validate?.errors)).toBe(zodOk);
  });

  test("a fixture that fails only the Readiness Gate still passes Ajv", () => {
    const path = "features/directory-search/as-found/contract.yaml";
    const data: unknown = parse(readFileSync(join(FIXTURES, path), "utf8"));

    const ok = validators.get("Contract")?.(data);

    expect(ok).toBe(true);
  });

  test("invalid fixtures are rejected by both", () => {
    const invalid = mapped.filter((path) => /\/invalid-/.test(path));
    expect(invalid.length).toBeGreaterThan(0);
    for (const path of invalid) {
      const data: unknown = parse(readFileSync(join(FIXTURES, path), "utf8"));
      expect(validators.get(formatOf(path) ?? "")?.(data), path).toBe(false);
    }
  });
});

// --- Targeted negatives (L4): one broken value at a time, built in the test from a valid
// fixture, so a schema that loosens one rule is caught even though every fixture file is whole.

type Path = readonly (string | number)[];

function readFixture(path: string): unknown {
  return parse(readFileSync(join(FIXTURES, path), "utf8"), { merge: false });
}

/** A deep copy of `base` with the value at `path` replaced; `base` is left as it was. */
function withValue(base: unknown, path: Path, value: unknown): unknown {
  const copy = structuredClone(base) as Record<string | number, unknown>;
  const parent = path
    .slice(0, -1)
    .reduce<Record<string | number, unknown>>(
      (node, key) => node[key] as Record<string | number, unknown>,
      copy,
    );
  parent[path[path.length - 1] ?? ""] = value;
  return copy;
}

interface Negative {
  readonly what: string;
  readonly path: Path;
  readonly value: unknown;
}

interface FormatCase {
  readonly format: string;
  readonly base: unknown;
  readonly negatives: readonly Negative[];
}

const extraKey: Negative = { what: "an unknown extra key", path: ["bogusKey"], value: 1 };
const CONFIG_BASE = { schemaVersion: 1, language: "en" };
/** A real sync plan: plans are output only, so no fixture file holds one. */
const GIT_PLAN_BASE: unknown = JSON.parse(JSON.stringify(buildSyncPlan("password-reset")));

/** A real publish plan for the synthetic v2 (no previous version needed for the plan's shape). */
function publishPlanFixture(): unknown {
  const version = parse(
    readFileSync(join(FIXTURES, "synthetic/versions/v2.yaml"), "utf8"),
  ) as ContractVersion;
  const plan = buildPublishPlan({
    feature: "password-reset",
    version,
    previous: undefined,
    decisions: [],
    open: { escalations: 0, defects: 0 },
    files: [".continuum/config.yaml", ".continuum/features/password-reset/contract.yaml"],
    gitDir: ".git",
  });
  return JSON.parse(JSON.stringify(plan));
}
const GIT_PLAN_PUBLISH: unknown = publishPlanFixture();

const FORMAT_CASES: readonly FormatCase[] = [
  {
    format: "Contract",
    base: readFixture("synthetic/minimal-valid.yaml"),
    negatives: [
      extraKey,
      { what: "a bad priority", path: ["requirements", 0, "priority"], value: "P9" },
      { what: "a bad Requirement ID", path: ["requirements", 0, "id"], value: "REQ-1" },
    ],
  },
  {
    format: "Decision",
    base: readFixture("synthetic/decisions/DEC-20261129-7f3a.yaml"),
    negatives: [
      extraKey,
      { what: "a bad provenance", path: ["provenance"], value: "guessed" },
      { what: "a bad Decision ID", path: ["id"], value: "DEC-1" },
      { what: "a bad feature ID", path: ["feature"], value: "Bad Feature" },
      { what: "relatesTo naming the feature header", path: ["relatesTo", 0], value: "feature" },
      {
        what: "an unknown classification item",
        path: ["classification", "items", 0],
        value: "features",
      },
    ],
  },
  {
    format: "Escalation",
    base: readFixture("synthetic/escalations/ESC-20261129-a1b2.yaml"),
    negatives: [
      extraKey,
      { what: "a bad status", path: ["status"], value: "maybe" },
      { what: "a bad Escalation ID", path: ["id"], value: "ESC-1" },
    ],
  },
  {
    format: "Defect",
    base: readFixture("synthetic/defects/DEF-20261129-c3d4.yaml"),
    negatives: [
      extraKey,
      { what: "a bad status", path: ["status"], value: "maybe" },
      { what: "a bad AC ID", path: ["acId"], value: "AC-1" },
    ],
  },
  {
    format: "TestSpec",
    base: readFixture("synthetic/test-specs/test-spec.yaml"),
    negatives: [
      extraKey,
      { what: "a bad test case kind", path: ["cases", 0, "kind"], value: "sunny" },
      { what: "a bad AC ID", path: ["cases", 0, "acs", 0], value: "AC-1" },
    ],
  },
  {
    format: "SignoffRecord",
    base: readFixture("synthetic/signoffs/business-owner--v2.yaml"),
    negatives: [
      extraKey,
      { what: "a bad verification", path: ["verification"], value: "verified" },
      { what: "a bad reviewer ID", path: ["reviewerId"], value: "Business Owner" },
    ],
  },
  {
    format: "WorkflowState",
    base: readFixture("synthetic/state/dev.yaml"),
    negatives: [
      extraKey,
      { what: "a bad role", path: ["role"], value: "Boss" },
      { what: "a bad gate outcome", path: ["gateResults", 0, "outcome"], value: "maybe" },
      { what: "a bad feature ID", path: ["feature"], value: "Bad Feature" },
    ],
  },
  {
    format: "ContractVersion",
    base: readFixture("synthetic/versions/v2.yaml"),
    negatives: [
      extraKey,
      { what: "a bad algorithm", path: ["algorithm"], value: "md5" },
      { what: "a bad Decision ID", path: ["decisions", 0, "id"], value: "DEC-1" },
    ],
  },
  {
    format: "ReviewState",
    base: readFixture("synthetic/review/review-state.yaml"),
    negatives: [
      extraKey,
      { what: "a bad page ID", path: ["pageId"], value: "page-1" },
      { what: "a page version of zero", path: ["publications", 0, "pageVersion"], value: 0 },
      { what: "a bad Jira key", path: ["jiraIssue"], value: "pay-101" },
    ],
  },
  {
    format: "CommentLedger",
    base: readFixture("synthetic/review/comments.yaml"),
    negatives: [
      extraKey,
      { what: "a bad comment ref", path: ["comments", 0, "ref"], value: "C01" },
      { what: "a bad comment kind", path: ["comments", 0, "kind"], value: "reply" },
      {
        what: "an Escalation as a resolution",
        path: ["comments", 0, "resolution"],
        value: "ESC-20261129-a1b2",
      },
    ],
  },
  {
    format: "DevPlan",
    base: readFixture("synthetic/dev/plan.yaml"),
    negatives: [
      extraKey,
      { what: "a bad phase ID", path: ["phases", 0, "id"], value: "P0" },
      { what: "a Requirement as an AC", path: ["phases", 0, "acs", 0], value: "REQ-001" },
      { what: "an unknown phase key", path: ["phases", 0, "owner"], value: "x" },
    ],
  },
  {
    format: "TestRun",
    base: readFixture("synthetic/test-runs/RUN-20261129-e5f6.yaml"),
    negatives: [
      extraKey,
      { what: "a bad TestRun ID", path: ["id"], value: "RUN-1" },
      { what: "a non-DEV target branch", path: ["target", "branch"], value: "main" },
      { what: "a short commit", path: ["target", "commit"], value: "3f2a9c1" },
      { what: "an unknown outcome", path: ["results", 0, "outcome"], value: "skipped" },
      {
        what: "a Defect ID as escalation",
        path: ["results", 1, "escalation"],
        value: "DEF-20261129-c3d4",
      },
    ],
  },
  {
    format: "Config",
    base: CONFIG_BASE,
    negatives: [
      extraKey,
      { what: "a bad language", path: ["language"], value: "fr" },
      { what: "a bad schemaVersion", path: ["schemaVersion"], value: 2 },
      { what: "an unknown Slot", path: ["slots"], value: { publish: "x" } },
      { what: "a bad Slot binding name", path: ["slots"], value: { elicit: "Bad Name" } },
      { what: "an unknown dev key", path: ["dev"], value: { skipPhaseGate: true } },
      { what: "an exempt path with ..", path: ["dev"], value: { exemptPaths: ["../x"] } },
      { what: "a bad Tester login", path: ["dev"], value: { testerTests: { testers: ["a b"] } } },
    ],
  },
  {
    format: "GitPlan",
    base: GIT_PLAN_BASE,
    negatives: [
      extraKey,
      { what: "an unknown kind", path: ["kind"], value: "deploy" },
      { what: "free text in argv", path: ["steps", 0, "argv", 1], value: "$(touch pwned)" },
      { what: "a space in argv", path: ["steps", 2, "argv", 3], value: "origin HEAD" },
      {
        what: "a helper other than the gh constant",
        path: ["steps", 0, "argv", 4],
        value: "credential.helper=!sh -c x",
      },
      { what: "a branch outside ba/", path: ["branch"], value: "main" },
      { what: "an unknown step key", path: ["steps", 0, "shell"], value: true },
    ],
  },
  {
    format: "GateFindings",
    base: readFixture("synthetic/gate-findings/findings.yaml"),
    negatives: [
      extraKey,
      { what: "a bad test result", path: ["testsPassed"], value: "maybe" },
      { what: "an Open Question cited", path: ["findings", 0, "relatesTo", 0], value: "OQ-001" },
      { what: "a finding citing nothing", path: ["findings", 0, "relatesTo"], value: [] },
      { what: "evidence with no line", path: ["findings", 0, "evidence", 0], value: "src/a.ts" },
    ],
  },
  {
    format: "TestResultsInput",
    base: readFixture("synthetic/test-results/results.yaml"),
    negatives: [
      extraKey,
      { what: "a bad case ID", path: ["results", 0, "case"], value: "TC-1" },
      { what: "a bad way of running", path: ["results", 0, "how"], value: "ai" },
      {
        what: "an unknown classification",
        path: ["results", 2, "defect", "classification"],
        value: "bug",
      },
      {
        what: "a Defect ID instead of a report",
        path: ["results", 2, "defect"],
        value: "DEF-20261129-c3d4",
      },
    ],
  },
];

const NEGATIVES = FORMAT_CASES.flatMap(({ format, base, negatives }) =>
  negatives.map((negative) => ({
    format,
    base,
    label: `${format}: ${negative.what}`,
    negative,
  })),
);

describe("SC5: targeted negatives and the Config format", () => {
  test("the cases cover every registry format", () => {
    expect(FORMAT_CASES.map((c) => c.format)).toEqual(SCHEMA_REGISTRY.map((e) => e.name));
  });

  test.each(FORMAT_CASES.map((c) => [c.format, c.base] as const))(
    "%s: the unbroken base is accepted by Zod and Ajv",
    (format, base) => {
      expect(zodByName.get(format)?.safeParse(base).success).toBe(true);
      expect(validators.get(format)?.(base)).toBe(true);
    },
  );

  test.each(NEGATIVES.map((n) => [n.label, n] as const))(
    "%s is rejected by Zod and Ajv",
    (_, n) => {
      const broken = withValue(n.base, n.negative.path, n.negative.value);

      const zodOk = zodByName.get(n.format)?.safeParse(broken).success;
      const ajvOk = validators.get(n.format)?.(broken);

      expect(zodOk).toBe(false);
      expect(ajvOk).toBe(false);
    },
  );

  test("a Config with each supported language is accepted by both", () => {
    for (const language of ["vi", "en"]) {
      const config = withValue(CONFIG_BASE, ["language"], language);
      expect(zodByName.get("Config")?.safeParse(config).success).toBe(true);
      expect(validators.get("Config")?.(config)).toBe(true);
    }
  });
});

describe("F3: classification.items accepts the feature header", () => {
  test("Zod and Ajv both accept items: [feature]", () => {
    // Arrange
    const base = readFixture("synthetic/decisions/DEC-20261129-7f3a.yaml");
    const accepted = withValue(base, ["classification", "items"], ["feature", "REQ-002.AC-01"]);

    // Act
    const zodOk = zodByName.get("Decision")?.safeParse(accepted).success;
    const ajvOk = validators.get("Decision")?.(accepted);

    // Assert
    expect(zodOk).toBe(true);
    expect(ajvOk).toBe(true);
  });
});

describe("F2: Config.slots", () => {
  test("Zod and Ajv both accept the Spec Kit binding speckit-clarify", () => {
    // Arrange
    const config = withValue(CONFIG_BASE, ["slots"], { elicit: "speckit-clarify" });

    // Act
    const zodOk = zodByName.get("Config")?.safeParse(config).success;
    const ajvOk = validators.get("Config")?.(config);

    // Assert
    expect(zodOk).toBe(true);
    expect(ajvOk).toBe(true);
  });
});

describe("F4: GitPlan merge kinds (H6)", () => {
  const finish: unknown = JSON.parse(
    JSON.stringify(
      buildMergeFinishPlan("password-reset", [
        ".continuum/config.yaml",
        ".continuum/features/password-reset/contract.yaml",
      ]),
    ),
  );
  const abort: unknown = JSON.parse(JSON.stringify(buildMergeAbortPlan("password-reset")));

  test.each([
    ["merge-finish", finish],
    ["merge-abort", abort],
  ])("a %s plan is accepted by Zod and Ajv", (_kind, plan) => {
    expect(zodByName.get("GitPlan")?.safeParse(plan).success).toBe(true);
    expect(validators.get("GitPlan")?.(plan)).toBe(true);
  });

  test.each([
    ["a staged file outside .continuum/", finish, ["files", 0], "src/x.ts"],
    ["free text in a merge-finish argv", finish, ["steps", 0, "argv", 3], "a b"],
    ["an abort argv with $(…)", abort, ["steps", 0, "argv", 2], "$(x)"],
    ["files on a merge-abort plan", abort, ["files"], []],
  ] as const)("%s is rejected by Zod and Ajv", (_what, base, path, value) => {
    const broken = withValue(base, path, value);

    expect(zodByName.get("GitPlan")?.safeParse(broken).success).toBe(false);
    expect(validators.get("GitPlan")?.(broken)).toBe(false);
  });
});

describe("F4: messageFiles are written by the CLI (security)", () => {
  test.each([
    ["written: false", ["messageFiles", "pullRequest", "written"], false],
    ["no written key", ["messageFiles", "commit", "written"], undefined],
  ] as const)("a message file with %s is rejected by Zod and Ajv", (_what, path, value) => {
    const broken = withValue(GIT_PLAN_PUBLISH, path, value);
    if (value === undefined) {
      delete (broken as { messageFiles: { commit: Record<string, unknown> } }).messageFiles.commit[
        "written"
      ];
    }

    expect(zodByName.get("GitPlan")?.safeParse(broken).success).toBe(false);
    expect(validators.get("GitPlan")?.(broken)).toBe(false);
  });
});

describe("F4: the publish plan's pr step", () => {
  const plan = (GIT_PLAN_PUBLISH as { steps: { id: string; ifFails?: string[] }[] }).steps;

  test("a real publish plan, with its pr fallback, is accepted by Zod and Ajv", () => {
    expect(zodByName.get("GitPlan")?.safeParse(GIT_PLAN_PUBLISH).success).toBe(true);
    expect(validators.get("GitPlan")?.(GIT_PLAN_PUBLISH)).toBe(true);
    expect(plan.find((s) => s.id === "pr")?.ifFails).toContain("state");
  });

  test("a comma-joined --json field list is rejected by Zod and Ajv", () => {
    const index = plan.findIndex((s) => s.id === "pr");
    const broken = withValue(GIT_PLAN_PUBLISH, ["steps", index, "ifFails", 5], "url,state");

    expect(zodByName.get("GitPlan")?.safeParse(broken).success).toBe(false);
    expect(validators.get("GitPlan")?.(broken)).toBe(false);
  });
});

describe("F4: the sync plan's branch fallback writes no .git/config (D31)", () => {
  test("its --no-track form validates under Zod and Ajv", () => {
    const steps = (GIT_PLAN_BASE as { steps: { id: string; ifFails?: string[] }[] }).steps;

    expect(steps.find((s) => s.id === "branch")?.ifFails).toEqual([
      "git",
      "switch",
      "-c",
      "ba/password-reset",
      "--no-track",
      "origin/HEAD",
    ]);
    expect(zodByName.get("GitPlan")?.safeParse(GIT_PLAN_BASE).success).toBe(true);
    expect(validators.get("GitPlan")?.(GIT_PLAN_BASE)).toBe(true);
  });
});

describe("F4: GitPlan", () => {
  test("the gh credential-helper constant is the only argv element Ajv accepts outside the class", () => {
    // Arrange
    const plan = GIT_PLAN_BASE as { steps: { argv: string[] }[] };
    const element = plan.steps[0]?.argv[4];

    // Act
    const ok = validators.get("GitPlan")?.(GIT_PLAN_BASE);

    // Assert
    expect(element).toBe("credential.helper=!gh auth git-credential");
    expect(ok).toBe(true);
  });
});
