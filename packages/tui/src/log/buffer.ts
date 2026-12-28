/** What was logged while the full screen was open, kept to show and to print afterwards. */
export interface LogLine {
  stream: 'stdout' | 'stderr';
  text: string;
}

/**
 * Cursor movement, erasing, resets and terminal commands (clipboard, window title),
 * which would corrupt the screen or act on the terminal. Colours and links stay.
 */
const CONTROL = /\x1b\](?!8;)[^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[P_^X][^\x1b]*\x1b\\|\x1b\](?!8;[^\x07\x1b]*(?:\x07|\x1b\\))|\x1b(?:\[[0-?]*[ -/]*[@-ln-~]|[ -/]+[0-~]|[0-Z^-~])|[\x00-\x06\x08\x0b\x0c\x0e-\x1a]/g;
const COLOUR = /\x1b\[[0-9;:]*m/g;
/**
 * The last word on what reaches the terminal. Removing one sequence can splice the text
 * around it into another, so whatever is left may keep only whole colour codes and links
 * (the captured group), and no other control character, C1 ones included.
 */
const DISALLOWED =
  /(\x1b\[[0-9;:]*m|\x1b\]8;[^\x00-\x1f\x7f-\x9f]*(?:\x07|\x1b\\))|[\x00-\x08\x0a-\x0c\x0e-\x1f\x7f-\x9f]/g;

/**
 * What a terminal would be left showing of a line: the text after the last carriage
 * return, with the colour codes of the rest so that none is left open.
 */
function visible(line: string): string {
  const safe = line.replace(CONTROL, '').replace(DISALLOWED, (_, allowed?: string) => allowed ?? '');
  const parts = safe.split('\r');
  const shown = parts.map((part) => part.replace(COLOUR, '') !== '').lastIndexOf(true);
  return parts.map((part, i) => (i === shown ? part : (part.match(COLOUR)?.join('') ?? ''))).join('');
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
