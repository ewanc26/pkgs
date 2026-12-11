import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PlayRecord } from '@ewanc26/croft-click-core';
import {
  parseTidyChange,
  readTidyPlanFile,
  splitPendingTidyChanges,
  writeTidyPlan,
  type TidyChange,
  type TidyPlan,
} from '../lib/tidy.js';

const DID = 'did:plc:owner';
const uriOf = (n: number, did = DID, collection = 'fm.teal.feed.play') => `at://${did}/${collection}/${n}`;

const play = (trackName: string): PlayRecord =>
  ({
    $type: 'fm.teal.feed.play',
    trackName,
    playedTime: '2024-03-10T12:00:00.000Z',
    submissionClientAgent: 'test',
    musicServiceUri: 'https://www.last.fm/',
    artists: [{ artistName: 'Someone' }],
  }) as unknown as PlayRecord;

const change = (n: number, over: Partial<TidyChange> = {}): TidyChange => ({
  uri: uriOf(n),
  cid: `c${n}`,
  before: play(`before ${n}`),
  after: play(`after ${n}`),
  fields: ['artists'],
  ...over,
});

describe('saved tidy plans', () => {
  it('round-trips through writeTidyPlan and readTidyPlanFile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tidy-plan-'));
    try {
      const changes = [change(1), change(2, { fields: ['releaseName', 'releaseMbId'] })];
      const file = writeTidyPlan({ changes } as unknown as TidyPlan, dir);
      assert.deepEqual(await readTidyPlanFile(file, DID), changes);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a plan written for another account', () => {
    const line = JSON.stringify(change(1, { uri: uriOf(1, 'did:plc:someone-else') }));
    assert.throws(() => parseTidyChange(line, DID, 3), /line 3 is for did:plc:someone-else, not the signed-in account/);
  });

  it('refuses a plan line for another collection', () => {
    const line = JSON.stringify(change(1, { uri: uriOf(1, DID, 'fm.teal.alpha.feed.play') }));
    assert.throws(() => parseTidyChange(line, DID, 1), /collection fm\.teal\.alpha\.feed\.play is not fm\.teal\.feed\.play/);
  });

  it('reports the line of a malformed entry instead of skipping it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tidy-plan-'));
    try {
      const file = join(dir, 'tidy-plan.jsonl');
      writeFileSync(file, [JSON.stringify(change(1)), '', JSON.stringify({ uri: uriOf(2) }), ''].join('\n'));
      await assert.rejects(readTidyPlanFile(file, DID), /Plan file line 3: missing uri or cid/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects text that is not JSON', () => {
    assert.throws(() => parseTidyChange('not json', DID, 1), /line 1: not JSON/);
  });

  it('sends only records still at the planned CID, and counts the rest', () => {
    const changes = [change(1), change(2), change(3), change(4)];
    const current = new Map<string, { cid: string; value: object }>([
      // Still as planned: pending.
      [uriOf(1), { cid: 'c1', value: changes[0]!.before }],
      // Already has the planned value, under a different key order and $type: applied.
      [uriOf(2), { cid: 'applied', value: { ...Object.fromEntries(Object.entries(changes[1]!.after).reverse()), $type: 'other' } }],
      // Edited since the plan: changed, left alone.
      [uriOf(3), { cid: 'edited', value: play('someone edited this') }],
      // Not in the repository any more: missing (uri 4 absent).
    ]);
    const split = splitPendingTidyChanges(changes, current);
    assert.deepEqual(split.pending, [changes[0]]);
    assert.equal(split.applied, 1);
    assert.equal(split.changed, 1);
    assert.equal(split.missing, 1);
  });
});
