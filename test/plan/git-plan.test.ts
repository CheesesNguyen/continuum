import { describe, expect, test } from "vitest";
import {
  buildMergeAbortPlan,
  buildMergeFinishPlan,
  buildPublishPlan,
  buildSyncPlan,
  DECISION_DRAFT_PATH,
  GH_CREDENTIAL_HELPER,
  isDerivedArgumentSafe,
  isSafeArgument,
  messageFilePaths,
  planText,
  unsafeArguments,
  WORK_DIR,
} from "../../src/plan/git-plan.ts";
import type { PublishPlanInput } from "../../src/plan/git-plan.ts";
import type { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import { CREDENTIAL_HELPER_ARGUMENT, GitPlan } from "../../src/schemas/git-plan.ts";
import { buildVersion } from "../../src/version/publish.ts";

// F4, ADR-0007, H1, H3, H7: the publish and sync plans. Pure: no repo, no clock.

const SAFE = /^[A-Za-z0-9._/@:=-]+$/;
const HOSTILE = "$(rm -rf ~) `id` \"quoted\" 'single' ; | & > < \n next line";

const contract = (title: string, response: string): Contract => ({
  schemaVersion: 1,
  feature: { id: "password-reset", title },
  requirements: [
    {
      id: "REQ-001",
      kind: "constraint",
      priority: "P1",
      independentTest: "Request a link and use it",
      provenance: "stated",
      acceptanceCriteria: [
        { id: "REQ-001.AC-01", pattern: "ubiquitous", response, provenance: "stated" },
      ],
    },
  ],
  messages: [],
  supportingMaterial: [],
  openQuestions: [
    { id: "OQ-001", kind: "question", question: "How long is a link valid?", relatesTo: [] },
  ],
});

function version(c: Contract, history: readonly ContractVersion[], at: string): ContractVersion {
  const built = buildVersion({
    contract: c,
    decisions: [],
    history,
    readiness: { passed: false, findings: 1 },
    now: new Date(at),
  });
  if ("refused" in built) throw new Error("versions must differ");
  return built;
}

const V1 = version(contract("Password reset", "send a reset link"), [], "2026-11-30T09:00:00Z");
const V2 = version(
  contract("Password reset", "send a reset link valid for 60 minutes"),
  [V1],
  "2026-11-30T10:00:00Z",
);

const FILES = [
  ".continuum/features/password-reset/versions/v2.yaml",
  ".continuum/config.yaml",
  ".continuum/features/password-reset/contract.yaml",
  ".continuum/features/password-reset/versions/v1.yaml",
];

const input = (overrides: Partial<PublishPlanInput> = {}): PublishPlanInput => ({
  feature: "password-reset",
  version: V2,
  previous: V1,
  decisions: [],
  open: { escalations: 0, defects: 2 },
  files: FILES,
  gitDir: ".git",
  ...overrides,
});

function planOf(overrides: Partial<PublishPlanInput> = {}) {
  const plan = buildPublishPlan(input(overrides));
  if ("unsafe" in plan) throw new Error(`unexpected unsafe: ${plan.unsafe.join(", ")}`);
  return plan;
}

const argvsOf = (plan: GitPlan) =>
  plan.steps.flatMap((step) => [step.argv, step.skipIf ?? [], step.ifFails ?? []]);
const elementsOf = (plan: GitPlan) => argvsOf(plan).flat();

describe("publish plan", () => {
  test("has the F4 shape and steps in order", () => {
    // Act
    const plan = planOf();

    // Assert
    expect(plan).toMatchObject({
      schemaVersion: 1,
      kind: "publish",
      feature: "password-reset",
      version: "v2",
      branch: "ba/password-reset",
    });
    expect(plan.steps).toEqual([
      {
        id: "branch",
        argv: ["git", "switch", "ba/password-reset"],
        ifFails: ["git", "switch", "-c", "ba/password-reset"],
      },
      { id: "stage", argv: ["git", "add", "--", ...[...FILES].sort()] },
      {
        id: "commit",
        skipIf: ["git", "diff", "--cached", "--quiet"],
        argv: ["git", "commit", "-F", ".git/continuum/commit-message.txt"],
      },
      {
        id: "push",
        argv: [
          "git",
          "-c",
          "credential.helper=",
          "-c",
          "credential.helper=!gh auth git-credential",
          "push",
          "origin",
          "ba/password-reset",
        ],
      },
      { id: "auth", argv: ["gh", "auth", "status"] },
      {
        id: "pr",
        argv: [
          "gh",
          "pr",
          "create",
          "--head",
          "ba/password-reset",
          "--title",
          "password-reset/v2",
          "--body-file",
          ".git/continuum/pr-body.md",
        ],
        ifFails: ["gh", "pr", "view", "ba/password-reset", "--json", "url", "--json", "state"],
      },
    ]);
  });

  test("files are sorted and all under .continuum/", () => {
    const plan = planOf();

    expect(plan.files).toEqual([...FILES].sort());
    expect(plan.files.every((file) => file.startsWith(".continuum/"))).toBe(true);
  });

  test("the commit message and PR body travel only in messageFiles, under <gitdir>/continuum/ (D36 amended)", () => {
    const plan = planOf();

    expect(plan.messageFiles.commit).toEqual({
      path: ".git/continuum/commit-message.txt",
      text: "docs: publish password-reset Contract v2\n",
      written: true,
    });
    expect(plan.messageFiles.pullRequest.path).toBe(".git/continuum/pr-body.md");
    expect(plan.messageFiles.pullRequest.written).toBe(true);
    const elements = elementsOf(plan);
    expect(elements).not.toContain(plan.messageFiles.commit.text);
    expect(elements).not.toContain(plan.messageFiles.pullRequest.text);
  });

  test("the work folder is never staged, even if a caller lists a file in it (D36)", () => {
    const plan = planOf({
      files: [...FILES, ".continuum/.work/decision-draft.yaml", ".continuum/.work/.gitignore"],
    });

    expect(plan.files).toEqual([...FILES].sort());
    expect(plan.steps.find((s) => s.id === "stage")?.argv).not.toContain(
      ".continuum/.work/decision-draft.yaml",
    );
    expect(elementsOf(plan).filter((e) => e.startsWith(".continuum/.work/"))).toEqual([]);
  });

  test("a first version names v1, and the retry and second-PR guards are present", () => {
    const plan = planOf({ version: V1, previous: undefined });

    expect(plan.version).toBe("v1");
    expect(plan.steps.find((s) => s.id === "commit")?.skipIf).toBeDefined();
    expect(plan.steps.find((s) => s.id === "pr")?.ifFails).toBeDefined();
    expect(plan.steps.find((s) => s.id === "pr")?.argv).toContain("password-reset/v1");
  });

  test("the pr step always tries to create, so a closed or merged PR never hides a new one", () => {
    // `gh pr view <branch>` exits 0 for CLOSED and MERGED PRs too, so it cannot be a skipIf.
    const pr = planOf().steps.find((s) => s.id === "pr");

    expect(pr?.skipIf).toBeUndefined();
    expect(pr?.argv.slice(0, 3)).toEqual(["gh", "pr", "create"]);
  });

  test("the pr fallback asks for the url and the state, each with its own --json (no comma)", () => {
    const pr = planOf().steps.find((s) => s.id === "pr");

    expect(pr?.ifFails).toEqual([
      "gh",
      "pr",
      "view",
      "ba/password-reset",
      "--json",
      "url",
      "--json",
      "state",
    ]);
    expect((pr?.ifFails ?? []).every((element) => SAFE.test(element))).toBe(true);
  });

  test("hostile titles and text never reach argv: every element is in the class or the helper", () => {
    // Arrange
    const hostile = version(contract(HOSTILE, HOSTILE), [], "2026-11-30T09:00:00Z");

    // Act
    const plan = planOf({ version: hostile, previous: undefined });

    // Assert
    const outside = elementsOf(plan).filter((element) => !SAFE.test(element));
    expect([...new Set(outside)]).toEqual([GH_CREDENTIAL_HELPER]);
    expect(plan.messageFiles.pullRequest.text).not.toContain("$(rm");
    expect(plan.messageFiles.commit.text).not.toContain("$(rm");
  });

  test("push uses the credential helper and nothing uses -u", () => {
    const plan = planOf();

    const push = plan.steps.find((s) => s.id === "push");
    expect(push?.argv).toContain(GH_CREDENTIAL_HELPER);
    expect(elementsOf(plan)).not.toContain("-u");
    expect(elementsOf(plan)).not.toContain("--set-upstream");
  });

  test("gh auth status comes before the pr step", () => {
    const ids = planOf().steps.map((s) => s.id);

    expect(ids.indexOf("auth")).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf("auth")).toBeLessThan(ids.indexOf("pr"));
  });

  test("a file path outside the class is refused", () => {
    const plan = buildPublishPlan(input({ files: [".continuum/features/x/a b.yaml"] }));

    expect(plan).toEqual({ unsafe: [".continuum/features/x/a b.yaml"] });
  });

  test("validates under the GitPlan schema and is identical across runs", () => {
    const first = planOf();

    expect(GitPlan.safeParse(first).success).toBe(true);
    expect(JSON.stringify(planOf())).toBe(JSON.stringify(first));
  });
});

