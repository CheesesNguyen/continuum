/** Everything a command needs from the outside world, injected so commands stay testable. */
export interface CliContext {
  readonly cwd: string;
  readonly writeOut: (text: string) => void;
  readonly writeErr: (text: string) => void;
}

export function processContext(): CliContext {
  return {
    cwd: process.cwd(),
    writeOut: (text) => process.stdout.write(text),
    writeErr: (text) => process.stderr.write(text),
  };
}
