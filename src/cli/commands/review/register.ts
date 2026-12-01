import type { Command } from "commander";
import type { CliContext } from "../../context.ts";
import type { ReviewPublishOptions } from "./publish.ts";
import { runReviewPublish } from "./publish.ts";
import type { ReviewRecordOptions } from "./record.ts";
import { runReviewRecord } from "./record.ts";

// The `continuum review` commands (Phase 4). Every review command registers here, so
// `src/cli/main.ts` needs one line for all of them (see PLAN "Merging with Phase 3").

type SetExitCode = (code: number) => void;

const JSON_OPTION = "write a { ok, data, errors } envelope on stdout";

const PUBLISH_HELP_AFTER = `
Needs review in config.yaml and a published version. Writes only
.continuum/.work/review/page-body.xhtml; the BA Workflow Skill carries out the
plan through the Atlassian MCP server, then runs review record. Exits 0 with a
plan; 2 when a file is invalid; 3 on a usage error or an unsafe path.`;

const RECORD_HELP_AFTER = `
Without pageVersion, records nothing and prints a plan that reads it. Refuses
(exit 2) another page or publisher than the recorded one and a page version not
above the last recorded one. Recording the same result again changes nothing.`;

function registerPublish(review: Command, context: CliContext, setExitCode: SetExitCode): void {
  review
    .command("publish")
    .description(
      "Write the page body of the latest Contract Version and print the review plan that publishes it to Confluence",
    )
    .argument("<feature>", "the feature to publish for review")
    .requiredOption(
      "--as <username>",
      "the publisher's Confluence username: the only account that may edit the page",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", PUBLISH_HELP_AFTER)
    .action(async (feature: string, options: ReviewPublishOptions) => {
      setExitCode(await runReviewPublish(feature, options, context));
    });
}

function registerRecord(review: Command, context: CliContext, setExitCode: SetExitCode): void {
  review
    .command("record")
    .description("Record the result of a review plan in state/review.yaml")
    .argument("<feature>", "the feature the plan was for")
    .requiredOption(
      "--input <file>",
      "the result (contractVersion, pageId, pageVersion, publishedBy) as YAML or JSON, or - to read it from stdin",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", RECORD_HELP_AFTER)
    .action(async (feature: string, options: ReviewRecordOptions) => {
      setExitCode(await runReviewRecord(feature, options, context));
    });
}

/** Registers `continuum review` and its subcommands. */
export function registerReviewCommands(
  program: Command,
  context: CliContext,
  setExitCode: SetExitCode,
): void {
  const review = program
    .command("review")
    .description("Publish a Contract Version to the Review Surface and record the result");
  registerPublish(review, context, setExitCode);
  registerRecord(review, context, setExitCode);
}
