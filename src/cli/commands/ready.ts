import { join } from "node:path";
import type { Finding } from "../../gate/report.ts";
import type { LoadedFeature, LoadedRepo } from "../../io/repo.ts";
import { loadYaml } from "../../io/yaml.ts";
import type { ContractReady } from "../../ready/contract-ready.ts";
import type { Classify } from "../../ready/contract-ready.ts";
import { readinessByVersion } from "../../ready/contract-ready.ts";
import { classifyVersions } from "../../diff/classify.ts";
import type { DcEvidence } from "../../review/evidence/dc-rest.ts";
import { parseDcEvidence } from "../../review/evidence/dc-rest.ts";
import type { EvidenceFinding } from "../../review/signoff-verify.ts";
import { verifySignoffs } from "../../review/signoff-verify.ts";
import { Config } from "../../schemas/config.ts";
import type { ContractVersion } from "../../schemas/contract-version.ts";
import type { ReviewState } from "../../schemas/review-state.ts";
import { canonicalize } from "../../version/canonical.ts";
import { latestVersion, versionNumber } from "../../version/publish.ts";
import type { CliContext } from "../context.ts";
import { EXIT_GATE_FAILED, EXIT_OK } from "../exit-codes.ts";
import { loadFeature, refuseInvalid } from "../load-feature.ts";
import { escapeControls, jsonEnvelope, loadErrorToFinding } from "../output.ts";
import { tieBreakerOf } from "./check.ts";
import type { Output } from "./review/input.ts";
import { readFileInput, refuseFindings, refuseUsage } from "./review/input.ts";

// `continuum ready <feature> [version] --evidence <dir> [--trusted-config <file>] [--json]`
// (REV-05, SC3, HND-01): Contract Ready of a Contract Version (default: the latest) from the raw
// Confluence Data Center REST responses that CI or the DEV fetched, never the BA's agent:
// `<dir>/page.json`, `<dir>/comments.json` and `<dir>/versions.json`.
//
// The BA's agent writes the PR branch, so the trusted check does not trust it (review M1):
// `requiredReviewers`, `tieBreaker` and `review` come only from `--trusted-config`, the base
// branch's `config.yaml` (`git show <base>:.continuum/config.yaml`). When the PR head's values
// differ, the result is `ready/config-changed`. Without `--trusted-config` the result is advisory
// and never printed as "Ready to merge". Read-only. Exit 0 Ready, 1 not Ready, 2 an unreadable or
// invalid file, 3 a usage error.

export interface ReadyOptions {
  readonly evidence: string;
  readonly trustedConfig?: string;
  readonly json?: boolean;
}

const NOT_CHECKED = "Contract Ready not checked: fix the problems above first";
const EVIDENCE_FILES = ["page.json", "comments.json", "versions.json"] as const;
/** The config keys the trusted check reads only from the base branch (review M1). */
const TRUSTED_KEYS = ["requiredReviewers", "tieBreaker", "review"] as const;
const READY_TO_MERGE = "Ready to merge";
const ADVISORY = "yes, advisory only: without --trusted-config this is not a merge decision";

export interface ReadyError {
  readonly rule: string;
  readonly message: string;
}

type Read<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly exit: number };

const q = (value: string): string => JSON.stringify(value);

/** The version to check: as named, else the latest; or the usage error. */
function versionToCheck(
  feature: LoadedFeature,
  name: string | undefined,
): ContractVersion | ReadyError {
  const all = feature.versions.map((source) => source.value);
  const found = name === undefined ? latestVersion(all) : all.find((v) => v.version === name);
  if (found !== undefined) return found;
  if (name === undefined) {
    const message = `feature ${q(feature.id)} has no published version; run publish first`;
    return { rule: "usage/no-version", message };
  }
  const message = `unknown version ${q(name)}: no versions/${name}.yaml in feature ${q(feature.id)}`;
  return { rule: "usage/unknown-version", message };
}

/** The trusted config keys whose PR-head value differs from the base branch's. */
function configChanges(head: Config, base: Config): ReadyError[] {
  const differs = (key: (typeof TRUSTED_KEYS)[number]) =>
    canonicalize(head[key] ?? null) !== canonicalize(base[key] ?? null);
  return TRUSTED_KEYS.filter(differs).map((key) => ({
    rule: "ready/config-changed",
    message: `${key} in config.yaml differs from the base branch: change it in its own pull request, merged by a DEV first`,
  }));
}

