import { classifyVersions } from "../diff/classify.ts";
import type { Classification } from "../diff/classify.ts";
import type { LoadedFile } from "../gate/integrity.ts";
import { checkReadiness } from "../gate/readiness.ts";
import { plural } from "../render/plural.ts";
import type { RequiredReviewer } from "../schemas/config.ts";
import type { Contract } from "../schemas/contract.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import { decisionHash, versionName, versionNumber } from "../version/publish.ts";

// Contract Ready (CTRT-07, SC3): a Contract Version is Ready when the Readiness Gate passes on
// it and every Required Reviewer has a verified Sign-off of that exact version and hash. Pure.
//
// - The Gate is recomputed from the snapshot and the Decisions it lists, never read from the
//   stored `readiness` summary (an agent can write that file).
// - A Sign-off counts only as a `VerifiedSignoff`, a branded type that only the factory in
//   src/review/signoff-verify.ts constructs, from raw Review Surface evidence fetched by CI or the
//   DEV. A repo Sign-off record can never make anything Ready.
// - A version that is not Ready on its own inherits Contract Ready from v(N-1) when v(N-1) is
//   Ready, its own Gate passes and every difference is a Clarification (GATE 1 decision 1).

/**
 * The brand of a `VerifiedSignoff`. Only src/review/signoff-verify.ts may import it, and nothing
 * may cast to the type: test/ready/verified-signoff-guard.test.ts fails otherwise.
 */
export const VERIFIED_SIGNOFF: unique symbol = Symbol("VerifiedSignoff");

/**
 * A Sign-off confirmed on the Review Surface, made only by `verifySignoffs`. The brand is also
 * checked at run time: a symbol key never survives JSON, YAML or a spread of a parsed file, so an
 * object read from a file never counts, whatever a cast says (review M2).
 */
export interface VerifiedSignoff {
  readonly reviewerId: string;
  readonly contractVersion: string;
  readonly contentHash: string;
  readonly [VERIFIED_SIGNOFF]: true;
}

/** The Readiness Gate recomputed on one published snapshot. */
export interface SnapshotGate {
  readonly passed: boolean;
  /** Readiness Gate findings on the snapshot's contract. */
  readonly findings: number;
  /** Why the listed Decisions could not all be used (missing or changed since publish). */
  readonly reasons: readonly string[];
}

export interface ContractReady {
  readonly ready: boolean;
  readonly reasons: readonly string[];
}

export interface ContractReadyInput {
  readonly version: { readonly version: string; readonly contentHash: string };
  readonly gate: SnapshotGate;
  readonly signoffs: readonly VerifiedSignoff[];
  /** Reviewer slugs; from config in Phase 4. */
  readonly requiredReviewers: readonly string[];
}

export const NO_REQUIRED_REVIEWERS = "no Required Reviewers configured";
export const SIGNOFF_VERIFICATION_LATER =
  "a Sign-off counts only when `continuum ready --evidence` verifies it on the Review Surface";
export const CLARIFICATION_ONLY = (previous: string): string =>
  `inherits Contract Ready from ${previous}: Clarification only`;

const q = (value: string): string => JSON.stringify(value);

interface ListedDecisions {
  readonly usable: readonly LoadedFile<Decision>[];
  readonly reasons: readonly string[];
}

/** The snapshot's listed Decisions that still hash as published, plus why any could not be used. */
function listedDecisions(
  version: ContractVersion,
  decisions: readonly LoadedFile<Decision>[],
): ListedDecisions {
  const byId = new Map(decisions.map((file) => [file.value.id, file]));
  return version.decisions.reduce<ListedDecisions>(
    (acc, listed) => {
      const file = byId.get(listed.id);
      if (file === undefined) {
        const reason = `${version.version} lists ${listed.id}, which is missing from decisions/`;
        return { ...acc, reasons: [...acc.reasons, reason] };
      }
      if (decisionHash(file.value) !== listed.contentHash) {
        const reason = `${listed.id} has changed since ${version.version} was published`;
        return { ...acc, reasons: [...acc.reasons, reason] };
      }
      return { ...acc, usable: [...acc.usable, file] };
    },
    { usable: [], reasons: [] },
  );
}

/** Runs the Readiness Gate on a version's snapshot; findings point into its `contract` key. */
export function snapshotGate(
  version: LoadedFile<ContractVersion>,
  decisions: readonly LoadedFile<Decision>[],
  tieBreaker?: RequiredReviewer,
): SnapshotGate {
  const { usable, reasons } = listedDecisions(version.value, decisions);
  const contract: LoadedFile<Contract> = {
    file: version.file,
    value: version.value.contract,
    locate: (path, target) => version.locate(["contract", ...path], target),
  };
  const findings = checkReadiness({ contract, decisions: usable, tieBreaker }).length;
  return { passed: findings === 0 && reasons.length === 0, findings, reasons };
}

