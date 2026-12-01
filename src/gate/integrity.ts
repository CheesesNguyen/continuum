import { checkClassifications } from "../diff/overrides.ts";
import { isValidItemIdDate } from "../ids/item-id.ts";
import { FeatureId } from "../schemas/common.ts";
import type { CommentLedger } from "../schemas/comment-ledger.ts";
import type { Contract } from "../schemas/contract.ts";
import type { ContractVersion } from "../schemas/contract-version.ts";
import type { Decision } from "../schemas/decision.ts";
import type { Defect } from "../schemas/defect.ts";
import type { DevPlan } from "../schemas/dev-plan.ts";
import type { Escalation } from "../schemas/escalation.ts";
import type { ReviewState } from "../schemas/review-state.ts";
import type { SignoffRecord } from "../schemas/signoff.ts";
import type { TestRun } from "../schemas/test-run.ts";
import type { TestSpec } from "../schemas/test-spec.ts";
import type { WorkflowState } from "../schemas/workflow-state.ts";
import { DEV_STEPS, TESTER_STEPS } from "../schemas/workflow-state.ts";
import { checkReview, checkSignoffs, checkVersions } from "../version/integrity.ts";
import { BA_STEPS } from "../workflow/ba-steps.ts";
import type { Finding } from "./report.ts";
import { sortFindings } from "./report.ts";
import { checkDecisionDates } from "./decision-dates.ts";

// Structural integrity of one feature folder: IDs are unique and well placed, files are where
// their content says they belong, and references point at something. Pure: the loader hands in
// parsed values plus a position lookup per file. Completeness is the Readiness Gate's job.

export interface SourcePosition {
  readonly line: number;
  readonly column: number;
}

/** Finds where a value path lives in the file (the nearest existing parent when it is absent). */
export type Locate = (path: readonly PropertyKey[], target?: "value" | "key") => SourcePosition;

export interface LoadedFile<T> {
  /** Repo-relative path with `/` separators. */
  readonly file: string;
  readonly value: T;
  readonly locate: Locate;
}

export interface FeatureInput {
  /** The folder name under `.continuum/features/`. */
  readonly id: string;
  /** The folder, repo-relative. */
  readonly dir: string;
  readonly contract?: LoadedFile<Contract> | undefined;
  readonly decisions: readonly LoadedFile<Decision>[];
  readonly escalations: readonly LoadedFile<Escalation>[];
  readonly defects: readonly LoadedFile<Defect>[];
  readonly signoffs: readonly LoadedFile<SignoffRecord>[];
  readonly states: readonly LoadedFile<WorkflowState>[];
  readonly testSpec?: LoadedFile<TestSpec> | undefined;
  /** Published Contract Versions, in any order; absent is the same as none. */
  readonly versions?: readonly LoadedFile<ContractVersion>[];
  /** `state/review.yaml` and `review/comments.yaml` (Phase 4); absent is the same as none. */
  readonly reviewState?: LoadedFile<ReviewState> | undefined;
  readonly commentLedger?: LoadedFile<CommentLedger> | undefined;
  /** `dev/plan.yaml` (Phase 5); absent is the same as none. */
  readonly devPlan?: LoadedFile<DevPlan> | undefined;
  /** `test-runs/RUN-*.yaml` (Phase 6); absent is the same as none. */
  readonly testRuns?: readonly LoadedFile<TestRun>[];
  /**
   * Sources (`contract`, `decisions`, `escalations`, …) with a file that failed to load. A
   * reference into such a source is not checked, since its target may be in the broken file.
   */
  readonly failed: ReadonlySet<string>;
}

type Path = readonly PropertyKey[];

interface IdAt {
  readonly id: string;
  readonly path: Path;
}

/** Quotes a value from a user file, so control characters in it arrive escaped. */
const q = (value: string): string => JSON.stringify(value);

function at<T>(source: LoadedFile<T>, path: Path, rule: string, message: string, itemId?: string) {
  const finding: Finding = {
    rule,
    kind: "invalid",
    file: source.file,
    ...source.locate(path),
    message,
  };
  return itemId === undefined ? finding : { ...finding, itemId };
}

