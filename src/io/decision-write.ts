import { join } from "node:path";
import { LineCounter, parseDocument } from "yaml";
import { createItemIdFactory } from "../ids/item-id.ts";
import { SUPPORTED_SCHEMA_VERSION } from "../schemas/common.ts";
import { Decision } from "../schemas/decision.ts";
import type { DecisionDraft } from "../schemas/decision.ts";
import { utcSeconds } from "../version/publish.ts";
import { createFileExclusive, UnsafePathError } from "./atomic-write.ts";
import { decisionsDir, repoRelative } from "./layout.ts";
import type { SourcePosition } from "./locate.ts";
import { locatePath } from "./locate.ts";
import { stringifyYaml } from "./yaml.ts";

// `decision add` writes one `decisions/DEC-YYYYMMDD-xxxx.yaml` (F5, D2). The ID and `createdAt`
// come from one clock reading, so `decision/created-at-date` holds by construction. The file is
// created exclusively: on an ID clash a new suffix is drawn, up to MAX_ID_ATTEMPTS times.

export const MAX_ID_ATTEMPTS = 8;

export interface AssembleInput {
  readonly id: string;
  readonly feature: string;
  readonly now: Date;
}

/** The draft plus the generated keys, in the order of the Decision format. */
export function assembleDecision(draft: DecisionDraft, input: AssembleInput): Decision {
  return Decision.parse({
    ...draft,
    schemaVersion: SUPPORTED_SCHEMA_VERSION,
    id: input.id,
    feature: input.feature,
    createdAt: utcSeconds(input.now),
  });
}

export interface WriteDecisionOptions {
  readonly feature: string;
  readonly now: () => Date;
  readonly randomHex4: () => string;
}

export type WriteDecisionOutcome =
  | {
      readonly kind: "written";
      readonly id: string;
      readonly file: string;
      readonly createdAt: string;
    }
  | { readonly kind: "conflict" }
  | { readonly kind: "unsafe"; readonly error: UnsafePathError };

/** Writes the Decision to a new file; never replaces one. */
export async function writeDecision(
  root: string,
  draft: DecisionDraft,
  options: WriteDecisionOptions,
): Promise<WriteDecisionOutcome> {
  const instant = options.now();
  const nextId = createItemIdFactory({ now: () => instant, randomHex4: options.randomHex4 });
  const attempt = async (remaining: number): Promise<WriteDecisionOutcome> => {
    if (remaining === 0) return { kind: "conflict" };
    const decision = assembleDecision(draft, {
      id: nextId("DEC"),
      feature: options.feature,
      now: instant,
    });
    const path = join(decisionsDir(root, options.feature), `${decision.id}.yaml`);
    try {
      if (!(await createFileExclusive(root, path, stringifyYaml(decision)))) {
        return await attempt(remaining - 1);
      }
    } catch (error) {
      if (error instanceof UnsafePathError) return { kind: "unsafe", error };
      throw error;
    }
    const { id, createdAt } = decision;
    return { kind: "written", id, file: repoRelative(root, path), createdAt };
  };
  return attempt(MAX_ID_ATTEMPTS);
}

/** Positions inside a draft's text, for findings about a Decision that is not a file yet. */
export function draftLocator(
  text: string,
): (path: readonly PropertyKey[], target?: "value" | "key") => SourcePosition {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, version: "1.2", merge: false });
  return (path, target) => locatePath(doc, lineCounter, path, target);
}