describe("sync plan (D25, H3)", () => {
  test("fetches with the credential helper, switches or creates the branch, then merges", () => {
    expect(buildSyncPlan("password-reset")).toEqual({
      schemaVersion: 1,
      kind: "sync",
      feature: "password-reset",
      branch: "ba/password-reset",
      steps: [
        {
          id: "fetch",
          argv: ["git", "-c", "credential.helper=", "-c", GH_CREDENTIAL_HELPER, "fetch", "origin"],
        },
        {
          id: "branch",
          argv: ["git", "switch", "ba/password-reset"],
          ifFails: ["git", "switch", "-c", "ba/password-reset", "--no-track", "origin/HEAD"],
        },
        { id: "merge", argv: ["git", "merge", "--no-edit", "origin/HEAD"] },
      ],
    });
  });

  test("creating the branch never records an upstream (--no-track: no .git/config write, D31)", () => {
    const branch = buildSyncPlan("password-reset").steps.find((s) => s.id === "branch");

    expect(branch?.ifFails).toContain("--no-track");
    expect(branch?.ifFails?.indexOf("--no-track")).toBeLessThan(
      branch?.ifFails?.indexOf("origin/HEAD") ?? -1,
    );
  });

  test("never uses --ff-only or -u, and validates under the schema", () => {
    const plan = buildSyncPlan("password-reset");

    expect(elementsOf(plan)).not.toContain("--ff-only");
    expect(elementsOf(plan)).not.toContain("-u");
    expect(GitPlan.safeParse(plan).success).toBe(true);
  });
});

