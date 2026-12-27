import { Box, Text, useBoxMetrics, useInput, useWindowSize, type DOMElement } from 'ink';
import { useRef, useState } from 'react';
import type { LogBuffer } from './log-buffer.js';
import { logWindow } from './log-window.js';

/** The log, filling the space the prompt leaves. PgUp and PgDn scroll it. */
export function LogPane({ log }: { log: LogBuffer }) {
  const ref = useRef<DOMElement>(null);
  const { height } = useBoxMetrics(ref as React.RefObject<DOMElement>);
  const { columns } = useWindowSize();
  // The number of the line at the bottom; null follows new lines.
  const [anchor, setAnchor] = useState<number | null>(null);

  const total = log.lines.length;
  const bottom = anchor === null ? total : Math.min(total, Math.max(1, anchor - log.dropped));
  // One row is kept for saying where the window is.
  const body = height - 1;
  const { rows, start, end } = logWindow(log.lines, bottom, body, columns);
  const above = start;
  const below = total - end;
  const page = Math.max(1, end - start - 1);

  useInput((_input, key) => {
    if (key.pageUp && above > 0) setAnchor(log.dropped + Math.max(1, end - page));
    if (key.pageDown) setAnchor(end + page >= total ? null : log.dropped + end + page);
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
