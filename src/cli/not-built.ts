import type { CliContext } from "./context.ts";
import { EXIT_USAGE } from "./exit-codes.ts";
import { writeUsageError } from "./output.ts";

// The body of a Phase 5 command whose task has not filled it yet (P5-08 skeleton): exit 3 with
// the rule `usage/not-built`. Each owning task replaces its `run…` function; the parsing and the
// help text stay as registered.

export const NOT_BUILT_RULE = "usage/not-built";

export function refuseNotBuilt(
  command: string,
  options: { readonly json?: boolean },
  context: CliContext,
): number {
  writeUsageError(
    context,
    options.json === true,
    NOT_BUILT_RULE,
    `continuum ${command} is not built yet`,
  );
  return EXIT_USAGE;
}
