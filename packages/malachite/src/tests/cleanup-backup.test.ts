import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { writeCleanupBackup, type CleanupPlan } from '../lib/cleanup.js';

const ORIGINAL = {
  $type: 'fm.teal.feed.play',
  trackName: 'A Song',
  artists: [{ artistName: 'mgk - Topic' }],
  playedTime: '2021-06-15T20:00:00.000Z',
  submissionClientAgent: 'malachite/v0.0.0',
  musicServiceUri: 'https://music.youtube.com/',
};

const plan: CleanupPlan = {
  scanned: 1,
  changes: [
    {
      record: {
        uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa',
        cid: 'bafy1',
        value: ORIGINAL,
      },
      rkey: '3kaaa',
      before: 'mgk - Topic',
      after: 'mgk',
      value: { ...ORIGINAL, artists: [{ artistName: 'mgk' }] },
    },
  ],
};

describe('writeCleanupBackup', () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cleanup-backup-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('saves the originals, not the cleaned values', () => {
    const file = writeCleanupBackup(plan, dir);

    assert.ok(fs.existsSync(file));
    const backup = JSON.parse(fs.readFileSync(file, 'utf-8'));
    assert.strictEqual(backup.collection, 'fm.teal.feed.play');
    assert.strictEqual(backup.records.length, 1);
    assert.deepStrictEqual(backup.records[0], {
      uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa',
      cid: 'bafy1',
      rkey: '3kaaa',
      value: ORIGINAL,
    });
  });

  it('names the file after the run', () => {
    const file = writeCleanupBackup(plan, dir);
    assert.match(path.basename(file), /^malachite-cleanup-backup-.+\.json$/);
  });
});
