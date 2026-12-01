import { chmod, mkdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { loadRepo } from "../../src/io/repo.ts";
import { findRepoRoot } from "../../src/io/repo-root.ts";
import {
  CONFIG_YAML,
  copySyntheticFeature,
  minimalContractYaml,
  SYNTHETIC_FEATURE,
  tempRepos,
  writeRepoFiles,
} from "../helpers/temp-repo.ts";

const SYNTHETIC_DIR = fileURLToPath(new URL("../fixtures/synthetic/", import.meta.url));

const repos = tempRepos();
afterEach(repos.cleanup);

const FEATURE_A = ".continuum/features/alpha";
const DECISION = [
  "schemaVersion: 1",
  "id: DEC-20261129-aaaa",
  "feature: alpha",
  "what: Use email",
  "raisedBy: BA",
  "decidedBy: PO",
  "why: Simple",
  "createdAt: 2026-11-29T10:00:00Z",
  "provenance: stated",
  "",
].join("\n");

const ioError = (code: string) => Object.assign(new Error(`${code}: simulated`), { code });

function alphaRepo(extra: Record<string, string> = {}) {
  return repos.create({
    ".continuum/config.yaml": CONFIG_YAML,
    [`${FEATURE_A}/contract.yaml`]: minimalContractYaml("alpha"),
    ...extra,
  });
}

describe("findRepoRoot", () => {
  test("rethrows an unexpected error instead of treating the folder as absent", async () => {
    // Arrange: a path through a file is ENOTDIR (absent); one longer than PATH_MAX is not
    const root = await repos.create({ "README.md": "x" });
    const tooLong = join(root, "a".repeat(5000));

    // Act / Assert
    await expect(findRepoRoot(tooLong)).rejects.toThrow(/ENAMETOOLONG/);
  });

  test("walks up from a subdirectory to the directory holding .continuum/", async () => {
    // Arrange
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });
    const nested = join(root, "src", "deep");
    await mkdir(nested, { recursive: true });

    // Act
    const found = await findRepoRoot(nested);

    // Assert
    expect(found).toEqual({ kind: "found", root });
  });

  test("finds nothing when no parent holds .continuum/ or .git", async () => {
    const root = await repos.create({ "README.md": "x" });

    const found = await findRepoRoot(root);

    expect(found).toEqual({ kind: "none" });
  });

  test("reports a .continuum that is a file, not a directory", async () => {
    const root = await repos.create({ ".continuum": "not a dir" });

    const found = await findRepoRoot(join(root));

    expect(found).toEqual({ kind: "not-a-directory", root });
  });

  test("never crosses the nearest git repository boundary", async () => {
    // Arrange: outer repo is initialised; inner is its own git repo (a .git file, as in a worktree).
    const outer = await repos.create({
      ".git/HEAD": "ref: refs/heads/main\n",
      ".continuum/config.yaml": CONFIG_YAML,
      "inner/.git": "gitdir: ../.git/worktrees/inner\n",
      "inner/src/x.ts": "",
    });

    // Act
    const found = await findRepoRoot(join(outer, "inner", "src"));

    // Assert
    expect(found).toEqual({ kind: "none", gitRoot: join(outer, "inner") });
  });

  test("finds .continuum/ next to .git", async () => {
    const root = await repos.create({ ".git/HEAD": "x", ".continuum/config.yaml": CONFIG_YAML });

    const found = await findRepoRoot(join(root, ".continuum"));

    expect(found).toEqual({ kind: "found", root });
  });
});

