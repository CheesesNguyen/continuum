import type { z } from "zod";
import { Config } from "./config.ts";
import { Contract } from "./contract.ts";
import { CommentLedger } from "./comment-ledger.ts";
import { ContractVersion } from "./contract-version.ts";
import { Decision } from "./decision.ts";
import { Defect } from "./defect.ts";
import { DevPlan } from "./dev-plan.ts";
import { Escalation } from "./escalation.ts";
import { GateFindings } from "./gate-findings.ts";
import { GitPlan } from "./git-plan.ts";
import { ReviewState } from "./review-state.ts";
import { SignoffRecord } from "./signoff.ts";
import { TestResultsInput } from "./test-results-input.ts";
import { TestRun } from "./test-run.ts";
import { TestSpec } from "./test-spec.ts";
import { WorkflowState } from "./workflow-state.ts";

// Every top-level file format, in a stable order, for `schema export` (P1-17).

export interface SchemaEntry {
  readonly name: string;
  readonly schema: z.ZodType;
  readonly description: string;
}

const entry = (name: string, schema: z.ZodType, description: string): SchemaEntry =>
  Object.freeze({ name, schema, description });

export const SCHEMA_REGISTRY: readonly SchemaEntry[] = Object.freeze([
  entry("Contract", Contract, "contract.yaml: the BA's working draft of a Contract"),
  entry("Decision", Decision, "decisions/DEC-*.yaml: a recorded resolution of a question"),
  entry("Escalation", Escalation, "escalations/ESC-*.yaml: a question routed to its owning Role"),
  entry("Defect", Defect, "defects/DEF-*.yaml: a failed test case linked to its AC"),
  entry("TestSpec", TestSpec, "test-spec.yaml: the Tester's test cases for a Contract Version"),
  entry(
    "SignoffRecord",
    SignoffRecord,
    "signoffs/<reviewerId>--v<N>.yaml: an unverified mirror of a Sign-off",
  ),
  entry("WorkflowState", WorkflowState, "state/<role>.yaml: one Role's Workflow progress"),
  entry("ContractVersion", ContractVersion, "versions/v<N>.yaml: a published Contract Version"),
  entry(
    "ReviewState",
    ReviewState,
    "state/review.yaml: the Review Surface page and the page version of each Contract Version",
  ),
  entry(
    "CommentLedger",
    CommentLedger,
    "review/comments.yaml: every review comment on the page and how it was resolved",
  ),
  entry("DevPlan", DevPlan, "dev/plan.yaml: the DEV's phases and the ACs each one completes"),
  entry(
    "TestRun",
    TestRun,
    "test-runs/RUN-*.yaml: one Verify run of the Test Spec against the DEV's branch",
  ),
  entry("Config", Config, ".continuum/config.yaml: repo-wide settings"),
  entry(
    "GitPlan",
    GitPlan,
    "publish and sync plans the CLI emits for the BA Workflow Skill to run; never stored",
  ),
  entry(
    "GateFindings",
    GateFindings,
    "gate record input: the Tester-test result and the Phase Gate reviewer's findings; never stored",
  ),
  entry(
    "TestResultsInput",
    TestResultsInput,
    "tester results input: one reported outcome per Test Spec case; never stored",
  ),
]);
