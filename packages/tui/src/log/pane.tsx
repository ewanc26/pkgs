import { Box, Text, useBoxMetrics, useInput, useWindowSize, type DOMElement } from 'ink';
import { useEffect, useRef, useState } from 'react';
import type { LogBuffer } from './buffer.js';
import { logWindow, moveRow, type LogRow } from './window.js';

/** The log, filling the space the prompt leaves. PgUp and PgDn scroll it. */
export function LogPane({ log }: { log: LogBuffer }) {
  const ref = useRef<DOMElement>(null);
  const { height } = useBoxMetrics(ref as React.RefObject<DOMElement>);
  const { columns } = useWindowSize();
  // The row at the bottom, its line numbered from the start of the run; null follows new lines.
  const [anchor, setShown] = useState<LogRow | null>(null);
  // A ref as well as state: several keys can land before the next render.
  const current = useRef(anchor);
  const setAnchor = (next: LogRow | null) => {
    current.current = next;
    setShown(next);
  };

  // One row is kept for saying where the window is.
  const body = height - 1;
  const view = (at: LogRow | null) =>
    logWindow(log.lines, at && { line: Math.max(0, at.line - log.dropped), row: at.row }, body, columns);
  const { rows, above, below } = view(anchor);
  // A page keeps one row of the last one.
  const page = Math.max(1, body - 1);

  // Once the newest line is in view, follow new ones again. A hidden log keeps its place.
  useEffect(() => {
    if (anchor && rows.length > 0 && below === 0) setAnchor(null);
  });

  useInput((_input, key) => {
    const { first, last, above, below } = view(current.current);
    const scrollTo = ({ line, row }: LogRow) => setAnchor({ line: log.dropped + line, row });
    if (key.pageUp && above > 0) {
      // Move from the top of the window, so no row is passed over.
      scrollTo(moveRow(log.lines, first, body - 1 - page, columns));
    }
    if (key.pageDown && below > 0) {
      const next = moveRow(log.lines, last, page, columns);
      const end = logWindow(log.lines, null, body, columns).last;
      if (next.line === end.line && next.row === end.row) setAnchor(null);
      else scrollTo(next);
    }
  });

  const note = [above && `↑ ${above} earlier (PgUp)`, below && `↓ ${below} newer (PgDn)`]
    .filter(Boolean)
    .join(' · ');
  return (
    // No basis of its own, so its height comes from the layout and not its content.
    <Box ref={ref} flexDirection="column" flexGrow={1} flexBasis={0} overflow="hidden">
      {body > 0 ? <Text dimColor wrap="truncate">{note || ' '}</Text> : null}
      {rows.map((row, i) => (
        <Text key={i} wrap="truncate">{row || ' '}</Text>
      ))}
    </Box>
  );
}