describe("loadRepo", () => {
  test("loads config, every feature in name order, its contract and decisions", async () => {
    // Arrange
    const root = await alphaRepo({
      ".continuum/features/beta/contract.yaml": minimalContractYaml("beta"),
      [`${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`]: DECISION,
    });

    // Act
    const repo = await loadRepo(root);

    // Assert
    expect(repo.errors).toEqual([]);
    expect(repo.config?.value).toEqual({ schemaVersion: 1, language: "vi" });
    expect(repo.features.map((f) => [f.id, f.dir])).toEqual([
      ["alpha", FEATURE_A],
      ["beta", ".continuum/features/beta"],
    ]);
    const [alpha, beta] = repo.features;
    expect(alpha?.errors).toEqual([]);
    expect(alpha?.failed).toEqual(new Set());
    expect(alpha?.contract?.file).toBe(`${FEATURE_A}/contract.yaml`);
    expect(alpha?.decisions.map((d) => d.file)).toEqual([
      `${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`,
    ]);
    expect(beta?.decisions).toEqual([]);
    expect(beta?.testSpec).toBeUndefined();
  });

  test("loads every per-feature format: escalations, defects, signoffs, state and test-spec.yaml", async () => {
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });
    await copySyntheticFeature(root);
    const dir = `.continuum/features/${SYNTHETIC_FEATURE}`;

    const repo = await loadRepo(root);

    const [feature] = repo.features;
    expect(feature?.errors).toEqual([]);
    expect(feature?.decisions.map((f) => f.file)).toEqual([
      `${dir}/decisions/DEC-20261129-7f3a.yaml`,
    ]);
    expect(feature?.escalations.map((f) => f.value.id)).toEqual(["ESC-20261129-a1b2"]);
    expect(feature?.defects.map((f) => f.value.id)).toEqual(["DEF-20261129-c3d4"]);
    expect(feature?.signoffs.map((f) => f.file)).toEqual([
      `${dir}/signoffs/business-owner--v2.yaml`,
    ]);
    expect(feature?.states.map((f) => f.value.role)).toEqual(["DEV"]);
    expect(feature?.testSpec?.file).toBe(`${dir}/test-spec.yaml`);
  });

  test("loads versions/v*.yaml as Contract Versions, sorted by file name", async () => {
    // Arrange
    const v2 = await readFile(join(SYNTHETIC_DIR, "versions", "v2.yaml"), "utf8");
    const root = await alphaRepo({
      [`${FEATURE_A}/versions/v2.yaml`]: v2,
      [`${FEATURE_A}/versions/v10.yaml`]: v2.replace("version: v2", "version: v10"),
    });

    // Act
    const repo = await loadRepo(root);

    // Assert
    const [feature] = repo.features;
    expect(feature?.errors).toEqual([]);
    expect(feature?.versions.map((f) => [f.file, f.value.version])).toEqual([
      [`${FEATURE_A}/versions/v10.yaml`, "v10"],
      [`${FEATURE_A}/versions/v2.yaml`, "v2"],
    ]);
    expect(feature?.versions[0]?.locate(["contentHash"]).line).toBe(6);
  });

  test("the synthetic feature comes with a computed v1 and v2", async () => {
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });
    await copySyntheticFeature(root);

    const repo = await loadRepo(root);

    const [feature] = repo.features;
    expect(feature?.errors).toEqual([]);
    expect(feature?.versions.map((f) => f.value.version)).toEqual(["v1", "v2"]);
    expect(feature?.signoffs[0]?.value.contentHash).toBe(feature?.versions[1]?.value.contentHash);
  });

  test("reports a version file that is not a Contract Version and marks versions as failed", async () => {
    const root = await alphaRepo({ [`${FEATURE_A}/versions/v1.yaml`]: "garbage: true\n" });

    const repo = await loadRepo(root);

    const [feature] = repo.features;
    expect(feature?.versions).toEqual([]);
    expect(feature?.failed).toEqual(new Set(["versions"]));
    expect(new Set(feature?.errors.map((e) => [e.file, e.code].join(" ")))).toEqual(
      new Set([`${FEATURE_A}/versions/v1.yaml schema`]),
    );
  });

  test("reports schema errors in the new formats and marks their source as failed", async () => {
    const root = await alphaRepo({
      [`${FEATURE_A}/escalations/ESC-20261129-bbbb.yaml`]: "garbage: true\n",
      [`${FEATURE_A}/test-spec.yaml`]: "garbage: true\n",
    });

    const repo = await loadRepo(root);

    const [alpha] = repo.features;
    expect(alpha?.errors.map((e) => [e.file, e.code])).toEqual(
      expect.arrayContaining([
        [`${FEATURE_A}/escalations/ESC-20261129-bbbb.yaml`, "schema"],
        [`${FEATURE_A}/test-spec.yaml`, "schema"],
      ]),
    );
    expect(alpha?.failed).toEqual(new Set(["escalations", "testSpec"]));
    expect(alpha?.testSpec).toBeUndefined();
  });

  test("ignores other files and subdirectories silently, but reports .yml and other-case extensions", async () => {
    const root = await alphaRepo({
      ".continuum/features/README.md": "notes",
      [`${FEATURE_A}/decisions/notes.md`]: "not yaml: [",
      [`${FEATURE_A}/decisions/archive/DEC-20261129-bbbb.yaml`]: "broken: [",
      [`${FEATURE_A}/decisions/old.yml`]: "not: [valid",
      [`${FEATURE_A}/decisions/DEC-20261129-cccc.YAML`]: DECISION,
    });

    const repo = await loadRepo(root);

    const [alpha] = repo.features;
    expect(repo.features.map((f) => f.id)).toEqual(["alpha"]);
    expect(alpha?.decisions).toEqual([]);
    expect(alpha?.errors).toEqual([
      expect.objectContaining({
        file: `${FEATURE_A}/decisions/DEC-20261129-cccc.YAML`,
        code: "file-ignored",
        message: "only files ending in .yaml are read; rename it to DEC-20261129-cccc.yaml",
      }),
      expect.objectContaining({
        file: `${FEATURE_A}/decisions/old.yml`,
        code: "file-ignored",
        message: "only files ending in .yaml are read; rename it to old.yaml",
      }),
    ]);
    expect(alpha?.failed).toEqual(new Set(["decisions"]));
  });

  test("never follows a symlink: feature folder, contract.yaml or a file in a known folder", async () => {
    // Arrange
    const root = await alphaRepo({ "elsewhere/DEC.yaml": DECISION, "elsewhere/c.yaml": "x: 1\n" });
    const features = join(root, ".continuum", "features");
    await mkdir(join(features, "linked"), { recursive: true });
    await symlink(join(root, "elsewhere", "c.yaml"), join(features, "linked", "contract.yaml"));
    await symlink(join(features, "alpha"), join(features, "mirror"));
    await mkdir(join(features, "alpha", "decisions"));
    const linkedDecision = join(features, "alpha", "decisions", "DEC-20261129-aaaa.yaml");
    await symlink(join(root, "elsewhere", "DEC.yaml"), linkedDecision);

    // Act
    const repo = await loadRepo(root);

    // Assert
    expect(repo.errors).toEqual([
      expect.objectContaining({
        file: ".continuum/features/mirror",
        code: "file-ignored",
        message: "symlinks are not followed",
      }),
    ]);
    expect(repo.features.map((f) => f.id)).toEqual(["alpha", "linked"]);
    const [alpha, linked] = repo.features;
    expect(alpha?.decisions).toEqual([]);
    expect(alpha?.errors).toEqual([
      expect.objectContaining({
        file: `${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`,
        code: "file-ignored",
      }),
    ]);
    expect(linked?.contract).toBeUndefined();
    expect(linked?.errors).toEqual([
      expect.objectContaining({
        file: ".continuum/features/linked/contract.yaml",
        code: "file-ignored",
      }),
    ]);
  });

  test("reports a symlinked known folder instead of listing it", async () => {
    const root = await alphaRepo({ "elsewhere/DEC-20261129-aaaa.yaml": DECISION });
    await symlink(join(root, "elsewhere"), join(root, ...FEATURE_A.split("/"), "decisions"));

    const repo = await loadRepo(root);

    expect(repo.features[0]?.errors).toEqual([
      expect.objectContaining({ file: `${FEATURE_A}/decisions`, code: "file-ignored" }),
    ]);
  });

  test("treats a missing features/ folder as no features", async () => {
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });

    const repo = await loadRepo(root);

    expect(repo.errors).toEqual([]);
    expect(repo.features).toEqual([]);
  });

  test("reports a feature folder without contract.yaml as a file-missing error", async () => {
    const root = await repos.create({
      ".continuum/config.yaml": CONFIG_YAML,
      [`${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`]: DECISION,
    });

    const repo = await loadRepo(root);

    const [alpha] = repo.features;
    expect(alpha?.contract).toBeUndefined();
    expect(alpha?.decisions).toHaveLength(1);
    expect(alpha?.failed).toEqual(new Set(["contract"]));
    expect(alpha?.errors).toEqual([
      expect.objectContaining({ file: `${FEATURE_A}/contract.yaml`, code: "file-missing" }),
    ]);
  });

  test("reports YAML and schema errors at repo-relative locations and keeps loading other files", async () => {
    const root = await repos.create({
      ".continuum/config.yaml": "schemaVersion: 1\nlanguage: fr\n",
      [`${FEATURE_A}/contract.yaml`]: minimalContractYaml("alpha"),
      [`${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`]: "what: [unclosed\n",
      [`${FEATURE_A}/decisions/DEC-20261129-bbbb.yaml`]: DECISION.replace("aaaa", "bbbb"),
    });

    const repo = await loadRepo(root);

    expect(repo.config).toBeUndefined();
    expect(repo.errors).toEqual([
      expect.objectContaining({
        file: ".continuum/config.yaml",
        line: 2,
        column: 11,
        path: "language",
        code: "schema",
      }),
    ]);
    const [alpha] = repo.features;
    expect(alpha?.contract).toBeDefined();
    expect(alpha?.decisions.map((d) => d.value.id)).toEqual(["DEC-20261129-bbbb"]);
    expect(alpha?.errors.map((e) => [e.file, e.code])).toEqual([
      [`${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`, "yaml-syntax"],
    ]);
  });

  test("reports a missing config.yaml", async () => {
    const root = await repos.create({
      [`${FEATURE_A}/contract.yaml`]: minimalContractYaml("alpha"),
    });

    const repo = await loadRepo(root);

    expect(repo.errors).toEqual([
      expect.objectContaining({ file: ".continuum/config.yaml", code: "file-missing" }),
    ]);
  });

  test("reports a contract.yaml that is a directory as unreadable instead of throwing", async () => {
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });
    await mkdir(join(root, ".continuum", "features", "alpha", "contract.yaml"), {
      recursive: true,
    });

    const repo = await loadRepo(root);

    expect(repo.features[0]?.errors).toEqual([
      expect.objectContaining({ file: `${FEATURE_A}/contract.yaml`, code: "file-unreadable" }),
    ]);
  });

  test("gives each loaded file a lookup from value path to source position", async () => {
    const root = await alphaRepo();

    const repo = await loadRepo(root);

    const contract = repo.features[0]?.contract;
    expect(contract?.locate(["feature", "id"])).toEqual({ line: 3, column: 7 });
    expect(contract?.locate(["feature", "id"], "key")).toEqual({ line: 3, column: 3 });
  });
});

