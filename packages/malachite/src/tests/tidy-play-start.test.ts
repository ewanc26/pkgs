import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { deterministicRkeys } from '@ewanc26/tid';
import {
  canonicalizeTimestamp,
  convertSpotifyToPlayRecord,
  filterNewRecords,
  type ExistingRecord,
  type PlayRecord,
  type SpotifyRecord,
} from '@ewanc26/croft-click-core';
import { buildTidyPlan, parseTidyFields, restorePlayStarts, SPOTIFY_SERVICE_URI, spotifyPlaysStillAtEnd, type TidyRecord } from '../lib/tidy.js';

const AGENT = 'malachite-test/0 ( https://example.invalid )';
const DID = 'did:plc:test';

const row = (over: Partial<SpotifyRecord> = {}): SpotifyRecord => ({
  ts: '2021-06-15T20:00:00Z',
  platform: 'web',
  ms_played: 180000,
  conn_country: 'GB',
  master_metadata_track_name: 'Song',
  master_metadata_album_artist_name: 'Artist',
  master_metadata_album_album_name: 'Album',
  ...over,
}) as SpotifyRecord;

/**
 * A Spotify play as the publisher stored it before the fix: at its end time,
 * under the rkey deterministicRkeys makes from that time (as publishRecords does).
 */
function published(endIso: string, over: Partial<PlayRecord> = {}, rkey?: string): TidyRecord {
  const key = rkey ?? deterministicRkeys([canonicalizeTimestamp(endIso)])[0]!;
  return {
    uri: `at://${DID}/fm.teal.feed.play/${key}`,
    cid: `cid-${key}`,
    value: {
      $type: 'fm.teal.feed.play',
      trackName: 'Song',
      artists: [{ artistName: 'Artist' }],
      playedTime: canonicalizeTimestamp(endIso),
      submissionClientAgent: AGENT,
      musicServiceUri: SPOTIFY_SERVICE_URI,
      ...over,
    } as PlayRecord,
  };
}

const playStartOnly = new Set(parseTidyFields('play-start'));

describe('tidy play-start', () => {
  it('moves a Spotify play from its end time to its start, keeping its rkey', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], { fields: playStartOnly, playStarts: [row()] });

    assert.equal(plan.changes.length, 1);
    const [change] = plan.changes;
    assert.equal(change!.uri, play.uri, 'the same record is replaced, not a new one');
    assert.equal(change!.cid, play.cid);
    assert.equal(change!.after.playedTime, '2021-06-15T19:57:00.000Z');
    assert.deepEqual(change!.fields, ['playedTime']);
    assert.equal(plan.counts.playedTime, 1);
    assert.equal(plan.playStarts?.restored, 1);
  });

  it('leaves non-Spotify plays alone, even when a row matches their time and track', async () => {
    const lastfm = published('2021-06-15T20:00:00Z', { musicServiceUri: 'https://www.last.fm/' });
    const plan = await buildTidyPlan([lastfm], { fields: playStartOnly, playStarts: [row()] });
    assert.equal(plan.changes.length, 0);
    assert.equal(plan.playStarts?.restored, 0);
  });

  it('is a no-op when run again on its own output', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const first = await buildTidyPlan([play], { fields: playStartOnly, playStarts: [row()] });
    const moved: TidyRecord = { ...play, value: first.changes[0]!.after };

    const second = await buildTidyPlan([moved], { fields: playStartOnly, playStarts: [row()] });
    assert.equal(second.changes.length, 0);
    assert.equal(second.playStarts?.alreadyRestored, 1);
  });

  it('leaves a Spotify play alone when no export row has its stored time', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], { fields: playStartOnly, playStarts: [row({ ts: '2020-01-01T00:00:00Z' })] });
    assert.equal(plan.changes.length, 0);
    assert.equal(plan.playStarts?.unmatched, 1);
  });

  it('leaves a play alone when its export rows give different start times', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], {
      fields: playStartOnly,
      playStarts: [row({ ms_played: 180000 }), row({ ms_played: 60000 })],
    });
    assert.equal(plan.changes.length, 0);
    assert.equal(plan.playStarts?.ambiguous, 1);
  });

  it('treats the same play exported twice with the same length as one play', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], { fields: playStartOnly, playStarts: [row(), row()] });
    assert.equal(plan.changes.length, 1);
    assert.equal(plan.playStarts?.ambiguous, 0);
  });

  it('does not change a zero-length play, which starts when it ends', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], { fields: playStartOnly, playStarts: [row({ ms_played: 0 })] });
    assert.equal(plan.changes.length, 0);
    assert.equal(plan.playStarts?.restored, 0);
  });

  it('leaves a play alone when an export row both ends and starts at its stored time', () => {
    // A second play of the same track that started at 20:00:00 (ended 20:03:00):
    // this record could be unmoved at 20:00:00 or already moved to it.
    const play = published('2021-06-15T20:00:00Z');
    const other = row({ ts: '2021-06-15T20:03:00Z', ms_played: 180000 });
    const plan = restorePlayStarts([play], [row(), other]);
    assert.equal(plan.values[0]!.playedTime, '2021-06-15T20:00:00.000Z');
    assert.equal(plan.summary.ambiguous, 1);
  });

  it('leaves a moved play alone when this export does not have its row', () => {
    // Moved to 19:57:00 by an earlier run; this export only holds other plays.
    const moved = published('2021-06-15T19:57:00Z', { playedTime: '2021-06-15T19:57:00.000Z' });
    const plan = restorePlayStarts([moved], [row({ ts: '2021-06-15T19:00:00Z' })]);
    assert.equal(plan.values[0]!.playedTime, '2021-06-15T19:57:00.000Z');
    assert.equal(plan.summary.unmatched, 1);
  });

  it('leaves an unmoved play alone when a back-to-back play starts at its time, counting it as probably moved', () => {
    // The export has only B (20:00:00 to 20:03:00); A is unmoved at 20:00:00 but its own row is missing.
    const a = published('2021-06-15T20:00:00Z');
    const plan = restorePlayStarts([a], [row({ ts: '2021-06-15T20:03:00Z', ms_played: 180000 })]);
    assert.equal(plan.values[0]!.playedTime, '2021-06-15T20:00:00.000Z');
    assert.equal(plan.summary.alreadyRestored, 1);
  });

  it('moves every play the same way whatever order they were published in', () => {
    const plays = [
      published('2021-06-15T21:00:00Z', { trackName: 'Other' }),
      published('2021-06-15T20:00:00Z'),
    ];
    const exports = [row(), row({ ts: '2021-06-15T21:00:00Z', master_metadata_track_name: 'Other', ms_played: 240000 })];
    const { values, summary } = restorePlayStarts(plays, exports);
    assert.equal(values[0]!.playedTime, '2021-06-15T20:56:00.000Z');
    assert.equal(values[1]!.playedTime, '2021-06-15T19:57:00.000Z');
    assert.equal(summary.restored, 2);
  });

  it('ignores planning when play-start is not in the fields', async () => {
    const play = published('2021-06-15T20:00:00Z');
    const plan = await buildTidyPlan([play], { fields: new Set(parseTidyFields('albums')), playStarts: [row()] });
    assert.equal(plan.changes.length, 0);
    assert.equal(plan.playStarts, undefined);
  });

  it('sets the start for each play in a list, and changes nothing else', async () => {
    const plays = [
      published('2021-06-15T20:00:00Z'),
      published('2021-06-15T21:00:00Z', { trackName: 'Other' }, undefined),
    ];
    const exports = [row(), row({ ts: '2021-06-15T21:00:00Z', master_metadata_track_name: 'Other', ms_played: 240000 })];
    const { values } = restorePlayStarts(plays, exports);
    assert.equal(values[0]!.playedTime, '2021-06-15T19:57:00.000Z');
    assert.equal(values[1]!.playedTime, '2021-06-15T20:56:00.000Z');
    assert.equal(values[1]!.trackName, 'Other');
  });
});

