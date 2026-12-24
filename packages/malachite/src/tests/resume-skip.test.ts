/**
 * Regression for #283: resuming must not double-skip after the existing-records
 * filter has already removed imported plays.
 *
 * The publisher receives only the records that are still missing from Teal. It
 * must publish the whole list, regardless of any saved progress from an earlier
 * run. (The saved state is a progress record, not a slice position.)
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { publishRecordsWithApplyWrites } from '../lib/publisher.js';
import { SESSION_RETRY } from '@ewanc26/croft-click-core';
import { createImportState, updateImportState } from '../utils/import-state.js';
import type { Config, PlayRecord } from '../types.js';

const config: Config = {
  RECORD_TYPE: 'fm.teal.alpha.feed.play',
  MIN_RECORDS_FOR_SCALING: 20,
  BASE_BATCH_SIZE: 200,
  MAX_BATCH_SIZE: 200,
  SCALING_FACTOR: 1.5,
  DEFAULT_BATCH_SIZE: 100,
  DEFAULT_BATCH_DELAY: 2000,
  MIN_BATCH_DELAY: 1000,
  RECORDS_PER_DAY_LIMIT: 10000,
  SAFETY_MARGIN: 0.75,
  AGGRESSIVE_SAFETY_MARGIN: 0.85,
  SLINGSHOT_RESOLVER: 'https://slingshot.microcosm.blue',
};

function record(n: number): PlayRecord {
  return {
    $type: 'fm.teal.alpha.feed.play',
    trackName: `Track ${n}`,
    artists: [{ artistName: `Artist ${n}` }],
    playedTime: new Date(Date.UTC(2024, 0, 1, 0, n)).toISOString(),
    submissionClientAgent: 'test/1.0.0',
    musicServiceUri: `https://www.last.fm/music/Artist+${n}/_/${encodeURIComponent(`Track ${n}`)}`,
  };
}

function fakeClient() {
  const published: PlayRecord[][] = [];
  const client: any = {
    assertDid: 'did:plc:test',
    xrpc: async (_nsid: unknown, opts: { body: { writes: Array<{ value: PlayRecord }> } }) => {
      published.push(opts.body.writes.map(w => w.value));
      return { body: { results: opts.body.writes.map(() => ({})) }, headers: {} };
    },
  };
  return { client, published };
}

describe('resume does not double-skip filtered records (#283)', () => {
  const originalStateDir = process.env.EWANC26_STATE_DIR;

  beforeEach(() => {
    process.env.EWANC26_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-state-dir-'));
  });

  afterEach(() => {
    if (originalStateDir === undefined) delete process.env.EWANC26_STATE_DIR;
    else process.env.EWANC26_STATE_DIR = originalStateDir;
  });

  it('publishes the whole filtered list even when a previous run had progress', async () => {
    // Simulate: 10 original records, 4 already on Teal. The existing-records
    // filter removed the imported prefix, leaving 6 "missing" records.
    const missing = [record(5), record(6), record(7), record(8), record(9), record(10)];

    // Saved state from the earlier (interrupted) run that published 4 records.
    // Old code would have sliced 4 into this 6-item list and skipped 5-8.
    const state = createImportState('/tmp/export.csv', 'lastfm', 10, false);
    updateImportState(state, 4, 0);

    const { client, published } = fakeClient();
    const result = await publishRecordsWithApplyWrites(
      client,
      missing,
      0,
      0,
      config,
      false,
      false,
      state,
      false,
      false
    );

    const all = published.flat();
    assert.equal(result.successCount, 6);
    assert.equal(result.errorCount, 0);
    assert.deepEqual(all.map(r => r.trackName), missing.map(r => r.trackName));
  });

  it('retries a batch that failed instead of stepping over it', async () => {
    // First run: batch fails with a non-retryable error.
    const records = [record(1), record(2), record(3), record(4)];
    const state = createImportState('/tmp/export.csv', 'lastfm', 4, false);

    let calls = 0;
    const failingClient: any = {
      assertDid: 'did:plc:test',
      xrpc: async () => {
        calls++;
        const err: any = new Error('validation error');
        err.status = 400;
        throw err;
      },
    };

    const first = await publishRecordsWithApplyWrites(
      failingClient,
      records,
      0,
      0,
      config,
      false,
      false,
      state,
      false,
      false
    );

    assert.equal(first.successCount, 0);
    assert.equal(first.errorCount, 4);
    // The failure must not be counted as processed/resumable progress.
    assert.equal(state.processedRecords, 0);
    assert.equal(state.failedRecords, 4);

    // Second run: same "missing" records (filter would return them because the
    // failed batch never landed on the PDS). This time it succeeds.
    const { client, published } = fakeClient();
    const second = await publishRecordsWithApplyWrites(
      client,
      records,
      0,
      0,
      config,
      false,
      false,
      state,
      false,
      false
    );

    assert.equal(calls, 1); // first run made the attempt(s) - actually one batch
    assert.equal(second.successCount, 4);
    assert.deepEqual(published.flat().map(r => r.trackName), records.map(r => r.trackName));
  });
});

describe('a session that cannot be renewed', () => {
  const originalStateDir = process.env.EWANC26_STATE_DIR;

  beforeEach(() => {
    process.env.EWANC26_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-state-dir-'));
  });

  afterEach(() => {
    if (originalStateDir === undefined) delete process.env.EWANC26_STATE_DIR;
    else process.env.EWANC26_STATE_DIR = originalStateDir;
  });

  it('gives up on the first batch without recording it', async () => {
    SESSION_RETRY.delaysMs = [0, 0];
    const records = Array.from({ length: 600 }, (_, n) => record(n + 1));
    const state = createImportState('/tmp/export.csv', 'lastfm', records.length, false);

    let calls = 0;
    const client: any = {
      assertDid: 'did:plc:test',
      xrpc: async () => {
        calls++;
        throw Object.assign(new Error('Token has expired'), { status: 400, error: 'ExpiredToken' });
      },
    };

    await assert.rejects(
      publishRecordsWithApplyWrites(client, records, 0, 0, config, false, false, state, false, false),
      /sign in again/i,
    );
    assert.equal(calls, 3);
    assert.equal(state.processedRecords, 0);
  });
});
