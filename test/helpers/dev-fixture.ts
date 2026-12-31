import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadYaml, stringifyYaml } from "../../src/io/yaml.ts";
import { Contract } from "../../src/schemas/contract.ts";
import type { ContractVersion } from "../../src/schemas/contract-version.ts";
import type { Decision } from "../../src/schemas/decision.ts";
import { buildVersion } from "../../src/version/publish.ts";
import type { RepoFiles } from "./temp-repo.ts";
import { CONFIG_YAML } from "./temp-repo.ts";

// A DEV repo for the `dev start|plan|resume` tests: the synthetic Contract as v1 (and, on
// request, v2 with a changed AC), an `origin` remote so commands emit sync plans, and the
// optional DEV state, Escalations and answering Decisions. The shared synthetic Contract fails
// the Readiness Gate, so DEV work is built on `passingContract`, which is derived from it.

export const FEATURE = "password-reset";
export const FEATURE_DIR = `.continuum/features/${FEATURE}`;
export const DEV_STATE = `${FEATURE_DIR}/state/dev.yaml`;
export const DEV_PLAN = `${FEATURE_DIR}/dev/plan.yaml`;
export const ESC_ID = "ESC-20261201-a1b2";
export const ESC_FILE = `${FEATURE_DIR}/escalations/${ESC_ID}.yaml`;
export const DEC_ID = "DEC-20261201-c3d4";
export const DEC_FILE = `${FEATURE_DIR}/decisions/${DEC_ID}.yaml`;
export const WITH_ORIGIN: RepoFiles = {
  ".git/config": '[remote "origin"]\n\turl = https://example.invalid/x.git\n',
};

const SYNTHETIC = fileURLToPath(
  new URL("../fixtures/synthetic/minimal-valid.yaml", import.meta.url),
);
const PUBLISHED_AT = new Date("2026-11-29T15:00:00Z");
const CHANGED_AC = "REQ-001.AC-02";

/** The shared synthetic Contract as it is: it fails the Readiness Gate with 4 findings. */
export async function failingContract(): Promise<Contract> {
  const loaded = loadYaml(await readFile(SYNTHETIC, "utf8"), Contract, "minimal-valid.yaml");
  if (!loaded.ok) throw new Error("synthetic contract does not load");
  return loaded.value;
}

/** The synthetic Contract with those 4 findings settled and every AC, Field and Message as is. */
export async function passingContract(): Promise<Contract> {
  const contract = await failingContract();
  return {
    ...contract,
    requirements: contract.requirements.map((requirement) => ({
      priority: "P1",
      independentTest: "Open an expired reset link and see it rejected",
      ...requirement,
      provenance: "confirmed",
      acceptanceCriteria: requirement.acceptanceCriteria.map((ac) => ({
        ...ac,
        provenance: "confirmed",
      })),
    })),
    openQuestions: [],
  };
}

function withChangedAc(contract: Contract): Contract {
  return {
    ...contract,
    requirements: contract.requirements.map((requirement) => ({
      ...requirement,
      acceptanceCriteria: requirement.acceptanceCriteria.map((ac) =>
        ac.id === CHANGED_AC ? { ...ac, response: "show MSG-001 and send no email at all" } : ac,
      ),
    })),
  };
}

export function build(
  contract: Contract,
  history: ContractVersion[],
  decisions: Decision[] = [],
): ContractVersion {
  const built = buildVersion({
    contract,
    decisions,
    history,
    readiness: { passed: true, findings: 0 },
    now: PUBLISHED_AT,
  });
  if ("refused" in built) throw new Error("fixture versions must differ");
  return built;
}

export interface DevFixtureOptions {
  /** Publish v2 (a Change to REQ-001.AC-02) after v1. */
  readonly v2?: boolean;
  /** Publish no version at all. */
  readonly noVersion?: boolean;
  /** v1 fails the Readiness Gate although it records a pass; v2, when published, passes. */
  readonly failsReadiness?: boolean;
  readonly origin?: boolean;
  /** `state/dev.yaml` text. */
  readonly state?: string;
  readonly extra?: RepoFiles;
}

export function devState(step: string, extra: { version?: string; phase?: string } = {}): string {
  const { version = "v1", phase } = extra;
  return [
    "schemaVersion: 1",
    "role: DEV",
    `feature: ${FEATURE}`,
    "workflow: dev",
    `currentStep: ${step}`,
    `contractVersion: ${version}`,
    ...(phase === undefined ? [] : [`currentPhase: ${phase}`]),
    "gateResults: []",
    "",
  ].join("\n");
}

export function escalationYaml(
  status: "open" | "answered",
  extra: { step?: string; id?: string } = {},
): string {
  const { step = "implement", id = ESC_ID } = extra;
  return [
    "schemaVersion: 1",
    `id: ${id}`,
    `feature: ${FEATURE}`,
    "raisedBy: DEV",
    "ownerRole: BA",
    "question: Should a used reset link stay valid?",
    "origin:",
    `  step: ${step}`,
    "  gate: phase-review",
    "relatesTo: [REQ-001.AC-01]",
    "contractVersion: v1",
    `status: ${status}`,
    ...(status === "answered" ? ["answer: No.", `resolvedBy: ${DEC_ID}`] : []),
    "createdAt: 2026-12-01T08:00:00Z",
    "",
  ].join("\n");
}

export function decisionYaml(answers: readonly string[] = [ESC_ID]): string {
  return [
    "schemaVersion: 1",
    `id: ${DEC_ID}`,
    `feature: ${FEATURE}`,
    "what: A used reset link stops working at once.",
    "raisedBy: DEV",
    "decidedBy: BA",
    "why: Single-use links are safer.",
    "createdAt: 2026-12-01T09:00:00Z",
    "provenance: confirmed",
    `answers: [${answers.join(", ")}]`,
    "",
  ].join("\n");
}

/** The files of a DEV repo; add `extra` for state, Escalations and Decisions. */
export async function devRepoFiles(options: DevFixtureOptions = {}): Promise<RepoFiles> {
  const contract = await (options.failsReadiness === true ? failingContract() : passingContract());
  const versions: Record<string, string> = {};
  if (options.noVersion !== true) {
    const v1 = build(contract, []);
    versions[`${FEATURE_DIR}/versions/v1.yaml`] = stringifyYaml(v1);
    if (options.v2 === true) {
      versions[`${FEATURE_DIR}/versions/v2.yaml`] = stringifyYaml(
        build(withChangedAc(await passingContract()), [v1]),
      );
    }
  }
  return {
    ".continuum/config.yaml": CONFIG_YAML,
    [`${FEATURE_DIR}/contract.yaml`]: stringifyYaml(contract),
    ...versions,
    ...(options.origin === false ? {} : WITH_ORIGIN),
    ...(options.state === undefined ? {} : { [DEV_STATE]: options.state }),
    ...options.extra,
  };
}

/** A plan that covers every AC of the synthetic Contract. */
export const COVERING_PLAN = `schemaVersion: 1
feature: ${FEATURE}
contractVersion: v1
phases:
  - id: P1
    title: Request a reset link
    acs: [REQ-001.AC-01, REQ-001.AC-02]
  - id: P2
    title: Links expire
    acs: [REQ-002.AC-01]
`;

export const fileOf = (root: string, file: string): string => join(root, ...file.split("/"));
