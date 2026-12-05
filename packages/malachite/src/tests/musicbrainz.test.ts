import { describe, it } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MusicBrainzClient,
  enrichWithMusicBrainz,
  UnresolvedAppleArtistsError,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '@ewanc26/croft-click-core';
import { createMusicBrainzCache } from '../utils/musicbrainz-cache.js';

const AGENT = 'malachite-test/0 ( https://example.invalid )';

/** A stub `fetch` that records calls and replies with canned MusicBrainz JSON. */
function stubFetch(body: unknown, opts: { status?: number } = {}) {
  const calls: string[] = [];
  const impl = (async (url: string | URL) => {
    calls.push(String(url));
    return {
      ok: (opts.status ?? 200) < 400,
      status: opts.status ?? 200,
      json: async () => body,
    } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const RECORDING = {
  recordings: [
    {
      id: '11111111-2222-3333-4444-555555555555',
      score: 100,
      title: 'stargirl',
      isrcs: ['USUG12000001'],
      'artist-credit': [
        { name: 'The Weeknd', artist: { id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'The Weeknd' } },
      ],
      releases: [{ id: '99999999-8888-7777-6666-555555555555', title: 'Starboy' }],
    },
  ],
};

describe('MusicBrainz client', () => {
  it('should return the artist credit and normalised MBIDs', async () => {
    const { impl, calls } = stubFetch(RECORDING);
    const client = new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl });

    const match = await client.lookup({ track: 'stargirl' });

    assert.ok(match);
    assert.strictEqual(match.artists[0].artistName, 'The Weeknd');
    assert.strictEqual(match.artists[0].artistMbId, 'mbid:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    assert.strictEqual(match.recordingMbId, 'mbid:11111111-2222-3333-4444-555555555555');
    assert.strictEqual(match.releaseMbId, 'mbid:99999999-8888-7777-6666-555555555555');
    assert.strictEqual(match.releaseName, 'Starboy');
    assert.strictEqual(calls.length, 1);
  });

  it('should reject a low-confidence match', async () => {
    const { impl } = stubFetch({ recordings: [{ ...RECORDING.recordings[0], score: 40 }] });
    const client = new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl });

    assert.strictEqual(await client.lookup({ track: 'stargirl' }), null);
  });

  it('should cache repeat queries instead of refetching', async () => {
    const { impl, calls } = stubFetch(RECORDING);
    const client = new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl });

    await client.lookup({ track: 'stargirl' });
    await client.lookup({ track: 'stargirl' });

    assert.strictEqual(calls.length, 1);
  });

  it('should return null rather than throwing when the request fails', async () => {
    const impl = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    const client = new MusicBrainzClient({
      userAgent: AGENT, fetchImpl: impl, maxAttempts: 2, retryDelayMs: 0, requestIntervalMs: 0,
    });

    assert.strictEqual(await client.lookup({ track: 'stargirl' }), null);
    assert.strictEqual(client.unavailableCount, 1);
  });

  it('should retry a dropped connection and not cache an outage as "no match"', async () => {
    let attempts = 0;
    let down = true;
    const impl = (async () => {
      attempts++;
      if (down) throw new Error('other side closed');
      return { ok: true, status: 200, json: async () => RECORDING } as unknown as Response;
    }) as unknown as typeof fetch;
    const client = new MusicBrainzClient({
      userAgent: AGENT, fetchImpl: impl, maxAttempts: 3, retryDelayMs: 0, requestIntervalMs: 0,
    });

    assert.strictEqual(await client.lookup({ track: 'stargirl' }), null);
    assert.strictEqual(attempts, 3);
    assert.strictEqual(client.unavailableCount, 1);

    // Within the run, the same query isn't asked again of a failing service…
    down = false;
    assert.strictEqual(await client.lookup({ track: 'stargirl' }), null);
    assert.strictEqual(attempts, 3);

    // …but nothing was cached, so the next run asks again.
    const nextRun = new MusicBrainzClient({
      userAgent: AGENT, fetchImpl: impl, maxAttempts: 3, retryDelayMs: 0, requestIntervalMs: 0,
    });
    const match = await nextRun.lookup({ track: 'stargirl' });
    assert.strictEqual(match?.artists[0].artistName, 'The Weeknd');
  });

  it('should retry failed recording batches as batches, then leave them for the next run', async () => {
    let requests = 0;
    let failuresLeft = 1;
    const impl = (async () => {
      requests++;
      if (failuresLeft-- > 0) return { ok: false, status: 502, json: async () => ({}) } as unknown as Response;
      return { ok: true, status: 200, json: async () => ({ ...RECORDING, count: 1 }) } as unknown as Response;
    }) as unknown as typeof fetch;
    const options = { userAgent: AGENT, fetchImpl: impl, maxAttempts: 1, retryDelayMs: 0, requestIntervalMs: 0, batchRetryPauseMs: 0 };
    const query = { track: 'stargirl', artist: 'The Weeknd' };

    const recovered = new MusicBrainzClient(options);
    const events: string[] = [];
    await recovered.prefetch([query], (event) => events.push(`${event.kind}:${event.stage}`));
    assert.strictEqual(requests, 2, 'the failed batch is asked again in round 2');
    assert.ok(events.includes('retry:recordings'));
    assert.strictEqual((await recovered.lookup(query))?.artists[0].artistName, 'The Weeknd');
    assert.strictEqual(requests, 2, 'answered by the batch');

    requests = 0;
    failuresLeft = Infinity;
    const down = new MusicBrainzClient(options);
    await down.prefetch([query]);
    assert.strictEqual(requests, 3, 'three rounds');
    assert.strictEqual(await down.lookup(query), null);
    assert.strictEqual(requests, 3, 'not asked again one by one');
    assert.strictEqual(down.unavailableCount, 1);
  });

  it('should keep a confirmed "no match" on disk, so the next run doesn\'t ask again', async (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'malachite-musicbrainz-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
    const { impl, calls } = stubFetch({ recordings: [] });
    const options = { userAgent: AGENT, fetchImpl: impl, requestIntervalMs: 0, matchCache: createMusicBrainzCache(cacheDir) };

    assert.strictEqual(await new MusicBrainzClient(options).lookup({ track: 'nothing like it' }), null);
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(await new MusicBrainzClient(options).lookup({ track: 'nothing like it' }), null);
    assert.strictEqual(calls.length, 1, 'answered from disk');
  });

  it('should send a User-Agent, which MusicBrainz requires', async () => {
    let headers: Record<string, string> | undefined;
    const impl = (async (_url: string, init?: RequestInit) => {
      headers = init?.headers as Record<string, string>;
      return { ok: true, status: 200, json: async () => RECORDING } as unknown as Response;
    }) as unknown as typeof fetch;

    await new MusicBrainzClient({ userAgent: AGENT, fetchImpl: impl }).lookup({ track: 'x' });

    assert.strictEqual(headers?.['User-Agent'], AGENT);
  });
});