describe("argument safety (H1, H7)", () => {
  test("the credential helper constant is the schema's one exception, and fails the class", () => {
    expect(GH_CREDENTIAL_HELPER).toBe("credential.helper=!gh auth git-credential");
    expect(GH_CREDENTIAL_HELPER).toBe(CREDENTIAL_HELPER_ARGUMENT);
    expect(SAFE.test(GH_CREDENTIAL_HELPER)).toBe(false);
    expect(isSafeArgument(GH_CREDENTIAL_HELPER)).toBe(true);
  });

  test.each(["a b", "$(x)", "`x`", '"x"', "'x'", "x;y", "x|y", "x&y", "x\ny", "", "~", "*", "x>y"])(
    "%j is unsafe",
    (value) => {
      expect(isSafeArgument(value)).toBe(false);
    },
  );

  test("a near-copy of the helper is not exempt", () => {
    expect(isSafeArgument("credential.helper=!gh auth git-credential; rm -rf ~")).toBe(false);
    expect(isSafeArgument("credential.helper=!sh -c x")).toBe(false);
  });

  test("unsafeArguments lists the elements outside the class, in plan order and once each", () => {
    const plan = planOf();
    const broken = {
      ...plan,
      steps: [...plan.steps, { id: "x", argv: ["a b", "ok", "a b"], skipIf: ["$(y)"] }],
    };

    expect(unsafeArguments(broken)).toEqual(["$(y)", "a b"]);
  });

  test("the schema rejects any other element outside the class", () => {
    const plan = planOf();
    const broken = { ...plan, steps: [{ id: "x", argv: ["git", "-c", "credential.helper=!sh"] }] };

    expect(GitPlan.safeParse(broken).success).toBe(false);
  });
});

