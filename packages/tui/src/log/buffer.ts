/** What was logged while the full screen was open, kept to show and to print afterwards. */
export interface LogLine {
  stream: 'stdout' | 'stderr';
  text: string;
}

/** Cursor movement, erasing and resets, which would corrupt the screen. Colours and links stay. */
const CONTROL = /\x1b(?:\[[0-?]*[ -/]*[@-ln-~]|[ -/]+[0-~]|[0-Z^-~])|[\x00-\x06\x08\x0b\x0c\x0e-\x1a]/g;
const COLOUR = /\x1b\[[0-9;:]*m/g;

/** What a terminal would be left showing of a line: the text after the last carriage return. */
function visible(line: string): string {
  const parts = line.replace(CONTROL, '').split('\r');
  return (parts.filter((part) => part.replace(COLOUR, '')).at(-1) ?? '').replaceAll('\t', '    ');
}

export class LogBuffer {
  readonly lines: LogLine[] = [];
  /** Lines discarded to stay within the limit; line `i` is number `dropped + i`. */
  dropped = 0;

  constructor(private limit = 10_000) {}

  /** Add one write, which may hold several lines and ends with a newline. */
  add(stream: LogLine['stream'], chunk: string): void {
    for (const line of chunk.replace(/\r?\n$/, '').split('\n')) {
      this.lines.push({ stream, text: visible(line) });
    }
    const excess = this.lines.length - this.limit;
    if (excess > 0) {
      this.lines.splice(0, excess);
      this.dropped += excess;
    }
  }

  /** Print everything kept, each line to the stream it was logged on. */
  replay(stdout: NodeJS.WriteStream, stderr: NodeJS.WriteStream): void {
    if (this.dropped) stdout.write(`(${this.dropped.toLocaleString()} earlier lines were not kept)\n`);
    for (const { stream, text } of this.lines) (stream === 'stderr' ? stderr : stdout).write(`${text}\n`);
  }
}
