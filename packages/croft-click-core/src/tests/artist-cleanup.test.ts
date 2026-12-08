import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  cleanYouTubeArtistName,
  convertYouTubeMusicToPlayRecord,
  parseYouTubeMusicJsonContent,
} from '../youtube-music.js';
import { applyArtistCleanup, buildArtistCleanupPlan, buildCleanupBackup } from '../cleanup.js';
import { MAX_PDS_BATCH_SIZE, RECORD_TYPE } from '../config.js';
import type { PlayRecord, YouTubeMusicRecord } from '../types.js';
import type { Client } from '@atproto/lex';

const CLIENT_AGENT = 'malachite/v0.0.0';

function ytRecord(overrides: Partial<YouTubeMusicRecord> = {}): YouTubeMusicRecord {
  return {
    header: 'YouTube Music',
    title: 'Watched A Song',
    subtitles: [{ name: 'A Band - Topic' }],
    time: '2021-06-15T20:00:00Z',
    ...overrides,
  };
}

function stored(artistName: string, trackName = 'A Song'): PlayRecord {
  return {
    $type: 'fm.teal.feed.play',
    trackName,
    artists: [{ artistName }],
    playedTime: '2021-06-15T20:00:00.000Z',
    submissionClientAgent: CLIENT_AGENT,
    musicServiceUri: 'https://music.youtube.com/',
  };
}

describe('cleanYouTubeArtistName', () => {
  it('strips the auto-generated "- Topic" channel suffix', () => {
    assert.strictEqual(cleanYouTubeArtistName('mgk - Topic'), 'mgk');
    assert.strictEqual(cleanYouTubeArtistName('Kim Dracula - Topic'), 'Kim Dracula');
    assert.strictEqual(cleanYouTubeArtistName('Bring Me The Horizon - Topic'), 'Bring Me The Horizon');
  });

  it('accepts en and em dashes as well as the plain hyphen', () => {
    assert.strictEqual(cleanYouTubeArtistName('Grim Salvo – Topic'), 'Grim Salvo');
    assert.strictEqual(cleanYouTubeArtistName('SXMPRA — Topic'), 'SXMPRA');
  });

  it('leaves names that merely contain "Topic" alone', () => {
    assert.strictEqual(cleanYouTubeArtistName('Topic Band'), 'Topic Band');
    assert.strictEqual(cleanYouTubeArtistName('LeetStreet Boys'), 'LeetStreet Boys');
  });

  it('returns an empty name when only the suffix was stored', () => {
    assert.strictEqual(cleanYouTubeArtistName(' - Topic'), '');
  });

  it('tolerates trailing whitespace after the suffix', () => {
    assert.strictEqual(cleanYouTubeArtistName('mgk - Topic  '), 'mgk');
  });

  it('leaves whitespace on names that have no suffix alone', () => {
    assert.strictEqual(cleanYouTubeArtistName('LeetStreet Boys '), 'LeetStreet Boys ');
  });
});

describe('YouTube Music parsing cleanup (#205)', () => {
  it('skips podcast episodes', () => {
    const records = parseYouTubeMusicJsonContent([
      ytRecord(),
      ytRecord({ title: 'Watched Episode 12', subtitles: [{ name: 'WVFRM Podcast' }] }),
      ytRecord({ titleUrl: 'https://music.youtube.com/podcast/showId' }),
    ]);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0]!.title, 'Watched A Song');
  });

  it('keeps music published on an artist’s own channel', () => {
    const records = parseYouTubeMusicJsonContent([
      ytRecord({ subtitles: [{ name: 'LeetStreet Boys' }] }),
    ]);
    assert.strictEqual(records.length, 1);
  });

  it('drops everything outside Topic channels when songsOnly is set', () => {
    const records = parseYouTubeMusicJsonContent(
      [
        ytRecord(),
        ytRecord({ subtitles: [{ name: 'LeetStreet Boys' }] }),
        ytRecord({ title: 'Watched The News', subtitles: [{ name: 'Telex.hu' }] }),
        ytRecord({ title: 'Watched Episode 12', subtitles: [{ name: 'WVFRM Podcast' }] }),
      ],
      { songsOnly: true }
    );
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0]!.subtitles?.[0]?.name, 'A Band - Topic');
  });

  it('converts a Topic channel to a plain artist name', () => {
    const play = convertYouTubeMusicToPlayRecord(ytRecord(), CLIENT_AGENT);
    assert.strictEqual(play?.artists?.[0]?.artistName, 'A Band');
  });

  it('leaves a self-published artist name untouched', () => {
    const play = convertYouTubeMusicToPlayRecord(
      ytRecord({ subtitles: [{ name: 'LeetStreet Boys' }] }),
      CLIENT_AGENT
    );
    assert.strictEqual(play?.artists?.[0]?.artistName, 'LeetStreet Boys');
  });

  it('omits artists rather than storing an empty name', () => {
    const play = convertYouTubeMusicToPlayRecord(
      ytRecord({ subtitles: [{ name: ' - Topic' }] }),
      CLIENT_AGENT
    );
    assert.strictEqual(play?.artists, undefined);
  });
});