describe('tidy play-start and re-importing the export', () => {
  it('a re-import after the repair publishes nothing new', () => {
    const endIso = '2021-06-15T20:00:00Z';
    const play = published(endIso);
    const { values } = restorePlayStarts([play], [row()]);
    const existing = new Map<string, ExistingRecord>([[play.uri, { uri: play.uri, cid: play.cid, value: values[0]! }]]);

    const incoming = convertSpotifyToPlayRecord(row(), AGENT);
    assert.ok(incoming);
    assert.deepEqual(filterNewRecords([incoming], existing), []);
  });

  it('a re-import before the repair would publish a long play a second time', () => {
    const play = published('2021-06-15T20:00:00Z');
    const existing = new Map<string, ExistingRecord>([[play.uri, { uri: play.uri, cid: play.cid, value: play.value }]]);

    const incoming = convertSpotifyToPlayRecord(row(), AGENT);
    assert.ok(incoming);
    assert.equal(filterNewRecords([incoming], existing).length, 1);
  });
});

describe('spotifyPlaysStillAtEnd (the Spotify import check)', () => {
  it('counts unmoved plays that the export would move', () => {
    assert.equal(spotifyPlaysStillAtEnd([published('2021-06-15T20:00:00Z')], [row()]), 1);
  });

  it('counts nothing once the plays are moved', () => {
    const play = published('2021-06-15T20:00:00Z');
    const moved = { ...play, value: restorePlayStarts([play], [row()]).values[0]! };
    assert.equal(spotifyPlaysStillAtEnd([moved], [row()]), 0);
  });

  it('counts nothing for an export that does not cover the stored plays', () => {
    assert.equal(spotifyPlaysStillAtEnd([published('2021-06-15T20:00:00Z')], [row({ ts: '2020-01-01T00:00:00Z' })]), 0);
  });
});

describe('parseTidyFields and play-start', () => {
  it('leaves play-start out of the default fields', () => {
    assert.equal(parseTidyFields(undefined).has('play-start'), false);
    assert.equal(parseTidyFields('').has('play-start'), false);
  });

  it('accepts play-start when asked for it', () => {
    assert.deepEqual([...parseTidyFields('play-start')], ['play-start']);
  });
});
