// The Claude Code PreToolUse hook JSON, reduced to what `hook pre-edit` needs: the paths an edit
// tool is about to write. Pure. Field names come from SPIKES.md: `Edit` and `Write` use
// `tool_input.file_path` (documented); `MultiEdit` and `NotebookEdit` field names are NOT
// confirmed, so every plausible path field is read and every one found is checked. Nothing is
// guessed silently: an edit tool with no path field at all is reported, not allowed in silence.

/** The edit tools the installed hook matches (`Edit|Write|MultiEdit|NotebookEdit`). */
export const EDIT_TOOLS: readonly string[] = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/** Every `tool_input` key that may hold the target path of an edit tool. */
export const PATH_FIELDS: readonly string[] = [
  "file_path",
  "notebook_path",
  "path",
  "filePath",
  "notebookPath",
  "target_file",
  "file",
];

/** At most this many bytes of the hook's stdin are accepted. */
export const MAX_HOOK_INPUT_BYTES = 1024 * 1024;

export type HookInput =
  | { readonly kind: "invalid"; readonly reason: string }
  /** Not one of the four edit tools: nothing to check. */
  | { readonly kind: "other-tool"; readonly tool: string }
  /** An edit tool whose input has no path field Continuum knows. */
  | { readonly kind: "no-path"; readonly tool: string }
  | {
      readonly kind: "edit";
      readonly tool: string;
      readonly paths: readonly string[];
      /** The session's `cwd`, when the hook input names one. */
      readonly cwd?: string;
    };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parses the hook's stdin text. Never throws. */
export function parseHookInput(text: string): HookInput {
  if (Buffer.byteLength(text, "utf8") > MAX_HOOK_INPUT_BYTES) {
    return { kind: "invalid", reason: "the hook input is larger than 1 MiB" };
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: "invalid", reason: "the hook input is not JSON" };
  }
  if (!isRecord(value)) return { kind: "invalid", reason: "the hook input is not a JSON object" };
  const tool = value["tool_name"];
  if (typeof tool !== "string") {
    return { kind: "invalid", reason: "the hook input has no tool_name" };
  }
  if (!EDIT_TOOLS.includes(tool)) return { kind: "other-tool", tool };
  const input = value["tool_input"];
  if (!isRecord(input)) return { kind: "invalid", reason: `${tool} has no tool_input object` };
  const paths = PATH_FIELDS.flatMap((field) => {
    const candidate = input[field];
    return typeof candidate === "string" && candidate !== "" ? [candidate] : [];
  });
  if (paths.length === 0) return { kind: "no-path", tool };
  const cwd = value["cwd"];
  const unique = [...new Set(paths)];
  return typeof cwd === "string" && cwd !== ""
    ? { kind: "edit", tool, paths: unique, cwd }
    : { kind: "edit", tool, paths: unique };
}