describe("PR body (golden, English only)", () => {
  test("v2: version, hash, Readiness, open counts, classified changes and the manual-merge line", () => {
    const plan = planOf();

    expect(plan.messageFiles.pullRequest.text).toBe(
      [
        "## password-reset Contract v2",
        "",
        `- Content hash: \`${V2.contentHash}\``,
        "- Published at: 2026-11-30T10:00:00Z",
        "- Readiness Gate: failed, 1 finding",
        "- Open: 1 Open Question, 0 Escalations, 2 Defects",
        "",
        "### Changes since v1",
        "",
        "| Item | Change | Parts | Outcome |",
        "| --- | --- | --- | --- |",
        "| REQ-001.AC-01 | modified | response | change |",
        "",
        "Overall: change.",
        "",
        "A DEV merges this pull request by hand; automatic merging arrives in Phase 4.",
        "",
      ].join("\n"),
    );
  });

  test("v1 has nothing to compare; an equal pair says no item differs", () => {
    const first = planOf({ version: V1, previous: undefined }).messageFiles.pullRequest.text;
    const same = planOf({ version: V1, previous: V1 }).messageFiles.pullRequest.text;

    expect(first).toContain("### Changes\n\nFirst version: nothing to compare.\n");
    expect(first).toContain("- Readiness Gate: failed, 1 finding\n");
    expect(same).toContain("### Changes since v1\n\nNo item differs.\n");
  });

  test("a passing Gate reads passed", () => {
    const passing = { ...V2, readiness: { passed: true, findings: 0 } };

    const body = planOf({ version: passing }).messageFiles.pullRequest.text;

    expect(body).toContain("- Readiness Gate: passed\n");
  });
});

describe("planText", () => {
  test("lists each step with its guards", () => {
    const text = planText(buildSyncPlan("password-reset"));

    expect(text).toBe(
      [
        "  fetch: git -c credential.helper= -c 'credential.helper=!gh auth git-credential' fetch origin",
        "  branch: git switch ba/password-reset (if it fails: git switch -c ba/password-reset --no-track origin/HEAD)",
        "  merge: git merge --no-edit origin/HEAD",
        "",
      ].join("\n"),
    );
  });

  test("shows skip conditions and the message files of a publish plan", () => {
    const text = planText(planOf());

    expect(text).toContain(
      "  commit: git commit -F .git/continuum/commit-message.txt (skip if: git diff --cached --quiet)\n",
    );
    expect(text).toContain("  written by continuum: .git/continuum/pr-body.md\n");
  });
});

describe("no derived argument starts with - (L1)", () => {
  test("isDerivedArgumentSafe refuses a leading - and accepts the normal derived values", () => {
    expect(isDerivedArgumentSafe("-x")).toBe(false);
    expect(isDerivedArgumentSafe("--upload-pack=evil")).toBe(false);
    expect(isDerivedArgumentSafe("a b")).toBe(false);
    expect(isDerivedArgumentSafe(".git/continuum/pr-body.md")).toBe(true);
    expect(isDerivedArgumentSafe("ba/password-reset")).toBe(true);
    expect(isDerivedArgumentSafe(".git/continuum/commit-message.txt")).toBe(true);
  });

  test("a staged file starting with - is refused", () => {
    expect(buildPublishPlan(input({ files: ["--all"] }))).toEqual({ unsafe: ["--all"] });
  });

  test("every derived element of a real plan is safe: branch, title, files, message paths", () => {
    const plan = planOf();
    const derived = [
      plan.branch,
      `${plan.feature}/${plan.version}`,
      ...plan.files,
      plan.messageFiles.commit.path,
      plan.messageFiles.pullRequest.path,
    ];

    expect(derived.filter((value) => !isDerivedArgumentSafe(value))).toEqual([]);
  });
});

