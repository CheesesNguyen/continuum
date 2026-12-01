import { z } from "zod";
import { Language, NonEmptyText, RepoPath, ReviewerId, Role, SchemaVersion } from "./common.ts";

// `.continuum/config.yaml`: repo-wide settings. Kept minimal on purpose. Phase 4 adds, all
// optional, the Review Surface (`review`), Required Reviewers, the tie-breaker and `jira`.
// Phase 5 adds, all optional, the DEV Slots and `dev` (Tester tests, added Gates, exempt paths).
// Phase 6 adds the Tester Slots; Testers stay `dev.testerTests.testers` (Phase 6, Q2).

/** The Slots of the BA Workflow that a team may bind to another skill (F2). */
export const SLOT_NAMES = ["elicit", "decompose", "resolve-review"] as const;
export type SlotName = (typeof SLOT_NAMES)[number];
/** The Slots of the DEV Workflow that a team may bind to another skill (Phase 5, Q10). */
export const DEV_SLOT_NAMES = ["plan", "implement"] as const;
export type DevSlotName = (typeof DEV_SLOT_NAMES)[number];
/** The Slots of the Tester Workflow that a team may bind to another skill (Phase 6, Q10). */
export const TESTER_SLOT_NAMES = ["test-design", "automate"] as const;
export type TesterSlotName = (typeof TESTER_SLOT_NAMES)[number];

const SLOT_BINDING_MAX_LENGTH = 64;

/** A skill or command name such as `speckit-clarify`; dots stay allowed for other toolkits. */
const SlotBinding = z
  .string()
  .max(SLOT_BINDING_MAX_LENGTH)
  .regex(/^[a-z0-9]+([.-][a-z0-9]+)*$/, {
    error: "must be a lowercase skill or command name such as speckit-clarify",
  });

/** Team bindings only; personal bindings and the full Slot Brief arrive in Phase 7. */
export const SlotBindings = z.strictObject({
  elicit: SlotBinding.optional(),
  decompose: SlotBinding.optional(),
  "resolve-review": SlotBinding.optional(),
  plan: SlotBinding.optional(),
  implement: SlotBinding.optional(),
  "test-design": SlotBinding.optional(),
  automate: SlotBinding.optional(),
});
export type SlotBindings = z.infer<typeof SlotBindings>;

const MAX_REQUIRED_REVIEWERS = 20;
const TESTER: Role = "Tester";

/** Where the Review Surface lives. Data Center only; `cloud` is refused until after the pilot. */
export const ReviewConfig = z.strictObject({
  edition: z.literal("dc", { error: 'must be "dc": Confluence Cloud is not supported yet' }),
  spaceKey: NonEmptyText,
  parentPageId: NonEmptyText.optional(),
});

/** A Confluence username: visible characters with no whitespace, so it can match an author. */
const ConfluenceUser = z
  .string()
  .regex(/^\S+$/, { error: "must be a Confluence username with no spaces" });

/** One Required Reviewer: `confluenceUser` is the Confluence username a Sign-off is checked against. */
export const RequiredReviewer = z.strictObject({
  id: ReviewerId,
  name: NonEmptyText,
  role: Role.optional(),
  confluenceUser: ConfluenceUser,
});
export type RequiredReviewer = z.infer<typeof RequiredReviewer>;

export const JiraConfig = z.strictObject({
  /** The Jira transition the mirror applies when a Contract becomes Ready. */
  readyTransition: NonEmptyText,
});

/** Where Tester tests live when `dev.testerTests.dir` is not set. */
export const DEFAULT_TESTER_TESTS_DIR = "tests/continuum/";
const MAX_TESTERS = 50;
const MAX_EXTRA_CHECKS = 10;
const MAX_EXEMPT_PATHS = 50;

/** A GitHub login: letters, digits and single hyphens, at most 39 characters. */
export const GitHubLogin = z.string().regex(/^[A-Za-z0-9](?:-?[A-Za-z0-9]){0,38}$/, {
  error: "must be a GitHub login such as minh-le",
});

/** The protected Tester tests folder and who may change it (DEV-04). */
export const TesterTestsConfig = z.strictObject({
  /** Repo-relative folder; default `tests/continuum/`. */
  dir: RepoPath.optional(),
  /** GitHub logins of the Testers; a PR by anyone else may not change the folder. */
  testers: z.array(GitHubLogin).max(MAX_TESTERS),
});

/** DEV Workflow settings. Config may add Gates, never remove Continuum's own (EXT-03). */
export const DevConfig = z.strictObject({
  testerTests: TesterTestsConfig.optional(),
  /** The optional human Plan-approval Gate; off when absent. */
  planApproval: z.boolean().optional(),
  /** An organisation's checks (skill names), run and recorded at each Phase Gate. */
  extraChecks: z.array(SlotBinding).max(MAX_EXTRA_CHECKS).optional(),
  /** Path prefixes a PR may change outside `dev/<feature>`, such as `docs/`. */
  exemptPaths: z.array(RepoPath).max(MAX_EXEMPT_PATHS).optional(),
});
export type DevConfig = z.infer<typeof DevConfig>;

export const Config = z
  .strictObject({
    schemaVersion: SchemaVersion,
    /** Language Contracts are written and rendered in. */
    language: Language,
    /** Team bindings from a Slot to a skill; an unbound Slot uses its Base Skill. */
    slots: SlotBindings.optional(),
    review: ReviewConfig.optional(),
    requiredReviewers: z.array(RequiredReviewer).max(MAX_REQUIRED_REVIEWERS).optional(),
    /** The `id` of the reviewer whose Decision settles a `reviewer-conflict`. */
    tieBreaker: ReviewerId.optional(),
    jira: JiraConfig.optional(),
    /** DEV Workflow settings (Phase 5). */
    dev: DevConfig.optional(),
  })
  .check((context) => {
    const { review, requiredReviewers = [], tieBreaker } = context.value;
    const ids = requiredReviewers.map((reviewer) => reviewer.id);
    ids.forEach((id, index) => {
      if (ids.indexOf(id) === index) return;
      context.issues.push({
        code: "custom",
        input: id,
        path: ["requiredReviewers", index, "id"],
        message: `duplicate reviewer ID "${id}"`,
      });
    });
    const users = requiredReviewers.map((reviewer) => reviewer.confluenceUser.toLowerCase());
    users.forEach((user, index) => {
      if (users.indexOf(user) === index) return;
      context.issues.push({
        code: "custom",
        input: user,
        path: ["requiredReviewers", index, "confluenceUser"],
        message: `config/duplicate-confluence-user: "${user}" is already another reviewer's username`,
      });
    });
    if (tieBreaker !== undefined && !ids.includes(tieBreaker)) {
      context.issues.push({
        code: "custom",
        input: tieBreaker,
        path: ["tieBreaker"],
        message: `tieBreaker "${tieBreaker}" is not a Required Reviewer ID`,
      });
    }
    if (review !== undefined && !requiredReviewers.some((reviewer) => reviewer.role === TESTER)) {
      context.issues.push({
        code: "custom",
        input: requiredReviewers,
        path: ["requiredReviewers"],
        message: "config/tester-reviewer-missing: a Required Reviewer with role Tester is needed",
      });
    }
  });
export type Config = z.infer<typeof Config>;