describe("loadRepo — I/O limits and failures", () => {
  const MAX_READS_IN_FLIGHT = 32;
  const DECISION_COUNT = 70;

  const READ_DELAY_MS = 25;

  test("never has more than 32 reads in flight, however many files there are", async () => {
    // Arrange
    const files = Object.fromEntries(
      Array.from({ length: DECISION_COUNT }, (_, i) => {
        const id = `DEC-20261129-${i.toString(16).padStart(4, "0")}`;
        return [`${FEATURE_A}/decisions/${id}.yaml`, DECISION.replace("DEC-20261129-aaaa", id)];
      }),
    );
    const root = await alphaRepo(files);
    let inFlight = 0;
    let maxInFlight = 0;
    const readText = async (path: string) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        // Long enough that every slot is busy at once, even after each file's symlink walk.
        await new Promise((resolve) => setTimeout(resolve, READ_DELAY_MS));
        return await readFile(path, "utf8");
      } finally {
        inFlight -= 1;
      }
    };

    // Act
    const repo = await loadRepo(root, { readText });

    // Assert
    expect(repo.features[0]?.decisions).toHaveLength(DECISION_COUNT);
    expect(maxInFlight).toBe(MAX_READS_IN_FLIGHT);
  });

  test.each(["EMFILE", "ENFILE", "EIO"])(
    "throws on %s instead of reporting an invalid file",
    async (code) => {
      const root = await alphaRepo();

      const loading = loadRepo(root, { readText: () => Promise.reject(ioError(code)) });

      await expect(loading).rejects.toMatchObject({ code });
    },
  );

  test("reports a file the user may not read as unreadable", async () => {
    const root = await alphaRepo();

    const repo = await loadRepo(root, { readText: () => Promise.reject(ioError("EACCES")) });

    expect(repo.errors).toEqual([
      expect.objectContaining({
        file: ".continuum/config.yaml",
        code: "file-unreadable",
        message: "cannot read (EACCES)",
      }),
    ]);
  });

  const canDenyAccess = process.platform !== "win32" && process.getuid?.() !== 0;

  test.runIf(canDenyAccess)("reports a folder the user may not list as unreadable", async () => {
    const root = await alphaRepo({ [`${FEATURE_A}/decisions/DEC-20261129-aaaa.yaml`]: DECISION });
    const decisions = join(root, ...FEATURE_A.split("/"), "decisions");
    await chmod(decisions, 0o000);

    try {
      const repo = await loadRepo(root);

      expect(repo.features[0]?.errors).toEqual([
        expect.objectContaining({ file: `${FEATURE_A}/decisions`, code: "file-unreadable" }),
      ]);
    } finally {
      await chmod(decisions, 0o755);
    }
  });

  test("treats a file removed between listing and reading as missing", async () => {
    const root = await alphaRepo();
    await writeRepoFiles(root, { [`${FEATURE_A}/test-spec.yaml`]: "x: 1\n" });

    const repo = await loadRepo(root, {
      readText: (path) =>
        path.endsWith("test-spec.yaml")
          ? Promise.reject(ioError("ENOENT"))
          : readFile(path, "utf8"),
    });

    expect(repo.features[0]?.errors).toEqual([]);
    expect(repo.features[0]?.testSpec).toBeUndefined();
  });
});

