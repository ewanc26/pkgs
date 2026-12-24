import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterNewRecords, recordKey, resumeOffset, type ExistingRecord } from '../sync.js';
import type { PlayRecord } from '../types.js';

const play = (n: number) =>
  ({
    trackName: `Track ${n}`,
    artists: [{ artistName: 'Artist' }],
    playedTime: new Date(Date.UTC(2024, 0, 1, 0, n * 5)).toISOString(),
  }) as PlayRecord;

describe('resuming an import', () => {
  const records = Array.from({ length: 10 }, (_, n) => play(n));
  const published = records.slice(0, 6);
  const existing = new Map(
    published.map((value) => [recordKey(value), { uri: '', cid: '', value } as ExistingRecord]),
  );

  it('keeps every unpublished play once published ones are filtered out', () => {
    const fresh = filterNewRecords(records, existing);
    assert.deepEqual(fresh.slice(resumeOffset(published.length, true)), records.slice(6));
  });

  it('skips by position only when the list could not be filtered', () => {
    assert.deepEqual(records.slice(resumeOffset(published.length, false)), records.slice(6));
  });
});
