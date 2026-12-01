import { checkReadiness } from "../../gate/readiness.ts";
import type { LoadedFeature, LoadedRepo } from "../../io/repo.ts";
import type { ContractReady, VersionReadiness } from "../../ready/contract-ready.ts";
import { readinessByVersion } from "../../ready/contract-ready.ts";
import { renderContract } from "../../render/contract.ts";
import { plural } from "../../render/plural.ts";
import type { Language, Role } from "../../schemas/common.ts";
import { ROLES } from "../../schemas/common.ts";
import type { RequiredReviewer } from "../../schemas/config.ts";
import type { Contract } from "../../schemas/contract.ts";
import type { ContractVersion, ReadinessSummary } from "../../schemas/contract-version.ts";
import { latestVersion, publishedDecisions, versionHash } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { tieBreakerOf } from "./check.ts";
import { EXIT_OK } from "../exit-codes.ts";
import { loadRepoFor, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope } from "../output.ts";

// `continuum status [feature] [--contract] [--json]`: where each feature stands — latest Contract
// Version, unpublished draft edits, the Readiness Gate on the latest version and on the draft,
// Contract Ready and why not, open items, and each Role's current Step (CTRT-03, CTRT-07).
// `--json` also gives the repo's `language` (F6), so a skill never reads config.yaml itself.
// Read-only and information only: exit 0 whatever the Gate says, 2 when files are invalid.
// Readiness is recomputed from each snapshot against the Required Reviewers in config.yaml; no
// Sign-off is verified here, so no version is Ready yet (src/ready/contract-ready.ts). A Sign-off
// `review pull` saw is listed as "Sign-off seen (to be confirmed at merge)", never as Ready:
// only `ready --evidence` on a trusted fetch decides.

export interface StatusOptions {
  readonly json?: boolean;
  readonly contract?: boolean;
}

type DraftState = "unpublished" | "same" | "changed";

interface GateCount {
  readonly passed: boolean;
  readonly findings: number;
}

/** One feature's status; the key order here is the `--json` key order. */
interface FeatureStatus {
  readonly feature: string;
  readonly latestVersion: string | null;
  readonly contentHash: string | null;
  readonly draft: DraftState;
  readonly gate: {
    readonly latest: (GateCount & { readonly recorded: ReadinessSummary }) | null;
    readonly draft: GateCount;
  };
  readonly contractReady: ContractReady;
  /**
   * Reviewers whose Sign-off of the latest version `review pull` saw on the Review Surface
   * (`signoffs/*.yaml`, unverified). Advisory: never counted for Contract Ready.
   */
  readonly signoffsSeen: readonly string[];
  readonly open: {
    readonly openQuestions: number;
    readonly escalations: number;
    readonly defects: number;
  };
  readonly steps: Readonly<Record<Role, string | null>>;
  readonly contract?: string;
}

const NOT_PUBLISHED_REASON = "no Contract Version published";
const UNAVAILABLE = "status unavailable: fix the problems above first";
const NO_FEATURES = "no features";
const NO_STEP = "—";
const SIGNOFF_SEEN = "Sign-off seen (to be confirmed at merge)";
const OPEN_STATUS = "open";

/** The draft Contract; present because `status` refuses a repo with any invalid file. */
const draftOf = (feature: LoadedFeature): Contract =>
  (feature.contract as NonNullable<LoadedFeature["contract"]>).value;

/** Whether the draft hashes as the latest version, computed exactly as `publish` does. */
function draftState(feature: LoadedFeature, latest: ContractVersion | undefined): DraftState {
  if (latest === undefined) return "unpublished";
  const decisions = publishedDecisions(feature.decisions.map((source) => source.value));
  return versionHash(draftOf(feature), decisions) === latest.contentHash ? "same" : "changed";
}

function latestGate(
  latest: ContractVersion | undefined,
  entry: VersionReadiness | undefined,
): FeatureStatus["gate"]["latest"] {
  if (latest === undefined || entry === undefined) return null;
  return { passed: entry.gate.passed, findings: entry.gate.findings, recorded: latest.readiness };
}

/** Reviewers with an advisory Sign-off record of exactly the latest version and its hash. */
function signoffsSeen(feature: LoadedFeature, latest: ContractVersion | undefined): string[] {
  if (latest === undefined) return [];
  const seen = feature.signoffs
    .map((source) => source.value)
    .filter((s) => s.contractVersion === latest.version && s.contentHash === latest.contentHash)
    .map((s) => s.reviewerId);
  return [...new Set(seen)].sort();
}

function openCounts(feature: LoadedFeature): FeatureStatus["open"] {
  const isOpen = (source: { readonly value: { readonly status: string } }) =>
    source.value.status === OPEN_STATUS;
  return {
    openQuestions: draftOf(feature).openQuestions.filter((q) => q.resolvedBy == null).length,
    escalations: feature.escalations.filter(isOpen).length,
    defects: feature.defects.filter(isOpen).length,
  };
}

function stepsOf(feature: LoadedFeature): FeatureStatus["steps"] {
  const stepOf = (role: Role): string | null =>
    feature.states.find((source) => source.value.role === role)?.value.currentStep ?? null;
  return { BA: stepOf("BA"), DEV: stepOf("DEV"), Tester: stepOf("Tester") };
}