describe("loadRepo ignores .continuum/.work/ (D36)", () => {
  test("stray files and folders in the work folder give no finding and no feature", async () => {
    // Arrange
    const root = await repos.create({
      ".continuum/config.yaml": "schemaVersion: 1\nlanguage: vi\n",
      ".continuum/.work/.gitignore": "*\n",
      ".continuum/.work/decision-draft.yaml": "not: [valid\n",
      ".continuum/.work/contract.yaml": "x\n",
      ".continuum/.work/features/x/contract.yaml": "x\n",
    });

    // Act
    const repo = await loadRepo(root);

    // Assert
    expect(repo.errors).toEqual([]);
    expect(repo.features).toEqual([]);
  });
});

describe("loadRepo — review state and comment ledger (P4-05)", () => {
  const review = (name: string) => readFile(join(SYNTHETIC_DIR, "review", name), "utf8");

  test("reads state/review.yaml as the review state, not as a Workflow state", async () => {
    // Arrange
    const root = await repos.create({ ".continuum/config.yaml": CONFIG_YAML });
    await copySyntheticFeature(root);
    const dir = `.continuum/features/${SYNTHETIC_FEATURE}`;
    await writeRepoFiles(root, {
      [`${dir}/state/review.yaml`]: await review("review-state.yaml"),
      [`${dir}/review/comments.yaml`]: await review("comments.yaml"),
    });

    // Act
    const repo = await loadRepo(root);

    // Assert
    const [feature] = repo.features;
    expect(feature?.errors).toEqual([]);
    expect(feature?.states.map((f) => f.file)).toEqual([`${dir}/state/dev.yaml`]);
    expect(feature?.reviewState?.file).toBe(`${dir}/state/review.yaml`);
    expect(feature?.reviewState?.value.pageId).toBe("700001");
    expect(feature?.commentLedger?.file).toBe(`${dir}/review/comments.yaml`);
    expect(feature?.commentLedger?.value.comments.map((c) => c.ref)).toEqual([
      "C1",
      "C2",
      "C3",
      "C4",
    ]);
  });

  test("both files are optional", async () => {
    const root = await alphaRepo();

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.errors).toEqual([]);
    expect(feature?.reviewState).toBeUndefined();
    expect(feature?.commentLedger).toBeUndefined();
  });

  test("reports schema errors in both files and marks each source as failed", async () => {
    const root = await alphaRepo({
      [`${FEATURE_A}/state/review.yaml`]: await review("invalid-review-state.yaml"),
      [`${FEATURE_A}/review/comments.yaml`]: await review("invalid-comments.yaml"),
    });

    const [feature] = (await loadRepo(root)).features;

    expect(new Set(feature?.errors.map((e) => [e.file, e.code].join(" ")))).toEqual(
      new Set([
        `${FEATURE_A}/review/comments.yaml schema`,
        `${FEATURE_A}/state/review.yaml schema`,
      ]),
    );
    expect(feature?.failed).toEqual(new Set(["reviewState", "commentLedger"]));
    expect(feature?.states).toEqual([]);
  });

  test.each([
    ["review", "review/comments.yaml", "comments.yaml", "commentLedger"],
    ["state", "state/review.yaml", "review-state.yaml", "reviewState"],
  ] as const)(
    "a symlinked %s/ folder is never followed to read %s",
    async (folder, file, fixtureName, key) => {
      // Arrange: the real folder lives outside the feature, with a valid file in it
      const outside = `elsewhere/${folder}`;
      const root = await alphaRepo({
        [`${outside}/${file.slice(folder.length + 1)}`]: await review(fixtureName),
      });
      await symlink(join(root, outside), join(root, ...FEATURE_A.split("/"), folder));

      // Act
      const [feature] = (await loadRepo(root)).features;

      // Assert
      expect(feature?.[key]).toBeUndefined();
      expect(feature?.failed.has(key)).toBe(true);
      expect(feature?.errors).toContainEqual(
        expect.objectContaining({
          file: `${FEATURE_A}/${file}`,
          code: "file-ignored",
          message: `${FEATURE_A}/${folder} is a symlink; symlinks are not followed`,
        }),
      );
    },
  );

  test("a symlinked review state is reported, never followed", async () => {
    const root = await alphaRepo({ "elsewhere.yaml": await review("review-state.yaml") });
    await mkdir(join(root, ...FEATURE_A.split("/"), "state"), { recursive: true });
    await symlink(
      join(root, "elsewhere.yaml"),
      join(root, ...FEATURE_A.split("/"), "state", "review.yaml"),
    );

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.reviewState).toBeUndefined();
    expect(feature?.errors.map((e) => [e.file, e.code])).toEqual([
      [`${FEATURE_A}/state/review.yaml`, "file-ignored"],
    ]);
  });
});