// --- Contract ---------------------------------------------------------------------------------

/** Every item ID in the Contract with its path, in document order. */
function contractIds(contract: Contract): IdAt[] {
  const requirementIds = contract.requirements.flatMap((requirement, i) => [
    { id: requirement.id, path: ["requirements", i, "id"] },
    ...(requirement.fields ?? []).map((field, j) => ({
      id: field.id,
      path: ["requirements", i, "fields", j, "id"],
    })),
    ...requirement.acceptanceCriteria.map((ac, j) => ({
      id: ac.id,
      path: ["requirements", i, "acceptanceCriteria", j, "id"],
    })),
  ]);
  const listed = (key: "messages" | "supportingMaterial" | "openQuestions") =>
    contract[key].map((item, i) => ({ id: item.id, path: [key, i, "id"] }));
  return [
    ...requirementIds,
    ...listed("messages"),
    ...listed("supportingMaterial"),
    ...listed("openQuestions"),
  ];
}

function duplicateIds(source: LoadedFile<Contract>): Finding[] {
  const ids = contractIds(source.value);
  return ids.flatMap((entry, index) => {
    const first = ids.find((other) => other.id === entry.id);
    if (first === undefined || ids.indexOf(first) === index) return [];
    const firstLine = source.locate(first.path).line;
    const message = `duplicate ID ${q(entry.id)}; first used at line ${String(firstLine)}`;
    return [at(source, entry.path, "integrity/duplicate-id", message, entry.id)];
  });
}

function idPrefixes(source: LoadedFile<Contract>): Finding[] {
  return source.value.requirements.flatMap((requirement, i) => {
    const children = [
      ...(requirement.fields ?? []).map((f, j) => ({ id: f.id, path: ["fields", j, "id"] })),
      ...requirement.acceptanceCriteria.map((ac, j) => ({
        id: ac.id,
        path: ["acceptanceCriteria", j, "id"],
      })),
    ];
    return children
      .filter((child) => !child.id.startsWith(`${requirement.id}.`))
      .map((child) => {
        const message = `${q(child.id)} is listed under ${q(requirement.id)}, so its ID must start with ${q(`${requirement.id}.`)}`;
        const path = ["requirements", i, ...child.path];
        return at(source, path, "integrity/id-prefix", message, child.id);
      });
  });
}

function featureIdMatches(source: LoadedFile<Contract>, folder: string): Finding[] {
  const id = source.value.feature.id;
  if (id === folder) return [];
  const message = `feature.id is ${q(id)} but the folder is ${q(folder)}; they must match`;
  return [at(source, ["feature", "id"], "integrity/feature-id", message)];
}

function contractChecks(feature: FeatureInput): Finding[] {
  const { contract } = feature;
  if (contract === undefined) return [];
  return [
    ...duplicateIds(contract),
    ...idPrefixes(contract),
    ...featureIdMatches(contract, feature.id),
  ];
}

function folderName(feature: FeatureInput): Finding[] {
  const parsed = FeatureId.safeParse(feature.id);
  if (parsed.success) return [];
  const reason = parsed.error.issues.map((issue) => issue.message).join("; ");
  const message = `feature folder ${q(feature.id)} is not a valid feature ID: ${reason}`;
  return [{ rule: "integrity/feature-folder-name", kind: "invalid", file: feature.dir, message }];
}

// --- Where each file is stored ------------------------------------------------------------------