describe('MusicBrainz enrichment', () => {
  const base: PlayRecord = {
    $type: 'fm.teal.feed.play',
    trackName: 'stargirl',
    playedTime: '2026-01-02T03:04:05.000Z',
    submissionClientAgent: 'malachite/test',
    musicServiceUri: 'https://music.apple.com/',
  };

  it('should reuse a successful match from disk in a separate enrichment run', async (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'malachite-musicbrainz-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
    const run = (fetchImpl: typeof fetch) => enrichWithMusicBrainz([base], {
      userAgent: AGENT,
      appleCatalog: false,
      fetchImpl,
      matchCache: createMusicBrainzCache(cacheDir),
    });

    const initial = stubFetch(RECORDING);
    const first = await run(initial.impl);
    assert.strictEqual(initial.calls.length, 1);
    assert.strictEqual(first.musicBrainzEnriched, 1);

    const repeat = stubFetch({}, { status: 500 });
    assert.deepStrictEqual(await run(repeat.impl), first);
    assert.strictEqual(repeat.calls.length, 0);
  });

  it('should fill in a missing artist', async () => {
    const { impl } = stubFetch(RECORDING);

    const { records, enriched } = await enrichWithMusicBrainz([base], {
      userAgent: AGENT,
      fetchImpl: impl,
    });

    assert.strictEqual(enriched, 1);
    assert.strictEqual(records[0].artists?.[0].artistName, 'The Weeknd');
    assert.strictEqual(records[0].recordingMbId, 'mbid:11111111-2222-3333-4444-555555555555');
  });

  it('should leave records that already have an artist untouched', async () => {
    const { impl, calls } = stubFetch(RECORDING);
    const withArtist: PlayRecord = { ...base, artists: [{ artistName: 'Someone Else' }] };

    const { records, enriched } = await enrichWithMusicBrainz([withArtist], {
      userAgent: AGENT,
      fetchImpl: impl,
    });

    assert.strictEqual(calls.length, 0);
    assert.strictEqual(enriched, 0);
    assert.strictEqual(records[0].artists?.[0].artistName, 'Someone Else');
  });

  it('should report progress against records that actually need enrichment', async () => {
    const { impl, calls } = stubFetch(RECORDING);
    const withArtist: PlayRecord = { ...base, artists: [{ artistName: 'Already Known' }] };
    const progress: Array<{ processed: number; enriched: number; total: number }> = [];

    await enrichWithMusicBrainz([withArtist, base], {
      userAgent: AGENT,
      fetchImpl: impl,
      onProgress: (p) => progress.push(p),
    });

    assert.strictEqual(calls.length, 1);
    assert.deepStrictEqual(progress, [{ processed: 1, enriched: 1, total: 1 }]);
  });

  it('should keep best-effort behaviour for non-Apple records when nothing matches', async () => {
    const { impl } = stubFetch({ recordings: [] });
    const nonApple: PlayRecord = {
      ...base,
      musicServiceUri: 'https://listenbrainz.org/',
    };

    const { records, enriched } = await enrichWithMusicBrainz([nonApple], {
      userAgent: AGENT,
      fetchImpl: impl,
    });

    assert.strictEqual(enriched, 0);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].trackName, 'stargirl');
    assert.ok(!records[0].artists);
  });

  it('should abort an enriched Apple import if an artist remains unresolved', async () => {
    const { impl } = stubFetch({ recordings: [] });

    await assert.rejects(
      enrichWithMusicBrainz([base], {
        userAgent: AGENT,
        fetchImpl: impl,
      }),
      (error: unknown) => {
        assert.ok(error instanceof UnresolvedAppleArtistsError);
        assert.strictEqual(error.count, 1);
        assert.deepStrictEqual(error.sampleTitles, ['stargirl']);
        assert.match(error.message, /Nothing was published/);
        return true;
      },
    );
  });
});
