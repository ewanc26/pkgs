import wrapAnsi from 'wrap-ansi';
import type { LogLine } from './log-buffer.js';

/**
 * The rows to draw so that line `end - 1` is at the bottom of `height` rows,
 * and the index of the first line shown. Only the lines near the window are
 * wrapped, however long the log is. Near the top, later lines fill the space.
 */
export function logWindow(
  lines: readonly LogLine[],
  end: number,
  height: number,
  columns: number,
): { rows: string[]; start: number; end: number } {
  if (height <= 0 || lines.length === 0) return { rows: [], start: end, end };
  const wrap = (i: number) => wrapAnsi(lines[i]!.text, columns, { hard: true, trim: false }).split('\n');
  const rows: string[] = [];
  let start = end;
  while (start > 0 && rows.length < height) rows.unshift(...wrap(--start));
  if (rows.length > height) rows.splice(0, rows.length - height);
  while (end < lines.length && rows.length < height) {
    const next = wrap(end);
    if (rows.length + next.length > height) break;
    rows.push(...next);
    end++;
  }
  return { rows, start, end };
}