function baseName(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

function wrongFileName(
  source: LoadedFile<unknown>,
  expected: string,
  subject: string,
  path: Path,
  itemId?: string,
): Finding[] {
  const name = baseName(source.file);
  if (name === expected) return [];
  const message = `${subject} must be stored as ${q(expected)}, not ${q(name)}`;
  return [at(source, path, "integrity/file-name", message, itemId)];
}

function wrongFeature(
  source: LoadedFile<{ readonly feature: string }>,
  folder: string,
  subject: string,
  itemId?: string,
): Finding[] {
  const { feature } = source.value;
  if (feature === folder) return [];
  const message = `${subject} has feature ${q(feature)} but is stored under feature ${q(folder)}`;
  return [at(source, ["feature"], "integrity/wrong-feature", message, itemId)];
}

const ITEM_ID_DATE = /^[A-Z]{3}-(\d{4})(\d{2})(\d{2})-[0-9a-f]{4}$/;

function itemIdDate(source: LoadedFile<{ readonly id: string }>): Finding[] {
  const { id } = source.value;
  if (isValidItemIdDate(id)) return [];
  const message = `${q(id)}: ${id.replace(ITEM_ID_DATE, "$1-$2-$3")} is not a real calendar date`;
  return [at(source, ["id"], "integrity/item-id-date", message, id)];
}

type ItemFile = LoadedFile<{ readonly id: string; readonly feature: string }>;

/** Decision, Escalation, Defect: file name is `<id>.yaml`, feature is the folder, date exists. */
function itemPlacement(source: ItemFile, label: string, folder: string): Finding[] {
  const { id } = source.value;
  const subject = `${label} ${q(id)}`;
  return [
    ...wrongFileName(source, `${id}.yaml`, subject, ["id"], id),
    ...wrongFeature(source, folder, subject, id),
    ...itemIdDate(source),
  ];
}

function statePlacement(source: LoadedFile<WorkflowState>, folder: string): Finding[] {
  const { role } = source.value;
  const subject = `Workflow state for role ${q(role)}`;
  return [
    ...wrongFileName(source, `${role.toLowerCase()}.yaml`, subject, ["role"]),
    ...wrongFeature(source, folder, subject),
  ];
}

/** The Steps a Role's `currentStep` must be one of (F1, Phase 5, Phase 6). */
const STEPS_BY_ROLE: Readonly<Record<WorkflowState["role"], readonly string[]>> = {
  BA: BA_STEPS,
  DEV: DEV_STEPS,
  Tester: TESTER_STEPS,
};

/** A state's `currentStep` must be one of its Role's Steps. */
function knownStep(source: LoadedFile<WorkflowState>): Finding[] {
  const { role, currentStep } = source.value;
  const steps = STEPS_BY_ROLE[role];
  if (steps.includes(currentStep)) return [];
  const message = `currentStep ${q(currentStep)} is not a ${role} Step; use one of ${steps.join(", ")}`;
  return [at(source, ["currentStep"], "state/unknown-step", message)];
}

function placement(feature: FeatureInput): Finding[] {
  const folder = feature.id;
  const { testSpec, devPlan } = feature;
  return [
    ...feature.decisions.flatMap((source) => itemPlacement(source, "Decision", folder)),
    ...feature.escalations.flatMap((source) => itemPlacement(source, "Escalation", folder)),
    ...feature.defects.flatMap((source) => itemPlacement(source, "Defect", folder)),
    ...(feature.testRuns ?? []).flatMap((source) => itemPlacement(source, "TestRun", folder)),
    ...feature.signoffs.flatMap((source) => wrongFeature(source, folder, "Sign-off record")),
    ...feature.states.flatMap((source) => statePlacement(source, folder)),
    ...feature.states.flatMap(knownStep),
    ...(testSpec === undefined ? [] : wrongFeature(testSpec, folder, "Test Spec")),
    ...(devPlan === undefined ? [] : wrongFeature(devPlan, folder, "DEV plan")),
  ];
}

// --- References ---------------------------------------------------------------------------------

interface Reference {
  readonly owner: string;
  readonly field: string;
  readonly target: string;
  readonly path: Path;
}

/** References from one file to one kind of target; `known` is undefined when it failed to load. */
interface ReferenceSet {
  readonly source: LoadedFile<unknown>;
  readonly refs: readonly Reference[];
  readonly known: ReadonlySet<string> | undefined;
}

interface Targets {
  readonly items: ReadonlySet<string> | undefined;
  readonly questions: ReadonlySet<string> | undefined;
  readonly decisions: ReadonlySet<string> | undefined;
  /** Defect and Escalation IDs of the feature (TestRuns only); undefined when one failed to load. */
  readonly defects: ReadonlySet<string> | undefined;
  readonly escalations: ReadonlySet<string> | undefined;
  /** Items and Open Questions of contract.yaml and every published version (Decisions only). */
  readonly historicItems: ReadonlySet<string> | undefined;
  readonly historicQuestions: ReadonlySet<string> | undefined;
}

function listRefs(owner: string, field: string, base: Path, targets: readonly string[] = []) {
  return targets.map((target, j) => ({ owner, field, target, path: [...base, j] }));
}

function oneRef(owner: string, field: string, target: string | null | undefined): Reference[] {
  return target === undefined || target === null ? [] : [{ owner, field, target, path: [field] }];
}

function contractRefSets(source: LoadedFile<Contract>, targets: Targets): ReferenceSet[] {
  return source.value.openQuestions.flatMap((question, i) => {
    const base = ["openQuestions", i];
    const relates = listRefs(question.id, "relatesTo", [...base, "relatesTo"], question.relatesTo);
    const resolved = oneRef(question.id, "resolvedBy", question.resolvedBy).map((ref) => ({
      ...ref,
      path: [...base, "resolvedBy"],
    }));
    return [
      { source, refs: relates, known: targets.items },
      { source, refs: resolved, known: targets.decisions },
    ];
  });
}

// Decisions are permanent history: `resolves` and `relatesTo` may name anything in contract.yaml
// or in any published version. `answers` is not checked: the Escalation it names lives on the
// DEV's branch (`dev/<feature>`), so it is often absent here; `dev resume` and `verify` check it. `classification.items` is not checked here: P1-19 checks it
// against the diff of the two versions (classification/item-not-in-diff).
function decisionRefSets(source: LoadedFile<Decision>, targets: Targets): ReferenceSet[] {
  const { id, resolves, relatesTo } = source.value;
  const { historicItems, historicQuestions } = targets;
  return [
    { source, refs: listRefs(id, "resolves", ["resolves"], resolves), known: historicQuestions },
    { source, refs: listRefs(id, "relatesTo", ["relatesTo"], relatesTo), known: historicItems },
  ];
}

function escalationRefSets(source: LoadedFile<Escalation>, targets: Targets): ReferenceSet[] {
  const { id, relatesTo, resolvedBy } = source.value;
  return [
    { source, refs: listRefs(id, "relatesTo", ["relatesTo"], relatesTo), known: targets.items },
    { source, refs: oneRef(id, "resolvedBy", resolvedBy), known: targets.decisions },
  ];
}

function testSpecRefSets(source: LoadedFile<TestSpec>, targets: Targets): ReferenceSet[] {
  return source.value.cases.map((testCase, i) => ({
    source,
    refs: listRefs(testCase.id, "acs", ["cases", i, "acs"], testCase.acs),
    known: targets.items,
  }));
}

/** A TestRun's `defect` and `escalation` must exist in the feature (`check`, Phase 6). */
function testRunRefSets(source: LoadedFile<TestRun>, targets: Targets): ReferenceSet[] {
  const { id, results } = source.value;
  return results.flatMap((result, i) => [
    {
      source,
      refs: oneRef(id, "defect", result.defect).map((ref) => ({
        ...ref,
        path: ["results", i, "defect"],
      })),
      known: targets.defects,
    },
    {
      source,
      refs: oneRef(id, "escalation", result.escalation).map((ref) => ({
        ...ref,
        path: ["results", i, "escalation"],
      })),
      known: targets.escalations,
    },
  ]);
}

/**
 * A TestRun's cases must be cases of the Test Spec it ran. A run on an older spec version is
 * history (its cases may since have been removed), so only a run whose `testSpecVersion` is the
 * recorded spec's `contractVersion` is checked, and only while the spec loaded.
 */
function testRunCases(feature: FeatureInput): Finding[] {
  const { testSpec } = feature;
  if (testSpec === undefined) return [];
  const version = testSpec.value.contractVersion;
  const cases = new Set(testSpec.value.cases.map((testCase) => testCase.id));
  return (feature.testRuns ?? [])
    .filter((source) => source.value.testSpecVersion === version)
    .flatMap((source) =>
      source.value.results.flatMap((result, i) => {
        if (cases.has(result.case)) return [];
        const message = `case names ${q(result.case)}, which is not a case of the Test Spec on ${version}`;
        const path = ["results", i, "case"];
        return [at(source, path, "integrity/dangling-reference", message, source.value.id)];
      }),
    );
}

const itemIdsOf = (contract: Contract) => contractIds(contract).map((entry) => entry.id);
const questionIdsOf = (contract: Contract) => contract.openQuestions.map((oq) => oq.id);

/** IDs in contract.yaml and every version; undefined when a version file failed to load. */
function historicIds(
  feature: FeatureInput,
  current: ReadonlySet<string> | undefined,
  idsOf: (contract: Contract) => readonly string[],
): ReadonlySet<string> | undefined {
  if (current === undefined || feature.failed.has("versions")) return undefined;
  const published = (feature.versions ?? []).flatMap((source) => idsOf(source.value.contract));
  return new Set([...current, ...published]);
}

function idsUnlessFailed(
  feature: FeatureInput,
  source: string,
  files: readonly LoadedFile<{ readonly id: string }>[],
): ReadonlySet<string> | undefined {
  return feature.failed.has(source) ? undefined : new Set(files.map((f) => f.value.id));
}

function targetsOf(feature: FeatureInput): Targets {
  const contract = feature.contract?.value;
  const isDecisionListComplete = !feature.failed.has("decisions");
  const items = contract && new Set(itemIdsOf(contract));
  const questions = contract && new Set(questionIdsOf(contract));
  return {
    items,
    questions,
    decisions: isDecisionListComplete
      ? new Set(feature.decisions.map((decision) => decision.value.id))
      : undefined,
    defects: idsUnlessFailed(feature, "defects", feature.defects),
    escalations: idsUnlessFailed(feature, "escalations", feature.escalations),
    historicItems: historicIds(feature, items, itemIdsOf),
    historicQuestions: historicIds(feature, questions, questionIdsOf),
  };
}

function dangling(set: ReferenceSet, folder: string): Finding[] {
  const { source, known } = set;
  if (known === undefined) return [];
  return set.refs
    .filter((ref) => !known.has(ref.target))
    .map((ref) => {
      const message = `${ref.field} names ${q(ref.target)}, which does not exist in feature ${q(folder)}`;
      return at(source, ref.path, "integrity/dangling-reference", message, ref.owner);
    });
}

function danglingReferences(feature: FeatureInput): Finding[] {
  const targets = targetsOf(feature);
  const { contract, testSpec } = feature;
  const sets = [
    ...(contract === undefined ? [] : contractRefSets(contract, targets)),
    ...feature.decisions.flatMap((source) => decisionRefSets(source, targets)),
    ...feature.escalations.flatMap((source) => escalationRefSets(source, targets)),
    ...feature.defects.map((source) => ({
      source,
      refs: oneRef(source.value.id, "acId", source.value.acId),
      known: targets.items,
    })),
    ...(testSpec === undefined ? [] : testSpecRefSets(testSpec, targets)),
    ...(feature.testRuns ?? []).flatMap((source) => testRunRefSets(source, targets)),
  ];
  return [...sets.flatMap((set) => dangling(set, feature.id)), ...testRunCases(feature)];
}

function checkFeature(feature: FeatureInput): Finding[] {
  return [
    ...folderName(feature),
    ...contractChecks(feature),
    ...placement(feature),
    ...danglingReferences(feature),
    ...checkDecisionDates(feature.decisions),
    ...checkVersions({ ...feature, versions: feature.versions ?? [] }),
    ...checkSignoffs({ ...feature, versions: feature.versions ?? [] }),
    ...checkClassifications({ ...feature, versions: feature.versions ?? [] }),
    ...checkReview({ ...feature, versions: feature.versions ?? [] }),
  ];
}

/** Runs every integrity rule over the loaded features; findings sorted by file and position. */
export function checkIntegrity(features: readonly FeatureInput[]): Finding[] {
  return sortFindings(features.flatMap(checkFeature));
}
