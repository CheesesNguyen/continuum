import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { LineCounter, parseDocument } from "yaml";
import type { z } from "zod";
import type { LoadedFile } from "../../../../src/gate/integrity.ts";
import type { GateSubject } from "../../../../src/gate/rules/common.ts";
import { locatePath } from "../../../../src/io/locate.ts";
import { loadYaml } from "../../../../src/io/yaml.ts";
import { Contract } from "../../../../src/schemas/contract.ts";
import { Decision } from "../../../../src/schemas/decision.ts";

// Loads fixture files the way `loadRepo` does (schema-validated value plus a real `locate`), so
// Readiness Gate tests can assert real line numbers without a temp repo.

const FIXTURES = fileURLToPath(new URL("../../", import.meta.url));

/** Loads one YAML file under `test/fixtures/`; throws when it does not pass its schema. */
export function loadFixture<T>(relative: string, schema: z.ZodType<T>): LoadedFile<T> {
  const text = readFileSync(join(FIXTURES, relative), "utf8");
  const result = loadYaml(text, schema, relative);
  if (!result.ok) throw new Error(`${relative} is invalid: ${JSON.stringify(result.errors)}`);
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, version: "1.2", merge: false });
  return {
    file: relative,
    value: result.value,
    locate: (path, target) => locatePath(doc, lineCounter, path, target),
  };
}

/** A Contract plus every Decision in `decisionsDir` (relative to `test/fixtures/`), if given. */
export function loadReadinessInput(contractFile: string, decisionsDir?: string): GateSubject {
  const names = decisionsDir === undefined ? [] : readdirSync(join(FIXTURES, decisionsDir));
  return {
    contract: loadFixture(contractFile, Contract),
    decisions: names
      .filter((name) => name.endsWith(".yaml"))
      .sort()
      .map((name) => loadFixture(`${decisionsDir ?? ""}/${name}`, Decision)),
  };
}

/** Loads a fixture under `synthetic/gate/` (plus its `decisions/` when given). */
export function gateFixture(name: string, decisionsDir?: string): GateSubject {
  const base = "synthetic/gate";
  return loadReadinessInput(
    `${base}/${name}`,
    decisionsDir === undefined ? undefined : `${base}/${decisionsDir}`,
  );
}
