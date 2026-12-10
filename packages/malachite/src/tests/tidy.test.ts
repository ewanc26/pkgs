import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MusicBrainzArtistResolver,
  MusicBrainzClient,
  MusicBrainzRecordingReleases,
  MusicBrainzReleaseResolver,
  preferredRelease,
  RateLimiter,
  releaseTitleSkeleton,
  stripReleaseSuffix,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '@ewanc26/croft-click-core';
import { applyTidyPlan, buildTidyPlan, copyFilledArtists, fillMissingArtistsWith, parseTidyFields } from '../lib/tidy.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRecordingReleasesCache, createReleaseTitleCache } from '../utils/musicbrainz-cache.js';

const AGENT = 'malachite-test/0 ( https://example.invalid )';
const FAST = { retryDelayMs: 0, requestIntervalMs: 0 };

const record = (over: Partial<PlayRecord>, n = 1) => ({
  uri: `at://did:plc:x/fm.teal.feed.play/${n}`,
  cid: `c${n}`,
  value: {
    $type: 'fm.teal.feed.play',
    trackName: 'Щелкунчик',
    playedTime: '2024-03-10T12:00:00.000Z',
    submissionClientAgent: 'test',
    musicServiceUri: 'https://www.last.fm/',
    artists: [{ artistName: 'passmurny' }],
    ...over,
  } as PlayRecord,
});

const recording = (releaseTitle: string) => ({
  recordings: [{
    id: '11111111-2222-3333-4444-555555555555',
    score: 100,
    title: 'Щелкунчик',
    'artist-credit': [{ name: 'passmurny', artist: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'passmurny' } }],
    releases: [{ id: '99999999-8888-7777-6666-555555555555', title: releaseTitle }],
  }],
});

