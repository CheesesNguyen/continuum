import { configPath, repoRelative } from "../../io/layout.ts";
import { findRepoRoot } from "../../io/repo-root.ts";
import type { RepoError } from "../../io/listing.ts";
import { readYamlFile } from "../../io/yaml.ts";
import type { DevSlotName, SlotBindings, SlotName, TesterSlotName } from "../../schemas/config.ts";
import { Config, DEV_SLOT_NAMES, SLOT_NAMES, TESTER_SLOT_NAMES } from "../../schemas/config.ts";
import type { CliContext } from "../context.ts";
import { EXIT_INVALID_FILES, EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import {
  escapeControls,
  formatFindingLine,
  jsonEnvelope,
  loadErrorToFinding,
  repoProblem,
  writeUsageError,
} from "../output.ts";

// `continuum slots [--json]` (F2, F6): which skill serves each Slot of the BA Workflow, the DEV
// Workflow (`plan`, `implement`, Phase 5), and the Tester Workflow (`test-design`, `automate`,
// Phase 6). A Slot
// bound in `config.yaml` shows its team skill; an unbound one shows its Base Skill. The Workflow
// Skill reads this output and never `config.yaml` itself. Reads only `config.yaml`.

export interface SlotsOptions {
  readonly json?: boolean;
}

type SlotSource = "team" | "base";

export interface SlotEntry {
  readonly slot: SlotName | DevSlotName | TesterSlotName;
  readonly skill: string;
  readonly source: SlotSource;
}

const BASE_SKILLS: Readonly<Record<SlotName | DevSlotName | TesterSlotName, string>> = {
  elicit: "continuum-elicit",
  decompose: "continuum-decompose",
  "resolve-review": "continuum-resolve-review",
  plan: "continuum-plan",
  implement: "continuum-implement",
  "test-design": "continuum-test-design",
  automate: "continuum-test-automate",
};

/** Every Slot, in the order `slots` prints them. */
export const SLOT_ORDER = [...SLOT_NAMES, ...DEV_SLOT_NAMES, ...TESTER_SLOT_NAMES] as const;

/** The BA Slots, DEV Slots, then Tester Slots, in fixed order, each with its team binding or Base Skill. */
export function resolveSlots(bindings: SlotBindings = {}): SlotEntry[] {
  return SLOT_ORDER.map((slot) => {
    const bound = bindings[slot];
    return bound === undefined
      ? { slot, skill: BASE_SKILLS[slot], source: "base" }
      : { slot, skill: bound, source: "team" };
  });
}

function textReport(entries: readonly SlotEntry[]): string {
  return entries.map((e) => `${e.slot}: ${escapeControls(e.skill)} (${e.source})\n`).join("");
}

function refuseInvalid(errors: readonly RepoError[], isJson: boolean, context: CliContext): number {
  const findings = errors.map(loadErrorToFinding);
  context.writeOut(
    isJson
      ? jsonEnvelope(false, null, findings)
      : [...findings.map(formatFindingLine), ""].join("\n"),
  );
  return EXIT_INVALID_FILES;
}

export async function runSlots(options: SlotsOptions, context: CliContext): Promise<number> {
  const isJson = options.json === true;
  const search = await findRepoRoot(context.cwd);
  if (search.kind !== "found") {
    const problem = repoProblem(search);
    writeUsageError(context, isJson, problem.rule, problem.message);
    return EXIT_USAGE;
  }
  // Only config.yaml matters here, read the way `install` reads it (L2).
  const path = configPath(search.root);
  const config = await readYamlFile(path, Config);
  if (!config.ok) {
    const file = repoRelative(search.root, path);
    return refuseInvalid(
      config.errors.map((error) => ({ ...error, file })),
      isJson,
      context,
    );
  }
  const entries = resolveSlots(config.value.slots);
  context.writeOut(isJson ? jsonEnvelope(true, { slots: entries }, []) : textReport(entries));
  return EXIT_OK;
}