/** The base branch's config, or the PR head's when none is given; exit 2 when it is invalid. */
async function trustedConfig(
  path: string | undefined,
  head: Config,
  output: Output,
): Promise<Read<Config>> {
  if (path === undefined) return { ok: true, value: head };
  const read = await readFileInput(path, output.context);
  if (read.kind === "failed") {
    return { ok: false, exit: refuseFindings(output, [read.finding], NOT_CHECKED) };
  }
  const loaded = loadYaml(read.text, Config, read.label);
  if (loaded.ok) return { ok: true, value: loaded.value };
  const findings: Finding[] = loaded.errors.map(loadErrorToFinding);
  return { ok: false, exit: refuseFindings(output, findings, NOT_CHECKED) };
}

/** The three evidence responses parsed; a file that is not JSON or not DC REST is a reason. */
async function readEvidence(dir: string, output: Output): Promise<Read<DcEvidence | ReadyError>> {
  const values: unknown[] = [];
  for (const name of EVIDENCE_FILES) {
    const read = await readFileInput(join(dir, name), output.context);
    if (read.kind === "failed") {
      return { ok: false, exit: refuseFindings(output, [read.finding], NOT_CHECKED) };
    }
    try {
      values.push(JSON.parse(read.text) as unknown);
    } catch {
      const message = `${read.label} is not JSON: save the raw REST response as it came`;
      return { ok: true, value: { rule: "ready/evidence-invalid", message } };
    }
  }
  const [page, comments, versions] = values;
  const parsed = parseDcEvidence(page, comments, versions);
  if (parsed.ok) return { ok: true, value: parsed.value };
  const message = parsed.errors.join("; ");
  return { ok: true, value: { rule: "ready/evidence-invalid", message } };
}

const asError = (finding: EvidenceFinding): ReadyError => ({
  rule: finding.rule,
  message:
    finding.reviewerId === undefined
      ? finding.message
      : `${finding.reviewerId}: ${finding.message}`,
});

interface Verified {
  readonly signoffs: ReturnType<typeof verifySignoffs>["signoffs"];
  /** Why the checked version's Sign-offs did not all verify. */
  readonly findings: readonly EvidenceFinding[];
}

/**
 * Verifies every version up to the checked one that the page showed, each inside the time the
 * page showed it, so Clarification-only inheritance works on verified Sign-offs.
 */
function verifyChain(
  feature: LoadedFeature,
  checked: ContractVersion,
  review: ReviewState,
  config: Config,
  evidence: DcEvidence,
): Verified {
  const shown = feature.versions
    .map((source) => source.value)
    .filter((v) => versionNumber(v.version) <= versionNumber(checked.version))
    .filter((v) => review.publications.some((p) => p.contractVersion === v.version));
  const results = shown.map((v) => ({
    version: v.version,
    result: verifySignoffs({
      feature: feature.id,
      version: { version: v.version, contentHash: v.contentHash },
      review,
      reviewers: config.requiredReviewers ?? [],
      evidence,
    }),
  }));
  const own = results.find((r) => r.version === checked.version)?.result;
  return { signoffs: results.flatMap((r) => r.result.signoffs), findings: own?.findings ?? [] };
}

/** The `--json` data; the key order here is the output's key order. */
export interface ReadyData {
  readonly feature: string;
  readonly version: string;
  readonly ready: boolean;
  /** Whether the reviewers came from `--trusted-config`; only then is `ready` a merge decision. */
  readonly trusted: boolean;
  /** Reviewer IDs with a verified Sign-off of this version. */
  readonly verified: readonly string[];
  readonly reasons: readonly string[];
}

export interface Decided {
  readonly data: ReadyData;
  readonly errors: readonly ReadyError[];
}

interface Inputs {
  readonly feature: LoadedFeature;
  readonly checked: ContractVersion;
  readonly review: ReviewState;
  readonly head: Config;
  readonly base: Config;
  readonly evidence: DcEvidence | ReadyError;
  readonly trusted: boolean;
}

/**
 * Clarification-only inheritance on the default classification table only (review W2 H1). A
 * classification Decision is a repo file the BA's agent writes on the pull request, so it could
 * downgrade a Change to a Clarification and inherit Ready from a version no reviewer saw. Here
 * every Change needs a fresh Sign-off; a downgrade backed by the Review Surface is deferred.
 */
const defaultTableOnly: Classify = (from, to, _decisions, refs) =>
  classifyVersions(from, to, [], refs);

