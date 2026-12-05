/**
 * The plays left without an artist in a real Apple Music import, reduced to
 * the reason each was missed.
 */
import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  AppleCatalogClient,
  dominantScript,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '@ewanc26/croft-click-core';
import { applyAppleArtistOverrides } from '../lib/apple-overrides.js';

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
