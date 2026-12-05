/**
 * Plan files for deduplicate and polish: every entry is saved, not just the
 * examples shown on the console.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { writeDedupPlan } from '../lib/sync.js';
import { writePolishPlan } from '../lib/polish.js';

function withDir(run: (dir: string) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-plan-'));
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const readLines = (file: string) =>
  fs.readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));

const play = (trackName: string) => ({
  $type: 'fm.teal.feed.play',
  trackName,
  artists: [{ artistName: 'Artist' }],
  playedTime: '2024-01-01T00:00:00Z',
  submissionClientAgent: 'test',
  musicServiceBaseDomain: 'last.fm',
});

describe('plan files', () => {
  it('writes every dedup group with the kept and removed copies', () => {
    withDir((dir) => {
      const record = (n: number) => ({ uri: `at://did:plc:x/fm.teal.feed.play/${n}`, cid: `c${n}`, value: play(`T${n}`) });
      const groups = Array.from({ length: 7 }, (_, i) => ({
        key: `k${i}`, keep: record(i * 10), remove: [record(i * 10 + 1)], reason: 'near-duplicate',
      }));
      const file = writeDedupPlan({ groups, totalDuplicates: 7, totalRecords: 14 } as never, dir);
      assert.match(path.basename(file), /^dedup-plan-.*\.jsonl$/);
      const lines = readLines(file);
      assert.strictEqual(lines.length, 7);
      assert.deepStrictEqual(lines[6], {
        reason: 'near-duplicate',
        keep: { uri: 'at://did:plc:x/fm.teal.feed.play/60', value: play('T60') },
        remove: [{ uri: 'at://did:plc:x/fm.teal.feed.play/61', value: play('T61') }],
      });
    });
  });

  it('writes every legacy record with its polish action', () => {
    withDir((dir) => {
      const legacy = (rkey: string) => ({ rkey, uri: `at://did:plc:x/fm.teal.alpha.feed.play/${rkey}`, cid: 'c', value: { trackName: rkey } });
      const file = writePolishPlan({
        productionTotal: 1, legacyTotal: 2, toBackfill: [legacy('a')], toDedupe: [legacy('b')],
      }, dir);
      assert.deepStrictEqual(readLines(file).map((line) => [line.action, line.value.trackName]), [['backfill', 'a'], ['delete', 'b']]);
    });
  });
});
