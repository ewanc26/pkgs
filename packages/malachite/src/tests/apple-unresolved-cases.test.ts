/**
 * The plays left without an artist in a real Apple Music import, reduced to
 * the reason each was missed.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  AppleCatalogClient,
  dominantScript,
  enrichWithMusicBrainz,
  splitFeaturedTitle,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '@ewanc26/croft-click-core';
import { applyAppleArtistOverrides } from '../lib/apple-overrides.js';

const AGENT = 'malachite-test/0 ( https://example.invalid )';

const play = (overrides: Partial<PlayRecord> = {}): PlayRecord => ({
  $type: 'fm.teal.feed.play',
  trackName: 'Song',
  playedTime: '2021-06-23T00:52:20.540Z',
  submissionClientAgent: 'test',
  musicServiceUri: 'https://music.apple.com/',
  ...overrides,
});

/** iTunes stub: answers by the search term; records every query. */
function catalogue(byTerm: (term: string, url: URL) => unknown[]) {
  const calls: string[] = [];
  const impl = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.searchParams.get('term')!);
    return { ok: true, status: 200, json: async () => ({ results: byTerm(url.searchParams.get('term')!, url) }) } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('Helpers', () => {
  it('names the script most of a string is written in', () => {
    assert.strictEqual(dominantScript('Чайковский'), 'Cyrillic');
    assert.strictEqual(dominantScript('Tchaikovsky'), 'Latin');
    assert.strictEqual(dominantScript('東京事変'), 'Han');
    assert.strictEqual(dominantScript('1999'), undefined);
  });

  it('splits a featured artist out of a title', () => {
    assert.deepStrictEqual(splitFeaturedTitle('Лебединое озеро (feat. Rachmaninoff)'), { title: 'Лебединое озеро', featured: 'Rachmaninoff' });
    assert.deepStrictEqual(splitFeaturedTitle('Every Snowflake Is Different (Just Like You) [feat. My Chemical Romance]'),
      { title: 'Every Snowflake Is Different (Just Like You)', featured: 'My Chemical Romance' });
    assert.deepStrictEqual(splitFeaturedTitle('Вальс'), { title: 'Вальс' });
  });
});

describe('Apple catalogue: cases from a real import', () => {
  it('takes the spelling in the title\'s alphabet when one recording is listed under two', async () => {
    const both = ['Чайковский', 'Tchaikovsky'].map((artistName) => ({
      kind: 'song', artistName, trackName: 'Щелкунчик',
      collectionName: 'Щелкунчик (Original Cast Recording)', trackTimeMillis: 116000,
    }));
    const { impl } = catalogue(() => both);
    const match = await new AppleCatalogClient({ fetchImpl: impl, requestIntervalMs: 0 }).lookup(
      play({ trackName: 'Щелкунчик', releaseName: 'Щелкунчик (Original Cast Recording)' }),
      { durationMs: 116000 },
    );
    assert.strictEqual(match?.artistName, 'Чайковский');
  });

  it('still refuses two different recordings tied between artists', async () => {
    const { impl } = catalogue(() => [
      { kind: 'song', artistName: 'Чайковский', trackName: 'Щелкунчик', collectionName: 'A', trackTimeMillis: 116000 },
      { kind: 'song', artistName: 'Stravinsky', trackName: 'Щелкунчик', collectionName: 'B', trackTimeMillis: 116000 },
    ]);
    const match = await new AppleCatalogClient({ fetchImpl: impl, requestIntervalMs: 0 }).lookup(
      play({ trackName: 'Щелкунчик' }), { durationMs: 116000 });
    assert.strictEqual(match, null);
  });

  it('accepts a [bracketed] descriptor the catalogue adds', async () => {
    const { impl } = catalogue(() => [{
      kind: 'song', artistName: 'Yo Gabba Gabba',
      trackName: 'Every Snowflake Is Different (Just Like You) [feat. My Chemical Romance] [Extended Version]',
      collectionName: 'A Very Awesome Yo Gabba Gabba! Christmas!', trackTimeMillis: 117000,
    }]);
    const match = await new AppleCatalogClient({ fetchImpl: impl, requestIntervalMs: 0 }).lookup(
      play({
        trackName: 'Every Snowflake Is Different (Just Like You) [feat. My Chemical Romance]',
        releaseName: 'A Very Awesome Yo Gabba Gabba! Christmas!',
      }),
      { durationMs: 117000 },
    );
    assert.strictEqual(match?.artistName, 'Yo Gabba Gabba');
  });
});

describe('MusicBrainz: featured artist in the title', () => {
  it('asks again with the featured artist split out', async () => {
    const queries: string[] = [];
    const impl = (async (input: string | URL) => {
      const query = new URL(String(input)).searchParams.get('query')!;
      queries.push(query);
      const found = query === 'recording:"Лебединое озеро" AND artist:"Rachmaninoff"';
      return {
        ok: true, status: 200,
        json: async () => ({
          recordings: found ? [{
            id: '11111111-2222-3333-4444-555555555555', score: 100, title: 'Лебединое озеро', length: 204000,
            'artist-credit': [
              { name: 'Stravinsky', joinphrase: ' feat. ', artist: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Stravinsky' } },
              { name: 'Rachmaninoff', artist: { id: 'bbbbbbbb-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Rachmaninoff' } },
            ],
          }] : [],
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const result = await enrichWithMusicBrainz([play({ trackName: 'Лебединое озеро (feat. Rachmaninoff)', releaseName: 'Лебединое озеро' })], {
      userAgent: AGENT, fetchImpl: impl, requestIntervalMs: 0, retryDelayMs: 0, appleCatalog: false,
    });

    assert.deepStrictEqual(result.records[0].artists?.map((a) => a.artistName), ['Stravinsky', 'Rachmaninoff']);
    assert.strictEqual(queries.length, 2, 'the full title first, then split');
  });
});

describe('--apple-artist-overrides', () => {
  const overrides = [
    { title: 'Вальс', album: 'Щелкунчик', artists: ['Рахманинов'] },
    { title: 'Herald of Darkness (feat. Alan Wake & Mr. Door)', artists: ['Old Gods of Asgard'] },
    { title: 'Never Played', artists: ['Nobody'] },
  ];

  it('fills only unattributed plays whose title (and album, if given) match', () => {
    const records = [
      play({ trackName: 'Вальс', releaseName: 'Щелкунчик - EP' }),
      play({ trackName: 'Вальс', releaseName: 'Лебединое озеро' }),
      play({ trackName: 'ВАЛЬС', releaseName: 'Щелкунчик', artists: [{ artistName: 'Kept' }] }),
      play({ trackName: 'Herald of Darkness (feat. Alan Wake & Mr. Door)' }),
    ];
    const result = applyAppleArtistOverrides(records, overrides);

    assert.deepStrictEqual(result.records.map((r) => r.artists?.[0]?.artistName), ['Рахманинов', undefined, 'Kept', 'Old Gods of Asgard']);
    assert.strictEqual(result.filled, 2);
    assert.deepStrictEqual(result.unused.map((o) => o.title), ['Never Played']);
  });
});