function stub(body: unknown) {
  const calls: string[] = [];
  const impl = (async (url: string | URL) => {
    calls.push(String(url));
    return { ok: true, status: 200, json: async () => body } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('stripReleaseSuffix', () => {
  it('drops Apple suffixes and keeps everything else', () => {
    assert.equal(stripReleaseSuffix('Щелкунчик - Single'), 'Щелкунчик');
    assert.equal(stripReleaseSuffix('Blame – EP'), 'Blame');
    assert.equal(stripReleaseSuffix('Single'), 'Single');
    assert.equal(stripReleaseSuffix('Singles - Live'), 'Singles - Live');
  });
});

describe('album helpers', () => {
  it('folds look-alike letters, case and punctuation only', () => {
    assert.equal(releaseTitleSkeleton('Лiрика'), releaseTitleSkeleton('Лірика'));
    assert.equal(releaseTitleSkeleton('МЁД'), releaseTitleSkeleton('Мёд'));
    assert.equal(releaseTitleSkeleton('Всё, что вокруг'), releaseTitleSkeleton('Всё Что Вокруг'));
    assert.equal(releaseTitleSkeleton('Дом - Single'), releaseTitleSkeleton('Дом'));
    assert.notEqual(releaseTitleSkeleton('Дом'), releaseTitleSkeleton('Дым'));
  });

  it('prefers an official album, then the earliest, over compilations and singles', () => {
    const pick = (releases: Parameters<typeof preferredRelease>[0]) => preferredRelease(releases)?.id;
    assert.equal(pick([
      { id: 'comp', 'release-group': { 'primary-type': 'Album', 'secondary-types': ['Compilation'] } },
      { id: 'single', date: '2014', 'release-group': { 'primary-type': 'Single' } },
      { id: 'late', date: '2016', 'release-group': { 'primary-type': 'Album' } },
      { id: 'early', date: '2015', 'release-group': { 'primary-type': 'Album' } },
      { id: 'bootleg', date: '2010', status: 'Bootleg', 'release-group': { 'primary-type': 'Album' } },
    ]), 'early');
    assert.equal(pick([{ id: 'only', 'release-group': { 'secondary-types': ['Compilation'] } }]), 'only');
    assert.equal(pick([]), undefined);
  });
});

describe('tidy plan', () => {
  it('strips album suffixes without any network access', async () => {
    const plan = await buildTidyPlan(
      [record({ releaseName: 'Щелкунчик - Single' }, 1), record({ releaseName: 'Щелкунчик' }, 2)],
      { fields: parseTidyFields('albums') },
    );
    assert.equal(plan.changes.length, 1);
    assert.deepEqual(plan.changes[0].fields, ['releaseName']);
    assert.equal(plan.changes[0].after.releaseName, 'Щелкунчик');
  });

  it('adds MBIDs, but a release MBID only for the record\'s own album', async () => {
    const own = stub(recording('Щелкунчик'));
    const ownPlan = await buildTidyPlan([record({ releaseName: 'Щелкунчик - Single' })], {
      fields: parseTidyFields('albums,mbids'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: own.impl, ...FAST }),
    });
    assert.deepEqual(ownPlan.changes[0].fields, ['releaseName', 'recordingMbId', 'releaseMbId']);
    assert.equal(own.calls.length, 1);

    const other = stub(recording('Best Of Everything'));
    const otherPlan = await buildTidyPlan([record({ releaseName: 'Щелкунчик' })], {
      fields: parseTidyFields('mbids'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: other.impl, ...FAST }),
    });
    assert.deepEqual(otherPlan.changes[0].fields, ['recordingMbId']);
  });

  it('looks each distinct track up once', async () => {
    const { impl, calls } = stub(recording('Щелкунчик'));
    const plan = await buildTidyPlan(
      [record({ releaseName: 'Щелкунчик' }, 1), record({ releaseName: 'Щелкунчик', playedTime: '2024-03-11T00:00:00.000Z' }, 2)],
      {
        fields: parseTidyFields('mbids'),
        recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
      },
    );
    assert.equal(calls.length, 1);
    assert.equal(plan.changes.length, 2);
  });

  it('picks the release named like the record\'s album, not the first one', async () => {
    const body = recording('Best Of Everything');
    body.recordings[0].releases.push({ id: '12121212-3434-5656-7878-909090909090', title: 'Щелкунчик - Single' });
    const { impl } = stub(body);
    const plan = await buildTidyPlan([record({ releaseName: 'Щелкунчик' })], {
      fields: parseTidyFields('mbids'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(plan.changes[0].after.releaseMbId, 'mbid:12121212-3434-5656-7878-909090909090');
  });

  it('does not take a same-titled recording by another artist', async () => {
    const body = recording('Щелкунчик');
    body.recordings[0]['artist-credit'] = [{ name: 'Someone Else', artist: { id: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Someone Else' } }];
    const { impl, calls } = stub({ ...body, count: 1 });
    const plan = await buildTidyPlan([record({ releaseName: 'Щелкунчик' })], {
      fields: parseTidyFields('mbids'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(plan.changes.length, 0);
    assert.equal(calls.length, 1);
  });

  it('rewrites artist spellings through the resolver', async () => {
    const { impl } = stub({ artists: [{ id: '11111111-1111-1111-1111-111111111111', name: 'Чайковский', aliases: [{ name: 'Tchaikovsky' }] }] });
    const plan = await buildTidyPlan([record({ artists: [{ artistName: 'Tchaikovsky' }] })], {
      fields: parseTidyFields('artists'),
      artistResolver: new MusicBrainzArtistResolver({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(plan.counts.artists, 1);
    assert.equal(plan.changes[0].after.artists?.[0].artistName, 'Чайковский');
  });

  it('fills missing artists, and only when asked', async () => {
    const gap = record({ artists: undefined }, 1);
    const named = record({ artists: [{ artistName: 'Tchaikovsky' }] }, 2);
    const seen: number[] = [];
    const filler = async (values: PlayRecord[]) => {
      seen.push(values.length);
      return {
        records: values.map((value) => (value.artists?.length ? value : { ...value, artists: [{ artistName: 'Filled Artist' }] })),
        unavailable: 0,
      };
    };

    const plan = await buildTidyPlan([gap, named], {
      fields: parseTidyFields('artists'),
      artistFiller: filler,
    });
    assert.deepEqual(seen, [2]);
    assert.equal(plan.changes.length, 1);
    assert.equal(plan.changes[0].uri, gap.uri);
    assert.equal(plan.changes[0].after.artists?.[0].artistName, 'Filled Artist');

    // Without the artists field, the filler is not run at all.
    const untouched = await buildTidyPlan([gap], {
      fields: parseTidyFields('albums'),
      artistFiller: filler,
    });
    assert.deepEqual(seen, [2]);
    assert.equal(untouched.changes.length, 0);
  });

  it('copies only the artists from a fill, never the release or recording fields', () => {
    const value = record({ artists: undefined, trackName: 'Song', releaseName: 'Album X' }, 3).value;
    const enriched: PlayRecord = {
      ...value,
      artists: [{ artistName: 'Real Artist' }],
      releaseName: 'Now That’s Music 50',
      releaseMbId: 'compilation-mbid',
      recordingMbId: 'recording-mbid',
      isrc: 'GBXXX0000001',
      duration: 210,
    };
    const filled = copyFilledArtists(value, enriched);
    assert.deepEqual(filled.artists, [{ artistName: 'Real Artist' }]);
    assert.equal(filled.releaseName, 'Album X');
    assert.equal(filled.releaseMbId, undefined);
    assert.equal(filled.recordingMbId, undefined);
    assert.equal(filled.isrc, undefined);
    assert.equal(filled.duration, undefined);

    // Records that already have an artist, or got no match, are returned as they were.
    const named = record({ artists: [{ artistName: 'Kept' }] }, 4).value;
    assert.equal(copyFilledArtists(named, enriched), named);
    assert.equal(copyFilledArtists(value, undefined), value);
  });

  it('looks up only the gap records, tolerates a missing musicServiceUri, and maps results by index', async () => {
    const named = record({ artists: [{ artistName: 'Kept' }] }, 6).value;
    const noUri = record({ artists: undefined, musicServiceUri: undefined }, 7).value;
    const withUri = record({ artists: undefined, musicServiceUri: 'https://music.apple.com/x' }, 8).value;
    const sent: PlayRecord[] = [];
    const result = await fillMissingArtistsWith([named, noUri, withUri], async (records) => {
      sent.push(...records);
      return {
        records: records.map((value) => ({ ...value, artists: [{ artistName: `Found ${value.trackName}` }] })),
        unavailable: 1,
      };
    });
    // Only the two gaps are looked up, and the lookup never sees an undefined URI.
    assert.equal(sent.length, 2);
    assert.ok(sent.every((value) => typeof value.musicServiceUri === 'string'));
    assert.equal(sent[0].musicServiceUri, '');
    // The named record is returned untouched, and each gap gets its own match.
    assert.equal(result.records[0], named);
    assert.equal(result.records[1].musicServiceUri, undefined);
    assert.equal(result.records[1].artists?.[0].artistName, `Found ${noUri.trackName}`);
    assert.equal(result.records[2].artists?.[0].artistName, `Found ${withUri.trackName}`);
    assert.equal(result.filled, 2);
    assert.equal(result.unavailable, 1);
  });

  it('does not attach a compilation release to a filled play, and reports outages', async () => {
    const gap = record({ artists: undefined, releaseName: 'Album X' }, 5);
    const plan = await buildTidyPlan([gap], {
      fields: parseTidyFields('artists,albums,mbids'),
      artistFiller: async (values) => ({
        records: values.map((value) => copyFilledArtists(value, {
          ...value,
          artists: [{ artistName: 'Filled Artist' }],
          releaseName: 'Now That’s Music 50',
          releaseMbId: 'compilation-mbid',
        })),
        unavailable: 2,
      }),
    });
    assert.equal(plan.unavailable, 2);
    const change = plan.changes[0];
    assert.equal(change.after.artists?.[0].artistName, 'Filled Artist');
    assert.equal(change.after.releaseMbId, undefined);
    assert.equal(change.after.releaseName, 'Album X');
  });

  it('skips records whose only change is an artist MBID unless asked', async () => {
    const artistSearch = { artists: [{ id: '22222222-2222-2222-2222-222222222222', name: 'passmurny' }], count: 1 };
    const run = async (artistMbidOnly: boolean, releaseName?: string) => {
      const { impl } = stub(artistSearch);
      return buildTidyPlan([record(releaseName ? { releaseName } : {})], {
        fields: parseTidyFields('artists,albums'),
        artistMbidOnly,
        artistResolver: new MusicBrainzArtistResolver({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
      });
    };

    const skipped = await run(false);
    assert.equal(skipped.changes.length, 0);
    assert.equal(skipped.artistMbidOnlySkipped, 1);

    assert.equal((await run(true)).changes.length, 1);

    // With another change in the same record, the artist MBID rides along.
    const together = await run(false, 'Щелкунчик - Single');
    assert.deepEqual(together.changes[0].fields, ['artists', 'releaseName']);
    assert.equal(together.changes[0].after.artists?.[0].artistMbId, 'mbid:22222222-2222-2222-2222-222222222222');
  });

  it('honours the recording batch size', async () => {
    const { impl, calls } = stub({ recordings: [], count: 0 });
    const tracks = ['Один', 'Два', 'Три'].map((trackName, i) => record({ trackName, releaseName: 'Альбом' }, i));
    const plan = await buildTidyPlan(tracks, {
      fields: parseTidyFields('mbids'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, recordingBatchSize: 2, ...FAST }),
    });
    assert.equal(calls.length, 2);
    assert.equal(plan.recordingIndividualLookups, 0);
  });

  it('fills a missing album from other plays of the same recording, by majority', async () => {
    const rec = 'mbid:0846a21c-e963-4628-9178-ee82638f8741';
    const rel = 'mbid:cbc40449-e74c-4c14-85a6-ae5e2183aa52';
    const plan = await buildTidyPlan([
      record({ recordingMbId: rec, releaseName: 'Лiрика', releaseMbId: rel }, 1),
      record({ recordingMbId: rec, releaseName: 'Лiрика' }, 2),
      record({ recordingMbId: rec }, 3),
      // No recording MBID: matched by artist and title instead.
      record({}, 4),
    ], { fields: parseTidyFields('album-fill') });
    assert.equal(plan.albumsFilledFromPlays, 2);
    assert.deepEqual(plan.changes.map((c) => [c.uri.split('/').pop(), c.after.releaseName, c.after.releaseMbId]), [
      ['3', 'Лiрика', rel],
      ['4', 'Лiрика', rel],
    ]);
  });

  it('takes the album the session was playing when the track is known on it', async () => {
    const at = (minute: number) => `2017-09-25T17:${String(minute).padStart(2, '0')}:00.000Z`;
    const play = (n: number, trackName: string, minute: number, releaseName?: string) =>
      record({ trackName, playedTime: at(minute), artists: [{ artistName: 'The xx' }], ...(releaseName ? { releaseName } : {}) }, n);
    const plan = await buildTidyPlan([
      // Heard twice as the single, once on the album: the majority would say single.
      play(1, 'Angels', 1, 'Angels - Single'),
      play(2, 'Angels', 5, 'Angels - Single'),
      play(3, 'Angels', 9, 'Coexist'),
      // Played through Coexist: the album is what the session was playing.
      play(4, 'Chained', 20, 'Coexist'),
      play(5, 'Angels', 24),
      play(6, 'Fiction', 28, 'Coexist'),
      // A placeholder counts as no album; this one has no session around it.
      play(7, 'Angels', 59, '<Unknown>'),
    ], { fields: parseTidyFields('album-fill') });
    assert.deepEqual(plan.changes.map((c) => [c.uri.split('/').pop(), c.after.releaseName]), [
      ['5', 'Coexist'],
      ['7', 'Angels - Single'],
    ]);
  });

  it('leaves the album empty when no album has most of the plays', async () => {
    const plan = await buildTidyPlan([
      record({ releaseName: 'Single', playedTime: '2024-03-10T10:00:00.000Z' }, 1),
      record({ releaseName: 'Album', playedTime: '2024-03-10T12:00:00.000Z' }, 2),
      record({ playedTime: '2024-03-10T14:00:00.000Z' }, 3),
    ], { fields: parseTidyFields('album-fill') });
    assert.equal(plan.changes.length, 0);
  });

  it('fills a missing album from MusicBrainz, preferring the album to a compilation', async () => {
    const body = recording('Hits 2015');
    body.recordings[0].releases = [
      { id: '99999999-8888-7777-6666-555555555555', title: 'Hits 2015', 'release-group': { 'primary-type': 'Album', 'secondary-types': ['Compilation'] } },
      { id: '12121212-3434-5656-7878-909090909090', title: 'Щелкунчик', 'release-group': { 'primary-type': 'Album' } },
    ] as never;
    const { impl } = stub(body);
    const plan = await buildTidyPlan([record({})], {
      fields: parseTidyFields('album-fill'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(plan.albumsFilledFromMusicBrainz, 1);
    assert.equal(plan.changes[0].after.releaseName, 'Щелкунчик');
    assert.equal(plan.changes[0].after.releaseMbId, 'mbid:12121212-3434-5656-7878-909090909090');
    // album-fill alone doesn't add the recording MBID; mbids does.
    assert.equal(plan.changes[0].after.recordingMbId, undefined);
  });

  it('does not take an album from another recording than the play names', async () => {
    const { impl } = stub(recording('Щелкунчик'));
    const plan = await buildTidyPlan([record({ recordingMbId: 'mbid:00000000-0000-0000-0000-000000000000' })], {
      fields: parseTidyFields('album-fill'),
      recordingClient: new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(plan.changes.length, 0);
  });

  it('retitles albums to MusicBrainz\'s spelling, but only of the same title', async () => {
    const { impl, calls } = stub({ releases: [
      { id: 'cbc40449-e74c-4c14-85a6-ae5e2183aa52', title: 'Лірика' },
      { id: '12121212-3434-5656-7878-909090909090', title: 'Something Else' },
    ] });
    const plan = await buildTidyPlan([
      record({ releaseName: 'Лiрика', releaseMbId: 'mbid:cbc40449-e74c-4c14-85a6-ae5e2183aa52' }, 1),
      record({ releaseName: 'Лірика', releaseMbId: 'mbid:cbc40449-e74c-4c14-85a6-ae5e2183aa52' }, 2),
      record({ releaseName: 'Щелкунчик', releaseMbId: 'mbid:12121212-3434-5656-7878-909090909090' }, 3),
    ], {
      fields: parseTidyFields('album-names'),
      releaseResolver: new MusicBrainzReleaseResolver({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(calls.length, 1);
    assert.equal(plan.albumTitlesRenamed, 1);
    assert.deepEqual(plan.changes.map((c) => [c.uri.split('/').pop(), c.after.releaseName]), [['1', 'Лірика']]);
  });

  it('counts a release batch MusicBrainz rejects as unavailable and caches nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'malachite-tidy-rejected-'));
    try {
      const impl = (async () => ({
        ok: false, status: 400, json: async () => ({}), text: async () => 'bad query',
      }) as unknown as Response) as unknown as typeof fetch;
      const cache = createReleaseTitleCache(dir);
      const plan = await buildTidyPlan([
        record({ releaseName: 'Лiрика', releaseMbId: 'mbid:cbc40449-e74c-4c14-85a6-ae5e2183aa52' }, 1),
      ], {
        fields: parseTidyFields('album-names'),
        releaseResolver: new MusicBrainzReleaseResolver({
          userAgent: AGENT, fetchImpl: impl, ...FAST, batchRetryPauseMs: 0, cache,
        }),
      });
      assert.equal(plan.albumTitlesRenamed, 0);
      assert.equal(plan.unavailable, 1);
      assert.equal(cache.get('cbc40449-e74c-4c14-85a6-ae5e2183aa52'), undefined);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps album titles and recording releases on disk, so the next run asks nothing', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'malachite-tidy-cache-'));
    try {
      const records = [
        record({ releaseName: 'Лiрика', releaseMbId: 'mbid:cbc40449-e74c-4c14-85a6-ae5e2183aa52' }, 1),
        record({ releaseName: 'Пусто', releaseMbId: 'mbid:12121212-3434-5656-7878-909090909090' }, 2),
      ];
      const run = async () => {
        const { impl, calls } = stub({ releases: [{ id: 'cbc40449-e74c-4c14-85a6-ae5e2183aa52', title: 'Лірика' }] });
        const plan = await buildTidyPlan(records, {
          fields: parseTidyFields('album-names'),
          releaseResolver: new MusicBrainzReleaseResolver({
            userAgent: AGENT, fetchImpl: impl, ...FAST, cache: createReleaseTitleCache(dir),
          }),
        });
        return { calls: calls.length, renamed: plan.albumTitlesRenamed };
      };
      assert.deepEqual(await run(), { calls: 1, renamed: 1 });
      assert.deepEqual(await run(), { calls: 0, renamed: 1 });

      const releases = createRecordingReleasesCache(dir);
      releases.set('f0630d23-6ade-4aad-8458-8e5d77f0ab8a', [{ releaseMbId: 'mbid:8cc706f2-af75-4ecd-b86f-f5ef39869769', title: 'Myth' }]);
      releases.set('00000000-0000-0000-0000-000000000000', null);
      assert.equal(releases.get('f0630d23-6ade-4aad-8458-8e5d77f0ab8a')?.[0]?.title, 'Myth');
      assert.equal(releases.get('00000000-0000-0000-0000-000000000000'), null);
      assert.equal(releases.get('11111111-1111-1111-1111-111111111111'), undefined);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('moves a song heard mid-album off its single, when MusicBrainz lists it on the album', async () => {
    const album = "This Won't Be The Last Time";
    const albumId = 'mbid:8cc706f2-af75-4ecd-b86f-f5ef39869769';
    const play = (n: number, trackName: string, minute: number, releaseName: string, releaseMbId: string, recordingMbId: string) =>
      record({ trackName, releaseName, releaseMbId, recordingMbId, playedTime: `2026-12-07T16:${String(minute).padStart(2, '0')}:00.000Z`, artists: [{ artistName: 'acloudyskye' }] }, n);
    const { impl, calls } = stub({ recordings: [{
      id: 'f0630d23-6ade-4aad-8458-8e5d77f0ab8a',
      releases: [
        { id: 'cda87296-7351-4352-9804-f4f326972200', title: 'Myth' },
        { id: '8cc706f2-af75-4ecd-b86f-f5ef39869769', title: album },
      ],
    }] });
    const plan = await buildTidyPlan([
      play(1, 'Shoots', 55, album, albumId, 'mbid:57b0a01f-6f45-4f6a-b71e-066f3dd7453a'),
      play(2, 'Myth', 59, 'Myth', 'mbid:cda87296-7351-4352-9804-f4f326972200', 'mbid:f0630d23-6ade-4aad-8458-8e5d77f0ab8a'),
      record({ trackName: 'Bones', releaseName: album, releaseMbId: albumId, playedTime: '2026-12-07T17:03:00.000Z', artists: [{ artistName: 'acloudyskye' }] }, 3),
    ], {
      fields: parseTidyFields('album-context'),
      recordingReleases: new MusicBrainzRecordingReleases({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(calls.length, 1);
    assert.match(decodeURIComponent(calls[0]), /rid:\("f0630d23-6ade-4aad-8458-8e5d77f0ab8a"\)/);
    assert.equal(plan.albumsFixedFromSessions, 1);
    assert.deepEqual(plan.changes.map((c) => [c.uri.split('/').pop(), c.after.releaseName, c.after.releaseMbId]), [
      ['2', album, albumId],
    ]);
  });

  it('moves a song onto the session\'s album when other plays show it there, without asking MusicBrainz', async () => {
    const at = (minute: number) => `2017-09-25T17:${String(minute).padStart(2, '0')}:00.000Z`;
    const play = (n: number, trackName: string, minute: number, releaseName: string) =>
      record({ trackName, playedTime: at(minute), releaseName, artists: [{ artistName: 'The xx' }] }, n);
    const { impl, calls } = stub({ recordings: [] });
    const plan = await buildTidyPlan([
      play(1, 'Angels', 1, 'Coexist'),
      play(2, 'Chained', 20, 'Coexist'),
      play(3, 'Angels', 24, 'Angels - Single'),
      play(4, 'Fiction', 28, 'Coexist'),
    ], {
      fields: parseTidyFields('album-context'),
      recordingReleases: new MusicBrainzRecordingReleases({ userAgent: AGENT, fetchImpl: impl, ...FAST }),
    });
    assert.equal(calls.length, 0);
    assert.deepEqual(plan.changes.map((c) => [c.uri.split('/').pop(), c.after.releaseName]), [['3', 'Coexist']]);
  });

  it('leaves a play alone when its song is not known on the session\'s album, or the neighbours disagree', async () => {
    const at = (minute: number) => `2017-09-25T17:${String(minute).padStart(2, '0')}:00.000Z`;
    const play = (n: number, trackName: string, minute: number, releaseName: string) =>
      record({ trackName, playedTime: at(minute), releaseName, artists: [{ artistName: 'The xx' }] }, n);
    const plan = await buildTidyPlan([
      // Artist shuffle: Crystalised is from I See You, not xx.
      play(1, 'Dangerous', 1, 'xx'),
      play(2, 'Crystalised', 5, 'I See You'),
      play(3, 'A Violent Noise', 9, 'xx'),
      // Neighbours from two albums.
      play(4, 'Night Time', 40, 'I See You'),
      play(5, 'Angels', 44, 'Angels - Single'),
      play(6, 'Islands', 48, 'xx'),
    ], { fields: parseTidyFields('album-context') });
    assert.equal(plan.changes.length, 0);
  });

  it('rejects unknown fields', () => {
    assert.throws(() => parseTidyFields('artists,covers'), /covers/);
  });
});

describe('applyTidyPlan', () => {
  const change = (n: number) => ({
    uri: `at://did:plc:x/fm.teal.feed.play/${n}`,
    cid: `c${n}`,
    before: record({}, n).value,
    after: { ...record({}, n).value, artists: [{ artistName: 'Рахманинов' }] },
    fields: ['artists' as const],
  });
  const plan = (n: number) => ({ changes: Array.from({ length: n }, (_, i) => change(i + 1)) }) as any;

  it('updates every record in place, in batches of 200', async () => {
    const calls: any[] = [];
    const client = {
      assertDid: 'did:plc:x',
      xrpc: async (_m: unknown, { body }: any) => { calls.push(body); return { body: { results: [] }, headers: new Headers() }; },
    } as any;
    const result = await applyTidyPlan(client, plan(250));
    assert.deepEqual(result, { updated: 250, failed: 0, cancelled: false });
    assert.equal(calls.length, 2);
    assert.equal(calls[0].writes.length, 200);
    const write = calls[0].writes[0];
    assert.equal(write.$type, 'com.atproto.repo.applyWrites#update');
    assert.equal(write.collection, 'fm.teal.feed.play');
    assert.equal(write.rkey, '1');
    assert.equal(write.value.artists[0].artistName, 'Рахманинов');
    assert.equal(write.value.$type, 'fm.teal.feed.play');
  });

  it('falls back to putRecord guarded by the planned CID when a batch fails', async () => {
    const puts: any[] = [];
    const client = {
      assertDid: 'did:plc:x',
      xrpc: async (_m: unknown, { body: input }: any) => {
        if (input.writes) throw new Error('InvalidRequest');
        if (input.rkey === '2') throw new Error('InvalidSwap');
        puts.push(input);
        return { body: {}, headers: new Headers() };
      },
    } as any;
    const result = await applyTidyPlan(client, plan(3));
    assert.deepEqual(result, { updated: 2, failed: 1, cancelled: false });
    assert.deepEqual(puts.map((p) => [p.rkey, p.swapRecord]), [['1', 'c1'], ['3', 'c3']]);
  });

  it('waits out a 429 until the reset the server names, then retries the batch', async () => {
    let attempts = 0;
    const waits: Date[] = [];
    const client = {
      assertDid: 'did:plc:x',
      xrpc: async () => {
        attempts++;
        if (attempts === 1) {
          const err: any = new Error('Rate Limit Exceeded');
          err.status = 429;
          err.headers = new Headers({ 'ratelimit-limit': '5000', 'ratelimit-remaining': '0', 'ratelimit-reset': '1', 'ratelimit-policy': '5000;w=3600' });
          throw err;
        }
        return { body: { results: [] }, headers: new Headers({ 'ratelimit-limit': '5000', 'ratelimit-remaining': '4000', 'ratelimit-reset': '3600', 'ratelimit-policy': '5000;w=3600' }) };
      },
    } as any;
    const started = Date.now();
    const result = await applyTidyPlan(client, plan(3), { onWait: (info) => waits.push(new Date(info.resumeAt)) });

    assert.deepEqual(result, { updated: 3, failed: 0, cancelled: false });
    assert.equal(attempts, 2);
    assert.equal(waits.length, 1);
    assert.ok(waits[0]!.getTime() - started < 5_000, 'waits for the named reset, not a fallback hour');
  });

  it('stops at the shared daily budget, leaving the reserve for other apps', async () => {
    let writes = 0;
    const controller = new AbortController();
    const reasons: string[] = [];
    const client = {
      assertDid: 'did:plc:x',
      xrpc: async (_m: unknown, { body }: any) => { writes += body.writes.length; return { body: { results: [] }, headers: new Headers() }; },
    } as any;
    // 70 of the 85 allowed points are gone; a batch of 10 updates needs 20.
    const limiter = new RateLimiter({ dailyBudget: { points: 100, windowSeconds: 3600, reserve: 0.15 } });
    await limiter.waitForPermit(70);
    const result = await applyTidyPlan(client, plan(10), {
      limiter,
      signal: controller.signal,
      onWait: (info) => { reasons.push(info.reason); controller.abort(); },
    });
    assert.equal(writes, 0, 'nothing sent past the allowance');
    assert.deepEqual(result, { updated: 0, failed: 0, cancelled: true });
    assert.match(reasons[0]!, /Daily write budget/);
  });

  it('stops at once when cancelled while waiting for the rate limit, sending nothing more', async () => {
    let attempts = 0;
    const controller = new AbortController();
    const client = {
      assertDid: 'did:plc:x',
      xrpc: async () => {
        attempts++;
        const err: any = new Error('Rate Limit Exceeded');
        err.status = 429;
        err.headers = new Headers({ 'ratelimit-limit': '5000', 'ratelimit-remaining': '0', 'ratelimit-reset': '3600', 'ratelimit-policy': '5000;w=3600' });
        throw err;
      },
    } as any;
    const started = Date.now();
    const result = await applyTidyPlan(client, plan(3), {
      signal: controller.signal,
      onWait: () => setTimeout(() => controller.abort(), 50),
    });

    assert.deepEqual(result, { updated: 0, failed: 0, cancelled: true });
    assert.equal(attempts, 1);
    assert.ok(Date.now() - started < 2_000, 'did not wait out the hour');
  });
});
