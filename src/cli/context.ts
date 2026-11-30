/** Everything a command needs from the outside world, injected so commands stay testable. */
export interface CliContext {
  readonly cwd: string;
  readonly writeOut: (text: string) => void;
  readonly writeErr: (text: string) => void;
  /** Reads a user file as UTF-8; tests inject failures (EMFILE). Defaults to `fs.readFile`. */
  readonly readText?: (path: string) => Promise<string>;
  /** The current time (`publish` records it); tests inject a fixed clock. Defaults to real time. */
  readonly now?: () => Date;
  /** Four lowercase hex digits for a new item ID; tests inject a fixed source. */
  readonly randomHex4?: () => string;
  /** The whole of standard input as UTF-8 (`decision add --input -`); tests inject text. */
  readonly readStdin?: () => Promise<string>;
}

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Uint8Array));
  return Buffer.concat(chunks).toString("utf8");
}

export function processContext(): CliContext {
  return {
    cwd: process.cwd(),
    writeOut: (text) => process.stdout.write(text),
    writeErr: (text) => process.stderr.write(text),
    readStdin: readProcessStdin,
  };
}