describe("loadRepo — DEV plan (P5-02)", () => {
  const dev = (name: string) => readFile(join(SYNTHETIC_DIR, "dev", name), "utf8");
  const planYaml = async () => (await dev("plan.yaml")).replace("password-reset", "alpha");

  test("reads dev/plan.yaml as the DEV plan", async () => {
    const root = await alphaRepo({ [`${FEATURE_A}/dev/plan.yaml`]: await planYaml() });

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.errors).toEqual([]);
    expect(feature?.devPlan?.file).toBe(`${FEATURE_A}/dev/plan.yaml`);
    expect(feature?.devPlan?.value.phases.map((p) => p.id)).toEqual(["P1", "P2"]);
  });

  test("is optional", async () => {
    const root = await alphaRepo();

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.devPlan).toBeUndefined();
    expect(feature?.failed).toEqual(new Set());
  });

  test("reports a schema error and marks the plan as failed", async () => {
    const root = await alphaRepo({
      [`${FEATURE_A}/dev/plan.yaml`]: await dev("invalid-plan.yaml"),
    });

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.devPlan).toBeUndefined();
    expect(feature?.failed).toEqual(new Set(["devPlan"]));
    expect(new Set(feature?.errors.map((e) => [e.file, e.code].join(" ")))).toEqual(
      new Set([`${FEATURE_A}/dev/plan.yaml schema`]),
    );
  });

  test("a symlinked dev/ folder is never followed", async () => {
    const root = await alphaRepo({ "elsewhere/dev/plan.yaml": await planYaml() });
    await symlink(join(root, "elsewhere", "dev"), join(root, ...FEATURE_A.split("/"), "dev"));

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.devPlan).toBeUndefined();
    expect(feature?.failed.has("devPlan")).toBe(true);
    expect(feature?.errors).toContainEqual(
      expect.objectContaining({
        file: `${FEATURE_A}/dev/plan.yaml`,
        code: "file-ignored",
        message: `${FEATURE_A}/dev is a symlink; symlinks are not followed`,
      }),
    );
  });

  test("a symlinked plan file is reported, never followed", async () => {
    const root = await alphaRepo({ "elsewhere.yaml": await planYaml() });
    await mkdir(join(root, ...FEATURE_A.split("/"), "dev"), { recursive: true });
    await symlink(
      join(root, "elsewhere.yaml"),
      join(root, ...FEATURE_A.split("/"), "dev", "plan.yaml"),
    );

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.devPlan).toBeUndefined();
    expect(feature?.errors.map((e) => [e.file, e.code])).toEqual([
      [`${FEATURE_A}/dev/plan.yaml`, "file-ignored"],
    ]);
  });
});

