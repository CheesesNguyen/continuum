import type { Command } from "commander";
import type { CliContext } from "../../context.ts";
import type { ReviewEditsOptions } from "./edits.ts";
import { runReviewEdits } from "./edits.ts";
import type { ReviewMapOptions } from "./map.ts";
import { runReviewMap } from "./map.ts";
import type { ReviewPullOptions } from "./pull.ts";
import { runReviewPull } from "./pull.ts";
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

const PULL_HELP_AFTER = `
Needs state/review.yaml (review record). Merges the comments into
review/comments.yaml and writes advisory Sign-off records: a Sign-off seen here
is never Contract Ready (ready --evidence decides). Refuses (exit 2) a
truncated read and comments of another page. Pulling the same input again
changes nothing.`;

const EDITS_HELP_AFTER = `
Compares two texts of the page from the same converter and appends one
direct-edit entry per changed hunk to review/comments.yaml. Exits 3 when the
texts differ over too many lines to compare.`;

const MAP_HELP_AFTER = `
Applies the resolve-review comment map (C1 → DEC-…, C3 → OQ-003, open) to
review/comments.yaml. Refuses the whole map (exit 2) when a line or an ID is
unknown, and writes nothing.`;

function registerPull(review: Command, context: CliContext, setExitCode: SetExitCode): void {
  review
    .command("pull")
    .description("Merge the comments fetched from the Review Surface page into the comment ledger")
    .argument("<feature>", "the feature whose page the comments are from")
    .requiredOption(
      "--input <file>",
      "the comments (pageId, comments) as YAML or JSON, or - to read them from stdin",
    )
    .option("--json", JSON_OPTION)
    .addHelpText("after", PULL_HELP_AFTER)
    .action(async (feature: string, options: ReviewPullOptions) => {
      setExitCode(await runReviewPull(feature, options, context));
    });
}

function registerEdits(review: Command, context: CliContext, setExitCode: SetExitCode): void {
  review
    .command("edits")
    .description("Turn a direct edit of the page into suggestions in the comment ledger")
    .argument("<feature>", "the feature whose page was edited")
    .requiredOption("--base <file>", "the page text of the version the plan published")
    .requiredOption("--edited <file>", "the page text of the edited page version")
    .requiredOption("--editor <name>", "who made the edit, as the page history shows it")
    .requiredOption("--page-version <n>", "the edited page version number")
    .option("--json", JSON_OPTION)
    .addHelpText("after", EDITS_HELP_AFTER)
    .action(async (feature: string, options: ReviewEditsOptions) => {
      setExitCode(await runReviewEdits(feature, options, context));
    });
}

function registerMap(review: Command, context: CliContext, setExitCode: SetExitCode): void {
  review
    .command("map")
    .description("Apply the resolve-review comment map to the comment ledger")
    .argument("<feature>", "the feature whose comments were resolved")
    .requiredOption("--input <file>", "the comment map as text, or - to read it from stdin")
    .option("--json", JSON_OPTION)
    .addHelpText("after", MAP_HELP_AFTER)
    .action(async (feature: string, options: ReviewMapOptions) => {
      setExitCode(await runReviewMap(feature, options, context));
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
  registerPull(review, context, setExitCode);
  registerEdits(review, context, setExitCode);
  registerMap(review, context, setExitCode);
}
