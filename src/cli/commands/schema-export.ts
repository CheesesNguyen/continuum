import { join, relative, resolve, sep } from "node:path";
import { z } from "zod";
import { ensureDirInside, UnsafePathError, writeFileAtomic } from "../../io/atomic-write.ts";
import { SCHEMA_REGISTRY } from "../../schemas/registry.ts";
import type { CliContext } from "../context.ts";
import { EXIT_OK, EXIT_USAGE } from "../exit-codes.ts";
import { jsonEnvelope, writeUsageError } from "../output.ts";

// `continuum schema export [--out <dir>] [--json]`: every protocol format as JSON Schema (Draft 2020-12),
// so hosts, CI and editors can validate Continuum files without the CLI. Output is stable:
// registry order, fixed leading keys, 2-space JSON and a trailing newline.

export interface SchemaExportOptions {
  readonly out?: string;
  readonly json?: boolean;
}

export type JsonSchema = Readonly<Record<string, unknown>>;

const SCHEMA_ID_BASE = "https://continuum.dev/schemas/v1/";
const FILE_SUFFIX = ".schema.json";
const JSON_INDENT = 2;
/** Keys the export sets itself; they lead the object and replace anything Zod generated. */
const LEADING_KEYS: readonly string[] = ["$schema", "$id", "title", "description"];

/** `TestSpec` -> `test-spec`. */
export function kebabName(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function exportOne(name: string, schema: z.ZodType, description: string): JsonSchema {
  const generated: Record<string, unknown> = {
    ...z.toJSONSchema(schema, { target: "draft-2020-12" }),
  };
  const rest = Object.fromEntries(
    Object.entries(generated).filter(([key]) => !LEADING_KEYS.includes(key)),
  );
  return {
    $schema: generated["$schema"],
    $id: `${SCHEMA_ID_BASE}${kebabName(name)}${FILE_SUFFIX}`,
    title: name,
    description,
    ...rest,
  };
}

/** Every registry entry as a JSON Schema, keyed by registry name, in registry order. */
export function exportSchemas(): Readonly<Record<string, JsonSchema>> {
  return Object.fromEntries(
    SCHEMA_REGISTRY.map((entry) => [
      entry.name,
      exportOne(entry.name, entry.schema, entry.description),
    ]),
  );
}

const toText = (value: unknown): string => `${JSON.stringify(value, null, JSON_INDENT)}\n`;

/** Writes one file per schema under `out` (inside `cwd`); returns their paths relative to `cwd`. */
async function writeFiles(
  cwd: string,
  out: string,
  schemas: Readonly<Record<string, JsonSchema>>,
): Promise<readonly string[]> {
  const dir = resolve(cwd, out);
  await ensureDirInside(cwd, dir);
  const written: string[] = [];
  for (const [name, schema] of Object.entries(schemas)) {
    const path = join(dir, `${kebabName(name)}${FILE_SUFFIX}`);
    await writeFileAtomic(path, toText(schema));
    written.push(relative(cwd, path).split(sep).join("/"));
  }
  return written;
}

/**
 * Without `--out` stdout is the schema object itself (with or without `--json`), so it can be
 * compared byte for byte. With `--out`, `--json` reports `{ written }` in the usual envelope.
 */
export async function runSchemaExport(
  options: SchemaExportOptions,
  context: CliContext,
): Promise<number> {
  const schemas = exportSchemas();
  if (options.out === undefined) {
    context.writeOut(toText(schemas));
    return EXIT_OK;
  }
  try {
    const written = await writeFiles(context.cwd, options.out, schemas);
    if (options.json === true) context.writeOut(jsonEnvelope(true, { written }, []));
  } catch (error) {
    if (!(error instanceof UnsafePathError)) throw error;
    const message = `${error.message}; schema export never writes there`;
    writeUsageError(context, options.json === true, "usage/unsafe-out", message);
    return EXIT_USAGE;
  }
  return EXIT_OK;
}