describe("loadRepo — TestRuns (P6-01)", () => {
  const RUN_ID = "RUN-20261129-e5f6";
  const RUN_FILE = `${FEATURE_A}/test-runs/${RUN_ID}.yaml`;
  const runYaml = async () =>
    (await readFile(join(SYNTHETIC_DIR, "test-runs", `${RUN_ID}.yaml`), "utf8")).replace(
      /password-reset/g,
      "alpha",
    );

  test("reads test-runs/RUN-*.yaml as the feature's TestRuns", async () => {
    const root = await alphaRepo({ [RUN_FILE]: await runYaml() });

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.errors).toEqual([]);
    expect(feature?.testRuns.map((run) => [run.file, run.value.id])).toEqual([[RUN_FILE, RUN_ID]]);
    expect(feature?.testRuns[0]?.value.target.branch).toBe("dev/alpha");
  });

  test("no test-runs folder is the same as none", async () => {
    const root = await alphaRepo();

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.testRuns).toEqual([]);
    expect(feature?.failed).toEqual(new Set());
  });

  test("reports a schema error and marks the TestRuns as failed", async () => {
    const invalid = await readFile(
      join(SYNTHETIC_DIR, "test-runs", "invalid-RUN-20261129-0bad.yaml"),
      "utf8",
    );
    const root = await alphaRepo({ [`${FEATURE_A}/test-runs/RUN-20261129-0bad.yaml`]: invalid });

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.testRuns).toEqual([]);
    expect(feature?.failed).toEqual(new Set(["testRuns"]));
  });

  test("a symlinked test-runs/ folder is never followed", async () => {
    const root = await alphaRepo({ [`elsewhere/${RUN_ID}.yaml`]: await runYaml() });
    await symlink(join(root, "elsewhere"), join(root, ...FEATURE_A.split("/"), "test-runs"));

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.testRuns).toEqual([]);
    expect(feature?.errors.map((e) => [e.file, e.code])).toEqual([
      [`${FEATURE_A}/test-runs`, "file-ignored"],
    ]);
  });

  test("a symlinked TestRun file is reported, never followed", async () => {
    const root = await alphaRepo({ "elsewhere.yaml": await runYaml() });
    await mkdir(join(root, ...FEATURE_A.split("/"), "test-runs"), { recursive: true });
    await symlink(
      join(root, "elsewhere.yaml"),
      join(root, ...FEATURE_A.split("/"), "test-runs", `${RUN_ID}.yaml`),
    );

    const [feature] = (await loadRepo(root)).features;

    expect(feature?.testRuns).toEqual([]);
    expect(feature?.errors.map((e) => [e.file, e.code])).toEqual([[RUN_FILE, "file-ignored"]]);
  });
});