describe('buildArtistCleanupPlan', () => {
  it('finds stored records that still carry a channel suffix', () => {
    const plan = buildArtistCleanupPlan([
      { uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa', cid: 'bafy1', value: stored('mgk - Topic') },
      {
        uri: 'at://did:plc:abc/fm.teal.feed.play/3kbbb',
        cid: 'bafy2',
        value: stored('LeetStreet Boys', 'Their Song'),
      },
    ]);

    assert.strictEqual(plan.scanned, 2);
    assert.strictEqual(plan.changes.length, 1);

    const change = plan.changes[0]!;
    assert.strictEqual(change.rkey, '3kaaa');
    assert.strictEqual(change.before, 'mgk - Topic');
    assert.strictEqual(change.after, 'mgk');
    assert.strictEqual(change.value.artists?.[0]?.artistName, 'mgk');
    // Everything else is preserved verbatim, so the update is a rename only.
    assert.strictEqual(change.value.trackName, 'A Song');
    assert.strictEqual(change.value.playedTime, '2021-06-15T20:00:00.000Z');
    assert.strictEqual(change.value.musicServiceUri, 'https://music.youtube.com/');
    assert.strictEqual(change.record.cid, 'bafy1');
  });

  it('leaves the legacy collection to polish', () => {
    const plan = buildArtistCleanupPlan([
      {
        uri: 'at://did:plc:abc/fm.teal.alpha.feed.play/3kccc',
        cid: 'bafy3',
        value: stored('mgk - Topic'),
      },
    ]);
    assert.strictEqual(plan.scanned, 0);
    assert.strictEqual(plan.changes.length, 0);
  });

  it('ignores records with no artist', () => {
    const record = stored('placeholder');
    delete record.artists;
    const plan = buildArtistCleanupPlan([
      { uri: 'at://did:plc:abc/fm.teal.feed.play/3kddd', cid: 'bafy4', value: record },
    ]);
    assert.strictEqual(plan.changes.length, 0);
  });

  it('collapses duplicate artists left by the suffix', () => {
    const plan = buildArtistCleanupPlan([
      {
        uri: 'at://did:plc:abc/fm.teal.feed.play/3keee',
        cid: 'bafy5',
        value: { ...stored('mgk - Topic'), artists: [{ artistName: 'mgk - Topic' }, { artistName: 'mgk' }] },
      },
    ]);

    assert.strictEqual(plan.changes.length, 1);
    assert.deepStrictEqual(plan.changes[0]!.value.artists, [{ artistName: 'mgk' }]);
  });

  it('cleans artistNames written by other clients', () => {
    const value = {
      ...stored('placeholder'),
      artistNames: ['mgk - Topic', 'mgk', 'Bring Me The Horizon - Topic'],
    } as PlayRecord & { artistNames: string[] };
    delete value.artists;

    const plan = buildArtistCleanupPlan([
      { uri: 'at://did:plc:abc/fm.teal.feed.play/3kfff', cid: 'bafy6', value },
    ]);

    assert.strictEqual(plan.changes.length, 1);
    const cleaned = plan.changes[0]!.value as PlayRecord & { artistNames?: string[] };
    assert.deepStrictEqual(cleaned.artistNames, ['mgk', 'Bring Me The Horizon']);
    assert.strictEqual(cleaned.artists, undefined);
  });

  it('leaves records that merely duplicate an artist untouched', () => {
    const plan = buildArtistCleanupPlan([
      {
        uri: 'at://did:plc:abc/fm.teal.feed.play/3kggg',
        cid: 'bafy7',
        value: { ...stored('mgk'), artists: [{ artistName: 'mgk' }, { artistName: 'MGK' }] },
      },
    ]);
    assert.strictEqual(plan.changes.length, 0);
  });
});

describe('buildCleanupBackup', () => {
  it('holds the originals, with the keys needed to restore them', () => {
    const original = stored('mgk - Topic');
    const plan = buildArtistCleanupPlan([
      { uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa', cid: 'bafy1', value: original },
    ]);

    const backup = buildCleanupBackup(plan, '2026-12-06T00:00:00.000Z');

    assert.strictEqual(backup.createdAt, '2026-12-06T00:00:00.000Z');
    assert.strictEqual(backup.collection, 'fm.teal.feed.play');
    assert.deepStrictEqual(backup.records, [
      {
        uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa',
        cid: 'bafy1',
        rkey: '3kaaa',
        value: original,
      },
    ]);
  });
});

describe('applyArtistCleanup', () => {
  function fakeClient(resultFor: (index: number) => object = () => ({})) {
    const writes: any[] = [];
    const batches: any[][] = [];
    let call = 0;
    const client = {
      assertDid: 'did:plc:abc',
      xrpc: async (_method: unknown, opts: any) => {
        const batch = opts.body.writes;
        batches.push(batch);
        writes.push(...batch);
        return {
          body: { results: batch.map((_: unknown, i: number) => resultFor(call++ * 10 + i)) },
          headers: new Headers(),
        };
      },
    } as unknown as Client;
    return { client, writes, batches };
  }

  const plan = buildArtistCleanupPlan([
    { uri: 'at://did:plc:abc/fm.teal.feed.play/3kaaa', cid: 'bafy1', value: stored('mgk - Topic') },
  ]);

  it('rewrites the record in place under its existing key', async () => {
    const { client, writes } = fakeClient();
    const result = await applyArtistCleanup(client, plan);

    assert.deepStrictEqual(result, { updated: 1, failed: 0 });
    assert.strictEqual(writes.length, 1);
    assert.strictEqual(writes[0].$type, 'com.atproto.repo.applyWrites#update');
    assert.strictEqual(writes[0].collection, 'fm.teal.feed.play');
    assert.strictEqual(writes[0].rkey, '3kaaa');
    assert.strictEqual(writes[0].value.artists[0].artistName, 'mgk');
    assert.strictEqual(writes[0].value.playedTime, '2021-06-15T20:00:00.000Z');
  });

  it('writes nothing in dry-run', async () => {
    const { client, writes } = fakeClient();
    const result = await applyArtistCleanup(client, plan, { dryRun: true });

    assert.deepStrictEqual(result, { updated: 1, failed: 0 });
    assert.strictEqual(writes.length, 0);
  });

  it('counts a rejected write as failed, leaving the record alone', async () => {
    const { client } = fakeClient(() => ({ error: 'InvalidSwap' }));
    const result = await applyArtistCleanup(client, plan);

    assert.deepStrictEqual(result, { updated: 0, failed: 1 });
  });

  it('splits a plan larger than one PDS batch across several writes', async () => {
    const count = MAX_PDS_BATCH_SIZE + 37;
    const largePlan = buildArtistCleanupPlan(
      Array.from({ length: count }, (_, i) => ({
        uri: `at://did:plc:abc/${RECORD_TYPE}/3k${String(i).padStart(3, '0')}`,
        cid: `bafy${i}`,
        value: stored(`Artist ${i} - Topic`),
      }))
    );
    assert.strictEqual(largePlan.changes.length, count);

    const { client, writes, batches } = fakeClient();
    const progress: number[] = [];
    const result = await applyArtistCleanup(client, largePlan, {
      onProgress: (done) => progress.push(done),
    });

    assert.deepStrictEqual(result, { updated: count, failed: 0 });
    assert.deepStrictEqual(
      batches.map((batch) => batch.length),
      [MAX_PDS_BATCH_SIZE, count - MAX_PDS_BATCH_SIZE],
      'no write crosses the PDS batch limit'
    );
    assert.strictEqual(writes.length, count);
    assert.strictEqual(new Set(writes.map((write) => write.rkey)).size, count);

    // Every write still updates the original key with the cleaned name.
    for (const write of writes) {
      assert.strictEqual(write.$type, 'com.atproto.repo.applyWrites#update');
      assert.strictEqual(write.collection, RECORD_TYPE);
      assert.ok(!write.value.artists[0].artistName.endsWith(' - Topic'));
    }

    // Progress reaches the total exactly once per record, across batches.
    assert.deepStrictEqual(
      progress,
      Array.from({ length: count }, (_, i) => i + 1)
    );
  });

  it('does nothing for an empty plan', async () => {
    const { client, writes } = fakeClient();
    const result = await applyArtistCleanup(client, { scanned: 1, changes: [] });

    assert.deepStrictEqual(result, { updated: 0, failed: 0 });
    assert.strictEqual(writes.length, 0);
  });
});
