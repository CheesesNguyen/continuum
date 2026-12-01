import { join } from "node:path";
import type { CommentLedger } from "../schemas/comment-ledger.ts";
import type { SignoffRecord } from "../schemas/signoff.ts";
import { createFileExclusive, ensureDirInside, writeFileAtomic } from "./atomic-write.ts";
import { commentLedgerPath, repoRelative, reviewDir, signoffsDir } from "./layout.ts";
import { stringifyYaml } from "./yaml.ts";

// The files `review pull`, `review edits` and `review map` write (P4-12): the comment ledger
// `review/comments.yaml` and the advisory Sign-off records. Both only inside the repo and never
// through a symlink (`UnsafePathError`).

/** Writes the feature's comment ledger atomically; returns the repo-relative file. */
export async function writeCommentLedger(root: string, ledger: CommentLedger): Promise<string> {
  await ensureDirInside(root, reviewDir(root, ledger.feature));
  const path = commentLedgerPath(root, ledger.feature);
  await writeFileAtomic(path, stringifyYaml(ledger));
  return repoRelative(root, path);
}

/**
 * Creates `signoffs/<reviewerId>--v<N>.yaml` unless it exists; an existing record is never
 * replaced. Returns the repo-relative file when written, `undefined` when it already existed.
 */
export async function writeAdvisorySignoff(
  root: string,
  record: SignoffRecord,
): Promise<string | undefined> {
  const name = `${record.reviewerId}--${record.contractVersion}.yaml`;
  const path = join(signoffsDir(root, record.feature), name);
  const isCreated = await createFileExclusive(root, path, stringifyYaml(record));
  return isCreated ? repoRelative(root, path) : undefined;
}
