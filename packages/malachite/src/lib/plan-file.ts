/**
 * Plan files: the full plan of a tidy, deduplicate or polish run, one JSON
 * line per entry, written to the logs directory so it can be reviewed before
 * anything is changed. The console only shows a few examples.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

export function writePlanFile(kind: string, entries: readonly unknown[], dir: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${kind}-plan-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const lines = entries.map((entry) => JSON.stringify(entry));
  fs.writeFileSync(file, lines.join('\n') + (lines.length ? '\n' : ''));
  return file;
}
