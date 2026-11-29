import { z } from "zod";
import { MessageId, NonEmptyText, Provenance } from "./common.ts";

// A Message is defined once and referred to by acceptance criteria. `ui-text` is interface text a
// test checks (a placeholder, tooltip or button label). Which keys each kind needs (`text` for
// error, notice and ui-text; `subject` and `body` for email) is a Readiness Gate rule.
// Parameters are a convention only: `{name}` inside the text, kept verbatim by the schema.

export const MESSAGE_KINDS = ["error", "notice", "email", "ui-text"] as const;

export const MessageKind = z.enum(MESSAGE_KINDS);
export type MessageKind = z.infer<typeof MessageKind>;

export const Message = z.strictObject({
  id: MessageId,
  kind: MessageKind,
  /** Error, notice and ui-text: the exact text shown to the user. */
  text: NonEmptyText.optional(),
  /** Email: who receives it, described in words (a role or mailbox, not an address list). */
  to: NonEmptyText.optional(),
  cc: NonEmptyText.optional(),
  subject: NonEmptyText.optional(),
  /** Email: the template body, as Markdown. */
  body: NonEmptyText.optional(),
  provenance: Provenance,
});
export type Message = z.infer<typeof Message>;