function gateReasons(version: string, gate: SnapshotGate): string[] {
  if (gate.findings === 0) return [...gate.reasons];
  const summary = `Readiness Gate fails on ${version}: ${plural(gate.findings, "finding")}`;
  return [summary, ...gate.reasons];
}

/** Whether a value carries the brand only `verifySignoffs` sets; checked at run time. */
export function isVerifiedSignoff(value: unknown): value is VerifiedSignoff {
  return (
    typeof value === "object" &&
    value !== null &&
    Object.getOwnPropertyDescriptor(value, VERIFIED_SIGNOFF)?.value === true
  );
}

const signs =
  (input: ContractReadyInput, reviewer: string) =>
  (signoff: VerifiedSignoff): boolean =>
    isVerifiedSignoff(signoff) &&
    signoff.reviewerId === reviewer &&
    signoff.contractVersion === input.version.version &&
    signoff.contentHash === input.version.contentHash;

function signoffReasons(input: ContractReadyInput): string[] {
  const { version } = input.version;
  const missing = input.requiredReviewers
    .filter((reviewer) => !input.signoffs.some(signs(input, reviewer)))
    .map((reviewer) => `no verified Sign-off from ${q(reviewer)} for ${version}`);
  const reasons = input.requiredReviewers.length === 0 ? [NO_REQUIRED_REVIEWERS] : missing;
  return reasons.length === 0 ? [] : [...reasons, SIGNOFF_VERIFICATION_LATER];
}

/** Ready when the recomputed Gate passes and every Required Reviewer has a verified Sign-off. */
export function isContractReady(input: ContractReadyInput): ContractReady {
  const reasons = [...gateReasons(input.version.version, input.gate), ...signoffReasons(input)];
  return { ready: reasons.length === 0, reasons };
}

// --- The version chain ----------------------------------------------------------------------------

/** What Contract Ready needs from the diff: the overall outcome between two versions. */
export type Classify = (
  from: Contract,
  to: Contract,
  decisions: readonly Decision[],
  refs: { from: string; to: string },
) => Pick<Classification, "overall">;

export interface ChainInput {
  /** Published versions of one feature, in any order. */
  readonly versions: readonly LoadedFile<ContractVersion>[];
  /** Every Decision file of the feature (snapshot Decisions and classification Decisions). */
  readonly decisions: readonly LoadedFile<Decision>[];
  readonly signoffs: readonly VerifiedSignoff[];
  readonly requiredReviewers: readonly string[];
  /** The configured tie-breaker; a reviewer-conflict must then be decided by them (REV-06). */
  readonly tieBreaker?: RequiredReviewer | undefined;
}

export interface VersionReadiness {
  readonly version: string;
  readonly contentHash: string;
  readonly gate: SnapshotGate;
  readonly ready: ContractReady;
}

interface Step {
  readonly value: ContractVersion;
  readonly entry: VersionReadiness;
}

/** Contract Ready for `current`, inheriting from `previous` when only Clarifications differ. */
function inherit(
  current: Step,
  previous: Step | undefined,
  decisions: readonly Decision[],
  classify: Classify,
): ContractReady {
  const own = current.entry.ready;
  if (own.ready || !current.entry.gate.passed) return own;
  const expected = versionName(versionNumber(current.value.version) - 1);
  if (previous?.value.version !== expected || !previous.entry.ready.ready) return own;
  const refs = { from: previous.value.version, to: current.value.version };
  const { overall } = classify(previous.value.contract, current.value.contract, decisions, refs);
  if (overall !== "change") return { ready: true, reasons: [CLARIFICATION_ONLY(refs.from)] };
  const change = `${refs.to} has a Change from ${refs.from}: it needs a fresh Sign-off`;
  return { ready: false, reasons: [...own.reasons, change] };
}

/** Contract Ready for every version, oldest first, with Clarification inheritance down the chain. */
export function readinessByVersion(
  input: ChainInput,
  classify: Classify = classifyVersions,
): VersionReadiness[] {
  const decisions = input.decisions.map((file) => file.value);
  const sorted = [...input.versions].sort(
    (a, b) => versionNumber(a.value.version) - versionNumber(b.value.version),
  );
  const steps = sorted.reduce<readonly Step[]>((done, file) => {
    const { version, contentHash } = file.value;
    const gate = snapshotGate(file, input.decisions, input.tieBreaker);
    const ready = isContractReady({ ...input, version: { version, contentHash }, gate });
    const step = { value: file.value, entry: { version, contentHash, gate, ready } };
    const inherited = inherit(step, done.at(-1), decisions, classify);
    return [...done, { value: file.value, entry: { ...step.entry, ready: inherited } }];
  }, []);
  return steps.map((step) => step.entry);
}