describe("merge plans (H6)", () => {
  const FEATURE_FILES = [
    ".continuum/features/password-reset/state/ba.yaml",
    ".continuum/config.yaml",
    ".continuum/features/password-reset/contract.yaml",
  ];

  test("merge-finish stages the feature's files, sorted, then commits with --no-edit", () => {
    expect(buildMergeFinishPlan("password-reset", FEATURE_FILES)).toEqual({
      schemaVersion: 1,
      kind: "merge-finish",
      feature: "password-reset",
      files: [...FEATURE_FILES].sort(),
      steps: [
        { id: "stage", argv: ["git", "add", "--", ...[...FEATURE_FILES].sort()] },
        { id: "commit", argv: ["git", "commit", "--no-edit"] },
      ],
    });
  });

  test("merge-finish with no files only commits", () => {
    const plan = buildMergeFinishPlan("password-reset", []);

    expect("unsafe" in plan ? [] : plan.steps.map((s) => s.id)).toEqual(["commit"]);
  });

  test("merge-finish refuses a file outside the class or starting with -", () => {
    expect(buildMergeFinishPlan("password-reset", [".continuum/a b.yaml", "-x"])).toEqual({
      unsafe: ["-x", ".continuum/a b.yaml"],
    });
  });

  test("merge-abort is one fixed step", () => {
    expect(buildMergeAbortPlan("password-reset")).toEqual({
      schemaVersion: 1,
      kind: "merge-abort",
      feature: "password-reset",
      steps: [{ id: "abort", argv: ["git", "merge", "--abort"] }],
    });
  });

  test("both validate under GitPlan, every element is in the class, and they never use -u", () => {
    const finish = buildMergeFinishPlan("password-reset", FEATURE_FILES);
    const abort = buildMergeAbortPlan("password-reset");

    for (const plan of [finish, abort]) {
      expect(GitPlan.safeParse(plan).success).toBe(true);
      if ("unsafe" in plan) throw new Error("unexpected unsafe");
      expect(elementsOf(plan).filter((e) => !SAFE.test(e))).toEqual([]);
      expect(elementsOf(plan)).not.toContain("-u");
    }
  });

  test("planText lists the merge steps", () => {
    const plan = buildMergeAbortPlan("password-reset");

    expect(planText(plan)).toBe("  abort: git merge --abort\n");
  });
});

describe("working file paths (D36, amended)", () => {
  test("decision drafts stay in .continuum/.work; message files go under <gitdir>/continuum/", () => {
    expect(WORK_DIR).toBe(".continuum/.work");
    expect(DECISION_DRAFT_PATH).toBe(`${WORK_DIR}/decision-draft.yaml`);
    expect(messageFilePaths(".git")).toEqual({
      commit: ".git/continuum/commit-message.txt",
      body: ".git/continuum/pr-body.md",
    });
  });

  test("a linked worktree's git dir names the message files", () => {
    const plan = planOf({ gitDir: "../main/.git/worktrees/wt" });

    expect(plan.messageFiles.commit.path).toBe(
      "../main/.git/worktrees/wt/continuum/commit-message.txt",
    );
    expect(plan.steps.find((s) => s.id === "commit")?.argv).toContain(
      "../main/.git/worktrees/wt/continuum/commit-message.txt",
    );
    expect(plan.steps.find((s) => s.id === "pr")?.argv).toContain(
      "../main/.git/worktrees/wt/continuum/pr-body.md",
    );
  });

  test("a git dir path outside the class is plan/unsafe-argument with the offending paths", () => {
    expect(buildPublishPlan(input({ gitDir: "../my repo/.git" }))).toEqual({
      unsafe: [
        "../my repo/.git/continuum/commit-message.txt",
        "../my repo/.git/continuum/pr-body.md",
      ],
    });
  });

  test("a git dir starting with - is refused", () => {
    expect(buildPublishPlan(input({ gitDir: "-c" }))).toEqual({
      unsafe: ["-c/continuum/commit-message.txt", "-c/continuum/pr-body.md"],
    });
  });
});
