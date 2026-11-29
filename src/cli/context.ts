/** Everything a command needs from the outside world, injected so commands stay testable. */
export interface CliContext {
  readonly cwd: string;
  readonly writeOut: (text: string) => void;
  readonly writeErr: (text: string) => void;
  /** Reads a user file as UTF-8; tests inject failures (EMFILE). Defaults to `fs.readFile`. */
  readonly readText?: (path: string) => Promise<string>;
  /** The current time (`publish` records it); tests inject a fixed clock. Defaults to real time. */
  readonly now?: () => Date;
}

export function processContext(): CliContext {
  return {
    cwd: process.cwd(),
    writeOut: (text) => process.stdout.write(text),
    writeErr: (text) => process.stderr.write(text),
  };
}
