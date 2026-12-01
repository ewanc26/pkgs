/**
 * Regression tests for resuming an interrupted import (#190, #193).
 * A restarted import must send the same rkeys and find the same input hash.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { deterministicRkeys } from '../utils/tid.js';
import { calculateFileHash } from '../utils/import-state.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const tidModule = path.resolve(here, '../utils/tid.js');

describe('deterministicRkeys', () => {
  const times = [
    '2024-01-01T00:00:00Z',
    '2024-01-01T00:00:00Z', // repeated timestamp
    '2024-01-01T00:00:01Z',
    '2024-01-01T00:00:01Z',
    '2024-01-01T00:00:01Z',
  ];

  it('gives every record a unique rkey, including repeated timestamps', () => {
    const rkeys = deterministicRkeys(times);
    assert.strictEqual(new Set(rkeys).size, times.length);
  });

  it('is identical across separate processes (simulates a restart)', () => {
    const script =
      `import(${JSON.stringify(tidModule)}).then(m => ` +
      `console.log(JSON.stringify(m.deterministicRkeys(${JSON.stringify(times)}))))`;
    const runs = [0, 1].map(() =>
      JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' })),
    );
    assert.deepStrictEqual(runs[0], runs[1]);
    assert.deepStrictEqual(runs[0], deterministicRkeys(times));
  });

  it('is stable when called again in the same process', () => {
    const first = deterministicRkeys(['2024-01-01T00:00:05Z']);
    const again = deterministicRkeys(['2024-01-01T00:00:05Z']);
    // Re-seeding restarts the same sequence, so the same input gives the same key.
    assert.deepStrictEqual(first, again);
  });
});

describe('calculateFileHash', () => {
  it('depends on content, not mtime', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-hash-'));
    const file = path.join(dir, 'export.csv');
    fs.writeFileSync(file, 'a,b\n1,2\n');
    const h1 = calculateFileHash(file);

    const later = new Date(Date.now() + 60_000);
    fs.utimesSync(file, later, later);
    assert.strictEqual(calculateFileHash(file), h1, 'same bytes must hash the same after a re-touch');

    fs.writeFileSync(file, 'a,b\n1,3\n');
    assert.notStrictEqual(calculateFileHash(file), h1, 'changed bytes must change the hash');
  });
});