function featureStatus(
  feature: LoadedFeature,
  settings: {
    readonly language: Language;
    readonly reviewerIds: readonly string[];
    readonly tieBreaker: RequiredReviewer | undefined;
  },
  isContract: boolean,
) {
  const entry = readinessByVersion({
    versions: feature.versions,
    decisions: feature.decisions,
    signoffs: [],
    requiredReviewers: settings.reviewerIds,
    tieBreaker: settings.tieBreaker,
  }).at(-1);
  const latest = latestVersion(feature.versions.map((source) => source.value));
  const draftFindings = checkReadiness({ ...feature, tieBreaker: settings.tieBreaker }).length;
  const status: FeatureStatus = {
    feature: feature.id,
    latestVersion: latest?.version ?? null,
    contentHash: latest?.contentHash ?? null,
    draft: draftState(feature, latest),
    gate: {
      latest: latestGate(latest, entry),
      draft: { passed: draftFindings === 0, findings: draftFindings },
    },
    contractReady: entry?.ready ?? { ready: false, reasons: [NOT_PUBLISHED_REASON] },
    signoffsSeen: signoffsSeen(feature, latest),
    open: openCounts(feature),
    steps: stepsOf(feature),
  };
  if (!isContract) return status;
  return {
    ...status,
    contract: renderContract(latest?.contract ?? draftOf(feature), settings.language),
  };
}

// --- Text output ----------------------------------------------------------------------------------

const gateText = (gate: GateCount): string =>
  gate.passed ? "passed" : plural(gate.findings, "finding");

function versionLines(status: FeatureStatus): string[] {
  const { latestVersion: version, gate } = status;
  if (version === null) return ["  latest version: not published", "  draft: not published yet"];
  const draft =
    status.draft === "same" ? `same as ${version}` : `unpublished changes since ${version}`;
  const recorded = gate.latest === null ? [] : [gateLine(version, gate.latest)];
  return [
    `  latest version: ${version} (${status.contentHash ?? ""})`,
    `  draft: ${draft}`,
    ...recorded,
  ];
}

function gateLine(version: string, gate: GateCount & { readonly recorded: GateCount }): string {
  const recorded = `recorded at publish: ${gateText(gate.recorded)}`;
  return `  Readiness Gate on ${version}: ${gateText(gate)} (${recorded})`;
}

function openLine({ open }: FeatureStatus): string {
  const counts = [
    plural(open.openQuestions, "Open Question"),
    plural(open.escalations, "Escalation"),
    plural(open.defects, "Defect"),
  ];
  return `  open: ${counts.join(", ")}`;
}

function seenLine({ signoffsSeen: seen }: FeatureStatus): string[] {
  if (seen.length === 0) return [];
  return [`  ${SIGNOFF_SEEN}: ${seen.map(escapeControls).join(", ")}`];
}

function featureText(status: FeatureStatus): string {
  const { steps, contractReady } = status;
  const stepText = ROLES.map((role) => `${role} ${escapeControls(steps[role] ?? NO_STEP)}`);
  const lines = [
    escapeControls(status.feature),
    ...versionLines(status),
    `  Readiness Gate on draft: ${gateText(status.gate.draft)}`,
    `  Contract Ready: ${contractReady.ready ? "yes" : "no"}`,
    ...contractReady.reasons.map((reason) => `    - ${escapeControls(reason)}`),
    ...seenLine(status),
    openLine(status),
    `  current Step: ${stepText.join(", ")}`,
  ];
  if (status.contract === undefined) return `${lines.join("\n")}\n`;
  const heading = `  Contract ${status.latestVersion ?? "draft"}:`;
  // Rendered text keeps its line breaks; every line is escaped.
  const rendered = status.contract.split("\n").map(escapeControls).join("\n");
  return [...lines, heading, "", rendered].join("\n");
}

function textReport(statuses: readonly FeatureStatus[]): string {
  if (statuses.length === 0) return `${NO_FEATURES}\n`;
  return statuses.map(featureText).join("\n");
}

// --- Command --------------------------------------------------------------------------------------

export async function runStatus(
  featureId: string | undefined,
  options: StatusOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const repo = await loadRepoFor(featureId, isJson, context);
  if (typeof repo === "number") return repo;
  const refused = refuseInvalid(repo, isJson, context, UNAVAILABLE);
  if (refused !== undefined) return refused;
  // No invalid finding, so config.yaml loaded.
  const config = (repo.config as NonNullable<LoadedRepo["config"]>).value;
  const { language, requiredReviewers = [] } = config;
  const settings = {
    language,
    reviewerIds: requiredReviewers.map((reviewer) => reviewer.id),
    tieBreaker: tieBreakerOf(config),
  };
  const isContract = options.contract === true;
  const statuses = repo.features.map((feature) => featureStatus(feature, settings, isContract));
  const data = { language, features: statuses };
  context.writeOut(isJson ? jsonEnvelope(true, data, []) : textReport(statuses));
  return EXIT_OK;
}
