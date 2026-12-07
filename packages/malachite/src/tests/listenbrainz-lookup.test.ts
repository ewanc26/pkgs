/**
 * ListenBrainz MBID mapper as the recording lookup (--recording-lookup
 * listenbrainz). fetch is mocked with mapper-shaped answers.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  ListenBrainzRecordingClient,
  ListenBrainzRejectedError,
  type MusicBrainzMatch,
  type MusicBrainzQuery,
  type RecordingLookupClient,
} from '@ewanc26/croft-click-core';

const REC = '8f3471b5-7e6a-48da-86a9-c1c07a0f47ae';
const REL = '18550a84-4ede-451c-a91a-dd9b3af9f71d';
const ART = 'db92a151-1ac2-438b-bc43-b82e149ddd50';
const ART2 = '0c751690-c784-4a4f-b1e4-c1de27d47581';

type Sent = { url: string; headers: Record<string, string>; body: { recordings: Array<Record<string, string>> } };

function mockFetch(answer: (body: Sent['body']) => Response | unknown[]) {
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: { headers: Record<string, string>; body: string }) => {
    const body = JSON.parse(init.body) as Sent['body'];
    sent.push({ url: String(url), headers: init.headers, body });
    const out = answer(body);
    return out instanceof Response ? out : new Response(JSON.stringify(out), { status: 200 });
  }) as unknown as typeof fetch;
  return { sent, fetchImpl };
}

const client = (fetchImpl: typeof fetch, extra: Partial<ConstructorParameters<typeof ListenBrainzRecordingClient>[0]> = {}) =>
  new ListenBrainzRecordingClient({
    token: 'tok',
    userAgent: 'test',
    fetchImpl,
    requestIntervalMs: 0,
    retryDelayMs: 0,
    batchRetryPauseMs: 0,
    ...extra,
  });

const echo = (recordings: Array<Record<string, string>>, i: number) => ({
  index: i,
  artist_name_arg: recordings[i]!.artist_name,
  recording_name_arg: recordings[i]!.recording_name,
});

describe('ListenBrainzRecordingClient', () => {
  it('asks 50 per request with the token, and keeps only exact title + artist answers', async () => {
    const { sent, fetchImpl } = mockFetch(({ recordings }) => recordings.map((r, i) => {
      if (r.recording_name === 'Never Gonna Give You Up') {
        return { ...echo(recordings, i), recording_mbid: REC, recording_name: 'Never Gonna Give You Up',
          release_mbid: REL, release_name: 'Whenever You Need Somebody', artist_credit_name: 'Rick Astley', artist_mbids: [ART] };
      }
      if (r.recording_name === 'Fuzzy') {
        // The mapper's fuzzy pass found something else: not taken.
        return { ...echo(recordings, i), recording_mbid: REC, recording_name: 'Fuzzy (Remix)',
          artist_credit_name: r.artist_name, artist_mbids: [ART] };
      }
      if (r.recording_name === 'Wrong artist') {
        return { ...echo(recordings, i), recording_mbid: REC, recording_name: 'Wrong artist',
          artist_credit_name: 'Somebody Else', artist_mbids: [ART] };
      }
      return echo(recordings, i);
    }));
    const lb = client(fetchImpl);
    const queries: MusicBrainzQuery[] = [
      { track: 'Never Gonna Give You Up', artist: 'Rick Astley', release: 'Whenever You Need Somebody' },
      { track: 'Fuzzy', artist: 'A' },
      { track: 'Wrong artist', artist: 'B' },
      ...Array.from({ length: 60 }, (_, i) => ({ track: `Unknown ${i}`, artist: 'C' })),
    ];
    await lb.prefetch(queries);

    assert.deepStrictEqual(sent.map((s) => s.body.recordings.length), [50, 13]);
    assert.strictEqual(sent[0]!.url, 'https://api.listenbrainz.org/1/metadata/lookup/');
    assert.strictEqual(sent[0]!.headers.Authorization, 'Token tok');
    assert.deepStrictEqual(sent[0]!.body.recordings[0], {
      recording_name: 'Never Gonna Give You Up', artist_name: 'Rick Astley', release_name: 'Whenever You Need Somebody',
    });

    // Everything in an answered batch is settled: no one-by-one requests left.
    assert.ok(queries.every((q) => !lb.needsRequest(q)));
    assert.deepStrictEqual(await lb.lookup(queries[0]!), {
      recordingMbId: `mbid:${REC}`,
      releaseMbId: `mbid:${REL}`,
      releaseName: 'Whenever You Need Somebody',
      artists: [{ artistName: 'Rick Astley', artistMbId: `mbid:${ART}` }],
      score: 100,
    });
    assert.strictEqual(await lb.lookup(queries[1]!), null);
    assert.strictEqual(await lb.lookup(queries[2]!), null);
    assert.strictEqual(sent.length, 2);
  });

  it('splits a credit into artists when the MBIDs line up, and accepts the primary artist', async () => {
    const { fetchImpl } = mockFetch(({ recordings }) => [{
      ...echo(recordings, 0), recording_mbid: REC, recording_name: 'Song',
      artist_credit_name: 'Чайковский, Rachmaninoff', artist_mbids: [ART, ART2],
    }]);
    const match = await client(fetchImpl).lookup({ track: 'Song', artist: 'Чайковский' });
    assert.deepStrictEqual(match?.artists, [
      { artistName: 'Чайковский', artistMbId: `mbid:${ART}` },
      { artistName: 'Rachmaninoff', artistMbId: `mbid:${ART2}` },
    ]);
  });

  it('stops on a refused token instead of reporting "no match"', async () => {
    const { fetchImpl } = mockFetch(() => new Response('{"code":401,"error":"Invalid token"}', { status: 401 }));
    await assert.rejects(() => client(fetchImpl).prefetch([{ track: 'T', artist: 'A' }]), ListenBrainzRejectedError);
  });

  it('retries 503s and leaves a batch that never answers for the next run, uncached', async () => {
    let calls = 0;
    const stored = new Map<string, MusicBrainzMatch | null>();
    const { fetchImpl } = mockFetch(() => { calls++; return new Response('busy', { status: 503 }); });
    const lb = client(fetchImpl, {
      maxAttempts: 2,
      matchCache: { get: (k) => stored.get(k), set: (k, v) => void stored.set(k, v) },
    });
    await lb.prefetch([{ track: 'T', artist: 'A' }]);
    assert.strictEqual(calls, 2 * 3, 'two attempts in each of three rounds');
    assert.strictEqual(lb.unavailableCount, 1);
    assert.strictEqual(stored.size, 0);
  });

  it('hands queries without an artist to the fallback', async () => {
    const { sent, fetchImpl } = mockFetch(() => []);
    const asked: MusicBrainzQuery[] = [];
    const fallback: RecordingLookupClient = {
      unavailableCount: 0,
      requestCount: 0,
      individualLookupCount: 0,
      needsRequest: () => true,
      lookup: async (q) => { asked.push(q); return null; },
      prefetch: async () => {},
    };
    await client(fetchImpl, { fallback }).lookup({ track: 'No artist' });
    assert.deepStrictEqual(asked, [{ track: 'No artist' }]);
    assert.strictEqual(sent.length, 0);
  });
});
