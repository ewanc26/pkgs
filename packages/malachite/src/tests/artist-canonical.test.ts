import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  MusicBrainzHttp,
  MusicBrainzUnavailableError,
  MusicBrainzArtistResolver,
  artistOverrideKey,
  canonicalizeArtists,
  filterNewRecords,
  normalizeString,
  playRecordKey,
  primaryArtistKey,
  splitArtistCredit,
} from '@ewanc26/croft-click-core';
import type { ArtistLookupEvent, PlayRecord } from '@ewanc26/croft-click-core';
import { createMusicBrainzArtistCache } from '../utils/musicbrainz-cache.js';

const AGENT = 'malachite-test/0 ( https://example.invalid )';
const FAST = { retryDelayMs: 0, requestIntervalMs: 0 };

const TCHAIKOVSKY = {
  id: '11111111-1111-1111-1111-111111111111',
  name: 'Чайковский',
  aliases: [{ name: 'Tchaikovsky' }],
};
const RACHMANINOFF = {
  id: '22222222-2222-2222-2222-222222222222',
  name: 'Рахманинов',
  aliases: [{ name: 'Rachmaninoff' }],
};
const STRAVINSKY = { id: '33333333-3333-3333-3333-333333333333', name: 'Stravinsky' };
const KINO_ONE = { id: '44444444-4444-4444-4444-444444444444', name: 'КИНО' };
const KINO_TWO = { id: '55555555-5555-5555-5555-555555555555', name: 'Кино' };
/** MusicBrainz's special-purpose "[unknown]", with its catch-all aliases. */
const UNKNOWN = {
  id: '125ec42a-7229-4250-afc5-e057484327fe',
  name: '[unknown]',
  aliases: [{ name: 'Original Soundtrack' }, { name: 'Unknown Mortal' }],
};
const UNKNOWN_MORTAL = { id: '66666666-6666-6666-6666-666666666666', name: 'Unknown Mortal' };
type MbArtist = { id: string; name: string; aliases?: Array<{ name: string }> };
const ALL: MbArtist[] = [TCHAIKOVSKY, RACHMANINOFF, STRAVINSKY, KINO_ONE, KINO_TWO, UNKNOWN, UNKNOWN_MORTAL];

