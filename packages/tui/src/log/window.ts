import wrapAnsi from 'wrap-ansi';
import type { LogLine } from './buffer.js';

/** One wrapped row: a line of the log and the row within it. */
export interface LogRow {
  line: number;
  row: number;
}

/** Only the lines asked for are wrapped, however long the log is. */
function wrapper(lines: readonly LogLine[], columns: number): (i: number) => string[] {
  return (i) => wrapAnsi(lines[i]!.text, columns, { hard: true, trim: false }).split('\n');
}

/** The row `by` rows below `from` (above when negative), stopping at either end. */
export function moveRow(lines: readonly LogLine[], from: LogRow, by: number, columns: number): LogRow {
  const wrap = wrapper(lines, columns);
  let { line } = from;
  let row = from.row + by;
  while (row < 0 && line > 0) row += wrap(--line).length;
  while (line < lines.length - 1 && row >= wrap(line).length) row -= wrap(line++).length;
  return { line, row: Math.max(0, Math.min(row, wrap(line).length - 1)) };
}

export interface LogWindow {
  rows: string[];
  first: LogRow;
  last: LogRow;
  /** How many lines are wholly or partly out of sight above and below. */
  above: number;
  below: number;
}

/**
 * The `height` rows ending at `bottom`, or at the newest row when it is null.
 * Near the top, later rows fill the space.
 */
export function logWindow(
  lines: readonly LogLine[],
  bottom: LogRow | null,
  height: number,
  columns: number,
): LogWindow {
  if (height <= 0 || lines.length === 0) {
    return { rows: [], first: { line: 0, row: 0 }, last: { line: 0, row: 0 }, above: 0, below: 0 };
  }
  const wrap = wrapper(lines, columns);
  const newest = lines.length - 1;
  const end = bottom ? bottom.line : newest;
  // A wider terminal wraps a line to fewer rows than the bottom was set on.
  const row = Math.min(bottom?.row ?? Number.MAX_SAFE_INTEGER, wrap(end).length - 1);
  let last: LogRow = { line: end, row };
  // Near the top there is not enough above `last`, so move it down to fill.
  const fromTop = moveRow(lines, { line: 0, row: 0 }, height - 1, columns);
  if (last.line < fromTop.line || (last.line === fromTop.line && last.row < fromTop.row)) last = fromTop;

  const rows = wrap(last.line).slice(0, last.row + 1);
  let line = last.line;
  while (line > 0 && rows.length < height) rows.unshift(...wrap(--line));
  const cut = Math.max(0, rows.length - height);
  rows.splice(0, cut);

  return {
    rows,
    first: { line, row: cut },
    last,
    above: line + (cut > 0 ? 1 : 0),
    below: newest - last.line + (last.row < wrap(last.line).length - 1 ? 1 : 0),
  };
}