function decide(inputs: Inputs): Decided {
  const { feature, checked, base, evidence, trusted } = inputs;
  const changed = trusted ? configChanges(inputs.head, base) : [];
  const isParsed = !("rule" in evidence);
  const verified: Verified = isParsed
    ? verifyChain(feature, checked, inputs.review, base, evidence)
    : { signoffs: [], findings: [] };
  const entry = readinessByVersion(
    {
      versions: feature.versions,
      decisions: feature.decisions,
      signoffs: verified.signoffs,
      requiredReviewers: (base.requiredReviewers ?? []).map((reviewer) => reviewer.id),
      tieBreaker: tieBreakerOf(base),
    },
    defaultTableOnly,
  ).find((e) => e.version === checked.version);
  // The checked version is one of the feature's versions, so it has an entry.
  const contractReady = entry?.ready as ContractReady;
  const ready = contractReady.ready && changed.length === 0;
  const evidenceErrors = !isParsed
    ? [evidence]
    : contractReady.ready
      ? []
      : verified.findings.map(asError);
  const own = verified.signoffs.filter((s) => s.contractVersion === checked.version);
  const data: ReadyData = {
    feature: feature.id,
    version: checked.version,
    ready,
    trusted,
    verified: own.map((s) => s.reviewerId),
    reasons: contractReady.reasons,
  };
  return { data, errors: [...changed, ...evidenceErrors] };
}

function verdict(data: ReadyData): string {
  if (!data.ready) return "no";
  return data.trusted ? READY_TO_MERGE : ADVISORY;
}

function textReport({ data, errors }: Decided): string {
  const verified = data.verified.length === 0 ? "none" : data.verified.join(", ");
  const lines = [
    `${escapeControls(data.feature)} ${data.version}: Contract Ready: ${verdict(data)}`,
    `  verified Sign-off: ${escapeControls(verified)}`,
    ...errors.map((error) => `  ${error.rule}: ${escapeControls(error.message)}`),
    ...(data.ready ? [] : data.reasons.map((reason) => `    - ${escapeControls(reason)}`)),
  ];
  return `${lines.join("\n")}\n`;
}

export interface ReadyDecision {
  readonly repo: LoadedRepo;
  readonly feature: LoadedFeature;
  readonly checked: ContractVersion;
  readonly review: ReviewState;
  /** The trusted config: the base branch's when given, else the PR head's. */
  readonly config: Config;
  readonly decided: Decided;
}

/** Decides Contract Ready for a feature, or the exit code after writing why it could not. */
export async function decideReady(
  featureId: string,
  versionName: string | undefined,
  options: ReadyOptions,
  output: Output,
): Promise<ReadyDecision | number> {
  const { context, isJson } = output;
  const loaded = await loadFeature(featureId, isJson, context);
  if (typeof loaded === "number") return loaded;
  const { repo, feature } = loaded;
  const refused = refuseInvalid(repo, isJson, context, NOT_CHECKED);
  if (refused !== undefined) return refused;
  const review = feature.reviewState?.value;
  if (review === undefined) {
    const message = `feature ${q(feature.id)} has no state/review.yaml: publish it for review and run review record first`;
    return refuseUsage(output, "usage/no-review-state", message);
  }
  const checked = versionToCheck(feature, versionName);
  if ("rule" in checked) return refuseUsage(output, checked.rule, checked.message);
  // No invalid finding, so config.yaml loaded.
  const head = (repo.config as NonNullable<typeof repo.config>).value;
  const base = await trustedConfig(options.trustedConfig, head, output);
  if (!base.ok) return base.exit;
  const evidence = await readEvidence(options.evidence, output);
  if (!evidence.ok) return evidence.exit;
  const trusted = options.trustedConfig !== undefined;
  const inputs = {
    feature,
    checked,
    review,
    head,
    base: base.value,
    evidence: evidence.value,
    trusted,
  };
  return { repo, feature, checked, review, config: base.value, decided: decide(inputs) };
}

export async function runReady(
  featureId: string,
  versionName: string | undefined,
  options: ReadyOptions,
  context: CliContext,
): Promise<number> {
  const isJson = options.json === true;
  const decision = await decideReady(featureId, versionName, options, { context, isJson });
  if (typeof decision === "number") return decision;
  const { decided } = decision;
  context.writeOut(
    isJson ? jsonEnvelope(decided.data.ready, decided.data, decided.errors) : textReport(decided),
  );
  return decided.data.ready ? EXIT_OK : EXIT_GATE_FAILED;
}
