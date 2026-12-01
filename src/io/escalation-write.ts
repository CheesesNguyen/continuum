import { join } from "node:path";
import { createItemIdFactory } from "../ids/item-id.ts";
import type { Role } from "../schemas/common.ts";
import { SUPPORTED_SCHEMA_VERSION } from "../schemas/common.ts";
import type { Origin } from "../schemas/escalation.ts";
import { Escalation } from "../schemas/escalation.ts";
import { utcSeconds } from "../version/publish.ts";
import { createFileExclusive, UnsafePathError } from "./atomic-write.ts";
import { escalationsDir, repoRelative } from "./layout.ts";
import { stringifyYaml } from "./yaml.ts";

// `gate record` writes one new `escalations/ESC-YYYYMMDD-xxxx.yaml` per serious finding, and the
// Tester commands (`tester results`, `tester escalate`) write Tester-raised ones. Each is
// created exclusively (never replacing a file, never through a symlink at any level: the
// folders by `ensureDirInside`, the file itself by a hard link that fails on any existing entry).
// On an ID clash a new suffix is drawn, up to MAX_ID_ATTEMPTS times. The question text is copied
// as data; it is never read for meaning.

export const MAX_ID_ATTEMPTS = 8;
/** Who raises an Escalation: the DEV Workflow (Phase Gate) unless a Tester command says so. */
export type EscalationRaiser = "DEV" | "Tester";
const DEFAULT_RAISED_BY: EscalationRaiser = "DEV";

/** What the Phase Gate decides for one Escalation (`EscalationDraft` in gate/dev-gate.ts). */
export interface NewEscalation {
  readonly ownerRole: Role;
  readonly question: string;
  readonly origin: Origin;
  readonly relatesTo?: readonly string[];
}

export interface WriteEscalationsOptions {
  readonly feature: string;
  readonly contractVersion: string;
  readonly now: () => Date;
  readonly randomHex4: () => string;
  /** Defaults to `DEV`. */
  readonly raisedBy?: EscalationRaiser;
}

export interface WrittenEscalation {
  readonly id: string;
  readonly ownerRole: Role;
  /** Repo-relative, with `/` separators. */
  readonly file: string;
}

export type WriteEscalationsOutcome =
  | { readonly kind: "written"; readonly escalations: readonly WrittenEscalation[] }
  /** No free ID after MAX_ID_ATTEMPTS; `written` lists the ones created before. */
  | { readonly kind: "conflict"; readonly written: readonly WrittenEscalation[] }
  | {
      readonly kind: "unsafe";
      readonly error: UnsafePathError;
      readonly written: readonly WrittenEscalation[];
    };

function assemble(draft: NewEscalation, id: string, options: WriteEscalationsOptions, at: Date) {
  return Escalation.parse({
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    id,
    feature: options.feature,
    raisedBy: options.raisedBy ?? DEFAULT_RAISED_BY,
    ownerRole: draft.ownerRole,
    question: draft.question,
    origin: draft.origin,
    ...(draft.relatesTo === undefined ? {} : { relatesTo: [...draft.relatesTo] }),
    contractVersion: options.contractVersion,
    status: "open",
    createdAt: utcSeconds(at),
  });
}

/** Writes one Escalation under a fresh ID; undefined when every attempt clashed. */
async function writeOne(
  root: string,
  draft: NewEscalation,
  options: WriteEscalationsOptions,
  at: Date,
): Promise<WrittenEscalation | undefined> {
  const nextId = createItemIdFactory({ now: () => at, randomHex4: options.randomHex4 });
  const dir = escalationsDir(root, options.feature);
  for (let attempt = 0; attempt < MAX_ID_ATTEMPTS; attempt += 1) {
    const escalation = assemble(draft, nextId("ESC"), options, at);
    const path = join(dir, `${escalation.id}.yaml`);
    if (await createFileExclusive(root, path, stringifyYaml(escalation))) {
      return { id: escalation.id, ownerRole: escalation.ownerRole, file: repoRelative(root, path) };
    }
  }
  return undefined;
}

/** Writes one new open Escalation per draft, in draft order, all with the same clock reading. */
export async function writeEscalations(
  root: string,
  drafts: readonly NewEscalation[],
  options: WriteEscalationsOptions,
): Promise<WriteEscalationsOutcome> {
  const at = options.now();
  const written: WrittenEscalation[] = [];
  for (const draft of drafts) {
    try {
      const one = await writeOne(root, draft, options, at);
      if (one === undefined) return { kind: "conflict", written };
      written.push(one);
    } catch (error) {
      if (error instanceof UnsafePathError) return { kind: "unsafe", error, written };
      throw error;
    }
  }
  return { kind: "written", escalations: written };
}