/** Answers artist lookups and searches from ALL, the way MusicBrainz would. */
function stubMusicBrainz() {
  const calls: string[] = [];
  const impl = (async (input: string | URL) => {
    const url = new URL(String(input));
    calls.push(url.pathname + url.search);
    const byId = url.pathname.match(/\/artist\/([0-9a-f-]{36})$/);
    if (byId) {
      const artist = ALL.find((a) => a.id === byId[1]);
      return { ok: Boolean(artist), status: artist ? 200 : 404, json: async () => artist } as unknown as Response;
    }
    const query = url.searchParams.get('query') ?? '';
    const ids = [...query.matchAll(/"([0-9a-f-]{36})"/g)].map((m) => m[1]);
    const phrases = [...query.matchAll(/(?:artist|alias):"((?:\\.|[^"\\])*)"/g)]
      .map((m) => m[1].replace(/\\(.)/g, '$1').toLowerCase());
    const artists = query.startsWith('arid:')
      ? ALL.filter((a) => ids.includes(a.id))
      : ALL.filter((a) =>
        [a.name, ...(a.aliases ?? []).map((x) => x.name)]
          .some((n) => phrases.some((phrase) => n.toLowerCase().includes(phrase))));
    return { ok: true, status: 200, json: async () => ({ artists, count: artists.length }) } as unknown as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

const play = (artists: PlayRecord['artists'], trackName = 'Song'): PlayRecord => ({
  $type: 'fm.teal.feed.play',
  trackName,
  playedTime: '2024-03-10T12:00:00.000Z',
  submissionClientAgent: 'test',
  musicServiceUri: 'https://www.last.fm/',
  ...(artists ? { artists } : {}),
});

describe('MusicBrainz HTTP', () => {
  it('retries busy answers and gives up with a distinct error', async () => {
    let attempts = 0;
    const impl = (async () => {
      attempts++;
      return { ok: false, status: 503, json: async () => ({}) } as unknown as Response;
    }) as unknown as typeof fetch;
    const http = new MusicBrainzHttp({ userAgent: AGENT, fetchImpl: impl, maxAttempts: 3, ...FAST });

    await assert.rejects(http.getJson('https://musicbrainz.org/ws/2/x'), MusicBrainzUnavailableError);
    assert.equal(attempts, 3);
  });

  it('gives up on a stalled response and retries it', async () => {
    let attempts = 0;
    const impl = ((_url: string, init?: RequestInit) => {
      attempts++;
      return new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)));
    }) as unknown as typeof fetch;
    const http = new MusicBrainzHttp({ userAgent: AGENT, fetchImpl: impl, maxAttempts: 2, requestTimeoutMs: 20, ...FAST });

    await assert.rejects(http.getJson('https://musicbrainz.org/ws/2/x'), /no response within 20 ms/);
    assert.equal(attempts, 2);
  });

  it('still lets the caller cancel', async () => {
    const controller = new AbortController();
    const impl = ((_url: string, init?: RequestInit) => new Promise((_resolve, reject) =>
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    const http = new MusicBrainzHttp({ userAgent: AGENT, fetchImpl: impl, maxAttempts: 3, ...FAST });
    const pending = http.getJson('https://musicbrainz.org/ws/2/x', controller.signal);
    setTimeout(() => controller.abort(), 10);

    await assert.rejects(pending, /aborted/);
  });

  it('treats a 404 as an answer, not an outage', async () => {
    const impl = (async () =>
      ({ ok: false, status: 404, json: async () => ({}) }) as unknown as Response) as unknown as typeof fetch;
    const http = new MusicBrainzHttp({ userAgent: AGENT, fetchImpl: impl, ...FAST });

    assert.equal(await http.getJson('https://musicbrainz.org/ws/2/x'), undefined);
  });
});

describe('Artist credit splitting', () => {
  it('splits the separators each source uses', () => {
    assert.deepEqual(splitArtistCredit('Чайковский, Rachmaninoff'), ['Чайковский', 'Rachmaninoff']);
    assert.deepEqual(splitArtistCredit('Stravinsky & Рахманинов'), ['Stravinsky', 'Рахманинов']);
    assert.deepEqual(splitArtistCredit('Casey Edwards/Victor Borba'), ['Casey Edwards', 'Victor Borba']);
    assert.deepEqual(splitArtistCredit('Stravinsky feat. Рахманинов'), ['Stravinsky', 'Рахманинов']);
  });

  it('gives "A, B" and "A" the same primary artist', () => {
    assert.equal(
      primaryArtistKey(play([{ artistName: 'Чайковский, Rachmaninoff' }])),
      primaryArtistKey(play([{ artistName: 'Чайковский' }])),
    );
  });

  it('matches one listen reported with and without featured artists', () => {
    const stored = play([{ artistName: 'Чайковский, Rachmaninoff' }]);
    const incoming = { ...play([{ artistName: 'Чайковский' }]), playedTime: '2024-03-10T12:00:03.000Z' };
    const existing = new Map([[playRecordKey(stored), { uri: 'at://x', cid: 'c', value: stored }]]);

    assert.deepEqual(filterNewRecords([incoming], existing), []);
  });
});

describe('Canonical artist names', () => {
  const resolver = (impl: typeof fetch, cacheDir?: string) => new MusicBrainzArtistResolver({
    userAgent: AGENT,
    fetchImpl: impl,
    ...FAST,
    ...(cacheDir ? { cache: createMusicBrainzArtistCache(cacheDir) } : {}),
  });

  it('rewrites a Latin spelling to the artist\'s own name and adds the MBID', async () => {
    const { impl } = stubMusicBrainz();
    const { records, changed } = await canonicalizeArtists([play([{ artistName: 'Tchaikovsky' }])], resolver(impl));

    assert.equal(changed, 1);
    assert.deepEqual(records[0].artists, [
      { artistName: 'Чайковский', artistMbId: `mbid:${TCHAIKOVSKY.id}` },
    ]);
  });

  it('uses an MBID only when the spelling is one of that artist\'s names', async () => {
    const { impl, calls } = stubMusicBrainz();
    const right = play([{ artistName: 'Tchaikovsky', artistMbId: `mbid:${TCHAIKOVSKY.id}` }]);
    const wrong = play([{ artistName: 'Someone Else', artistMbId: `mbid:${TCHAIKOVSKY.id}` }]);
    const { records } = await canonicalizeArtists([right, wrong], resolver(impl));

    assert.equal(records[0].artists?.[0].artistName, 'Чайковский');
    assert.equal(records[1], wrong);
    assert.ok(calls.some((c) => decodeURIComponent(c).includes(`arid:("${TCHAIKOVSKY.id}")`)));
  });

  it('answers many spellings with one batched search', async () => {
    const { impl, calls } = stubMusicBrainz();
    const input = ['Tchaikovsky', 'RACHMANINOFF', 'Stravinsky', 'Nobody Known'].map((name) => play([{ artistName: name }]));
    const { records } = await canonicalizeArtists(input, resolver(impl));

    assert.deepEqual(records.map((r) => r.artists?.[0].artistName), ['Чайковский', 'Рахманинов', 'Stravinsky', 'Nobody Known']);
    assert.equal(calls.length, 1);
  });

  it('asks individually when a batch answer was cut off', async () => {
    let call = 0;
    const impl = (async () => {
      call++;
      // The batch reports more hits than it returned; the follow-up is complete.
      const body = call === 1 ? { artists: [], count: 500 } : { artists: [TCHAIKOVSKY], count: 1 };
      return { ok: true, status: 200, json: async () => body } as unknown as Response;
    }) as unknown as typeof fetch;
    const { records } = await canonicalizeArtists([play([{ artistName: 'Tchaikovsky' }])], resolver(impl));

    assert.equal(records[0].artists?.[0].artistName, 'Чайковский');
    assert.equal(call, 2);
  });

  it('leaves a name shared by several artists alone', async () => {
    const { impl } = stubMusicBrainz();
    const record = play([{ artistName: 'кино' }]);
    const { records, changed } = await canonicalizeArtists([record], resolver(impl));

    assert.equal(changed, 0);
    assert.equal(records[0], record);
  });

  it('never renames to a special-purpose artist like [unknown]', async () => {
    const { impl } = stubMusicBrainz();
    const record = play([{ artistName: 'Original Soundtrack' }]);
    const { records, changed } = await canonicalizeArtists([record], resolver(impl));

    assert.equal(changed, 0);
    assert.equal(records[0], record);
  });

  it('ranks a special-purpose artist below a real one with the same name', async () => {
    const { impl } = stubMusicBrainz();
    const { records } = await canonicalizeArtists([play([{ artistName: 'unknown mortal' }])], resolver(impl));

    assert.deepEqual(records[0].artists, [
      { artistName: 'Unknown Mortal', artistMbId: `mbid:${UNKNOWN_MORTAL.id}` },
    ]);
  });

  it('ignores a cached resolution to a special-purpose artist', async (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'malachite-artists-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
    createMusicBrainzArtistCache(cacheDir).set(`name:${normalizeString('Original Soundtrack')}`, {
      artistName: '[unknown]',
      artistMbId: `mbid:${UNKNOWN.id}`,
    });
    const record = play([{ artistName: 'Original Soundtrack' }]);
    const { records } = await canonicalizeArtists([record], resolver(stubMusicBrainz().impl, cacheDir));

    assert.equal(records[0], record);
  });

  describe('overrides', () => {
    const PINNED = 'mbid:77777777-7777-7777-7777-777777777777';
    const withOverrides = (impl: typeof fetch, overrides: Record<string, { artistName?: string; artistMbId?: string }>) =>
      new MusicBrainzArtistResolver({
        userAgent: AGENT,
        fetchImpl: impl,
        ...FAST,
        overrides: new Map(Object.entries(overrides).map(([k, v]) => [artistOverrideKey(k), v])),
      });

    it('keeps an overridden spelling without asking MusicBrainz', async () => {
      const { impl, calls } = stubMusicBrainz();
      const record = play([{ artistName: 'Tchaikovsky', artistMbId: PINNED }]);
      const { records, changed } = await canonicalizeArtists([record], withOverrides(impl, { tchaikovsky: {} }));

      assert.equal(changed, 0);
      assert.equal(records[0], record);
      assert.equal(calls.length, 0);
    });

    it('pins an MBID and keeps the spelling unless a name is given', async () => {
      const { impl } = stubMusicBrainz();
      const resolver = withOverrides(impl, {
        'Tchaikovsky': { artistMbId: PINNED },
        'RACHMANINOFF': { artistName: 'Rachmaninov', artistMbId: PINNED },
      });
      const { records } = await canonicalizeArtists(
        [play([{ artistName: 'Tchaikovsky' }]), play([{ artistName: 'RACHMANINOFF' }])],
        resolver,
      );

      assert.deepEqual(records[0].artists, [{ artistName: 'Tchaikovsky', artistMbId: PINNED }]);
      assert.deepEqual(records[1].artists, [{ artistName: 'Rachmaninov', artistMbId: PINNED }]);
    });

    it('applies to one part of a credit', async () => {
      const { impl } = stubMusicBrainz();
      const resolver = withOverrides(impl, { 'Nobody Known': { artistMbId: PINNED } });
      const { records } = await canonicalizeArtists([play([{ artistName: 'Stravinsky & Nobody Known' }])], resolver);

      assert.deepEqual(records[0].artists, [
        { artistName: 'Stravinsky', artistMbId: `mbid:${STRAVINSKY.id}` },
        { artistName: 'Nobody Known', artistMbId: PINNED },
      ]);
    });
  });

  it('splits a collaboration only when every part resolves', async () => {
    const { impl } = stubMusicBrainz();
    const both = play([{ artistName: 'Stravinsky & RACHMANINOFF' }]);
    const partial = play([{ artistName: 'Stravinsky & Nobody Known' }]);
    const { records } = await canonicalizeArtists([both, partial], resolver(impl));

    assert.deepEqual(records[0].artists?.map((a) => a.artistName), ['Stravinsky', 'Рахманинов']);
    assert.equal(records[1], partial);
  });

  it('keeps records without artists as the same objects', async () => {
    const { impl, calls } = stubMusicBrainz();
    const record = play(undefined);
    const { records } = await canonicalizeArtists([record], resolver(impl));

    assert.equal(records[0], record);
    assert.equal(calls.length, 0);
  });

  it('reuses resolutions, including misses, from disk in a later run', async (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'malachite-artists-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
    const input = [play([{ artistName: 'Tchaikovsky' }]), play([{ artistName: 'Nobody Known' }])];

    const first = stubMusicBrainz();
    const initial = await canonicalizeArtists(input, resolver(first.impl, cacheDir));
    assert.ok(first.calls.length > 0);

    const second = stubMusicBrainz();
    const repeat = await canonicalizeArtists(input, resolver(second.impl, cacheDir));
    assert.equal(second.calls.length, 0);
    assert.deepEqual(repeat.records, initial.records);
  });

  it('does not remember an outage as "not found"', async (t) => {
    const cacheDir = mkdtempSync(join(tmpdir(), 'malachite-artists-'));
    t.after(() => rmSync(cacheDir, { recursive: true, force: true }));
    const down = (async () => { throw new Error('other side closed'); }) as unknown as typeof fetch;
    const input = [play([{ artistName: 'Tchaikovsky' }])];

    const failed = await canonicalizeArtists(input, new MusicBrainzArtistResolver({
      userAgent: AGENT, fetchImpl: down, maxAttempts: 2, ...FAST,
      cache: createMusicBrainzArtistCache(cacheDir),
    }));
    assert.equal(failed.changed, 0);
    assert.ok(failed.unavailable > 0);

    const { impl } = stubMusicBrainz();
    const retried = await canonicalizeArtists(input, resolver(impl, cacheDir));
    assert.equal(retried.records[0].artists?.[0].artistName, 'Чайковский');
  });

  it('retries a failed batch as a batch, not one name at a time', async () => {
    const { impl, calls } = stubMusicBrainz();
    let failures = 1;
    const flaky = (async (input: string | URL) => {
      if (failures > 0) {
        failures--;
        calls.push('failed');
        return { ok: false, status: 502, json: async () => ({}) } as unknown as Response;
      }
      return impl(input);
    }) as unknown as typeof fetch;
    const events: ArtistLookupEvent[] = [];
    const input = [play([{ artistName: 'Tchaikovsky' }]), play([{ artistName: 'Rachmaninoff' }])];

    const result = await canonicalizeArtists(
      input,
      new MusicBrainzArtistResolver({ userAgent: AGENT, fetchImpl: flaky, maxAttempts: 1, ...FAST, batchRetryPauseMs: 0 }),
      (event) => events.push(event),
    );

    assert.deepEqual(result.records.map((r) => r.artists?.[0].artistName), ['Чайковский', 'Рахманинов']);
    assert.equal(result.unavailable, 0);
    // One failed batch, the same batch again in round 2, no individual lookups.
    assert.equal(calls.length, 2);
    assert.ok(events.some((e) => e.kind === 'batch-failed' && e.stage === 'names' && e.reason === 'HTTP 502'));
    assert.ok(events.some((e) => e.kind === 'retry' && e.stage === 'names' && e.round === 2));
    const resolveStart = events.find((e) => e.kind === 'start' && e.stage === 'resolve');
    assert.equal(resolveStart?.kind === 'start' && resolveStart.batches, 0);
  });

  it('skips names whose batches failed every round instead of asking them one by one', async () => {
    let requests = 0;
    const down = (async () => {
      requests++;
      return { ok: false, status: 503, json: async () => ({}) } as unknown as Response;
    }) as unknown as typeof fetch;
    const input = [play([{ artistName: 'Tchaikovsky' }]), play([{ artistName: 'Stravinsky & Рахманинов' }])];

    const result = await canonicalizeArtists(
      input,
      new MusicBrainzArtistResolver({ userAgent: AGENT, fetchImpl: down, maxAttempts: 1, ...FAST, batchRetryPauseMs: 0 }),
    );

    assert.equal(result.changed, 0);
    assert.equal(result.unavailable, 2);
    // Three rounds of the single names batch; no per-name or per-part lookups.
    assert.equal(requests, 3);
  });
});
