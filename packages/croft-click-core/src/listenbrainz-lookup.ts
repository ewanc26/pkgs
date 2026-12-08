/**
 * Recording lookups through ListenBrainz's MBID mapper — environment-agnostic.
 *
 * `POST /1/metadata/lookup/` answers up to 50 artist + title (+ album) pairs
 * per request with the recording, release and artist MBIDs, and doesn't
 * depend on the MusicBrainz search service, which often answers 503. It needs
 * a ListenBrainz user token (free, in the account settings).
 * https://listenbrainz.readthedocs.io/en/latest/users/api/metadata.html
 *
 * The mapper falls back to fuzzy matching, so an answer is only taken when it
 * passes the same check as a batched MusicBrainz search: the same normalised
 * title, and the artist the query names in the credit. Queries the mapper
 * can't take (no artist, or longer than it accepts) go to the fallback
 * client, usually MusicBrainz.
 */

import { normalizeMusicBrainzId } from './mbid.js';
import {
  HttpRejectedError,
  MusicBrainzHttp,
  runBatchRounds,
  type MusicBrainzAttemptFailure,
} from './musicbrainz-http.js';
import type {
  MusicBrainzMatch,
  MusicBrainzOptions,
  MusicBrainzQuery,
  RecordingLookupClient,
  RecordingLookupEvent,
} from './musicbrainz.js';
import { normalizeString, splitArtistCredit } from './normalize.js';

const LOOKUP_ENDPOINT = 'https://api.listenbrainz.org/1/metadata/lookup/';
/** ListenBrainz's MAX_LOOKUPS_PER_POST. */
export const LISTENBRAINZ_LOOKUPS_PER_POST = 50;
/** ListenBrainz's MAX_MAPPING_QUERY_LENGTH: artist + title + album, in characters. */
const MAX_QUERY_LENGTH = 250;
/** ListenBrainz asks every client for at most one call per second. */
const REQUEST_INTERVAL_MS = 1_100;

const SERVICE = 'ListenBrainz';

export interface ListenBrainzLookupOptions {
  /** ListenBrainz user token; the lookup endpoint refuses requests without one. */
  token: string;
  userAgent: string;
  /** Cache of answers across runs, as for MusicBrainz; keep it separate from MusicBrainz's. */
  matchCache?: MusicBrainzOptions['matchCache'];
  /** Asked about queries the mapper can't take: no artist, or too long. */
  fallback?: RecordingLookupClient;
  fetchImpl?: typeof fetch;
  maxAttempts?: number;
  retryDelayMs?: number;
  /** Override only for deterministic tests. */
  requestIntervalMs?: number;
  batchRetryPauseMs?: number;
  onAttemptFailed?: (failure: MusicBrainzAttemptFailure) => void;
}

interface LookupResult {
  index?: number;
  recording_mbid?: string;
  recording_name?: string;
  release_mbid?: string;
  release_name?: string;
  artist_credit_name?: string;
  artist_mbids?: string[];
}

/** ListenBrainz refused the token or the request; every lookup would fail the same way. */
export class ListenBrainzRejectedError extends Error {
  constructor(readonly status: number, detail: string) {
    super(
      status === 401
        ? `ListenBrainz refused the token (HTTP 401). Check --listenbrainz-token / LISTENBRAINZ_TOKEN.`
        : `ListenBrainz refused the lookup (HTTP ${status})${detail ? `: ${detail}` : ''}`,
    );
    this.name = 'ListenBrainzRejectedError';
  }
}

function cacheKey(q: MusicBrainzQuery): string {
  return JSON.stringify([q.track, q.artist ?? '', q.release ?? '']).toLowerCase();
}

function payload(q: MusicBrainzQuery): { recording_name: string; artist_name: string; release_name?: string } {
  const base = { recording_name: q.track, artist_name: q.artist! };
  const withRelease = q.release && q.track.length + q.artist!.length + q.release.length <= MAX_QUERY_LENGTH;
  return withRelease ? { ...base, release_name: q.release } : base;
}

/** The answer as a match, if it is the recording the query names. */
export function listenBrainzMatch(result: LookupResult | undefined, q: MusicBrainzQuery): MusicBrainzMatch | null {
  const recordingMbId = normalizeMusicBrainzId(result?.recording_mbid);
  if (!result || !recordingMbId || !q.artist) return null;
  if (normalizeString(result.recording_name ?? '') !== normalizeString(q.track)) return null;

  const credit = result.artist_credit_name ?? '';
  const parts = splitArtistCredit(credit);
  const primary = normalizeString(splitArtistCredit(q.artist)[0] ?? q.artist);
  const credited = normalizeString(credit) === normalizeString(q.artist) ||
    parts.some((part) => normalizeString(part) === primary);
  if (!credited) return null;

  const mbids = (result.artist_mbids ?? [])
    .map((id) => normalizeMusicBrainzId(id))
    .filter((id): id is string => Boolean(id));
  const artists = parts.length > 1 && parts.length === mbids.length
    ? parts.map((artistName, i) => ({ artistName, artistMbId: mbids[i]! }))
    : [mbids.length === 1 ? { artistName: credit, artistMbId: mbids[0]! } : { artistName: credit }];

  const releaseMbId = normalizeMusicBrainzId(result.release_mbid);
  return {
    recordingMbId,
    ...(releaseMbId ? { releaseMbId, releaseName: result.release_name } : {}),
    artists,
    score: 100,
  };
}

export class ListenBrainzRecordingClient implements RecordingLookupClient {
  readonly service = SERVICE;
  private readonly http: MusicBrainzHttp;
  private readonly token: string;
  private readonly matchCache: ListenBrainzLookupOptions['matchCache'];
  private readonly fallback?: RecordingLookupClient;
  private readonly batchRetryPauseMs: number;
  private readonly cache = new Map<string, MusicBrainzMatch | null>();
  private readonly unavailable = new Set<string>();
  private ownIndividualLookups = 0;

  constructor(opts: ListenBrainzLookupOptions) {
    if (!opts.token?.trim()) throw new Error('ListenBrainz lookups need a user token.');
    this.token = opts.token.trim();
    this.http = new MusicBrainzHttp({
      userAgent: opts.userAgent,
      fetchImpl: opts.fetchImpl,
      maxAttempts: opts.maxAttempts,
      retryDelayMs: opts.retryDelayMs,
      requestIntervalMs: opts.requestIntervalMs ?? REQUEST_INTERVAL_MS,
      onAttemptFailed: opts.onAttemptFailed,
      service: SERVICE,
    });
    this.matchCache = opts.matchCache;
    this.fallback = opts.fallback;
    this.batchRetryPauseMs = opts.batchRetryPauseMs ?? 15 * (opts.retryDelayMs ?? 2_000);
  }

  get unavailableCount(): number {
    return this.unavailable.size + (this.fallback?.unavailableCount ?? 0);
  }

  get requestCount(): number {
    return this.http.requestCount + (this.fallback?.requestCount ?? 0);
  }

  get individualLookupCount(): number {
    return this.ownIndividualLookups + (this.fallback?.individualLookupCount ?? 0);
  }

  /** Whether the mapper can take this query at all. */
  private handles(q: MusicBrainzQuery): boolean {
    return Boolean(q.track?.trim() && q.artist?.trim()) && q.track.length + q.artist!.length <= MAX_QUERY_LENGTH;
  }

  private known(key: string): MusicBrainzMatch | null | undefined {
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    const stored = this.matchCache?.get(key);
    if (stored !== undefined) this.cache.set(key, stored);
    return stored;
  }

  private settle(key: string, match: MusicBrainzMatch | null): void {
    this.cache.set(key, match);
    this.matchCache?.set(key, match);
  }

  needsRequest(query: MusicBrainzQuery): boolean {
    if (!query.track?.trim()) return false;
    if (!this.handles(query)) return this.fallback?.needsRequest(query) ?? false;
    const key = cacheKey(query);
    return !this.unavailable.has(key) && this.known(key) === undefined;
  }

  private async post(queries: MusicBrainzQuery[], signal?: AbortSignal): Promise<LookupResult[]> {
    let body: unknown;
    try {
      body = await this.http.postJson(
        LOOKUP_ENDPOINT,
        { recordings: queries.map(payload) },
        { Authorization: `Token ${this.token}` },
        signal,
      );
    } catch (err) {
      if (err instanceof HttpRejectedError) throw new ListenBrainzRejectedError(err.status, err.body.slice(0, 200));
      throw err;
    }
    if (!Array.isArray(body)) throw new ListenBrainzRejectedError(200, 'unexpected answer, not a list');
    return body as LookupResult[];
  }

  /** The answer for request position `i`; ListenBrainz keeps the order and echoes `index`. */
  private static resultAt(results: LookupResult[], i: number): LookupResult | undefined {
    const atPosition = results[i];
    if (atPosition && (atPosition.index === undefined || atPosition.index === i)) return atPosition;
    return results.find((result) => result.index === i);
  }

  async lookup(query: MusicBrainzQuery, signal?: AbortSignal): Promise<MusicBrainzMatch | null> {
    if (!query.track?.trim()) return null;
    if (!this.handles(query)) return this.fallback ? this.fallback.lookup(query, signal) : null;
    const key = cacheKey(query);
    const known = this.known(key);
    if (known !== undefined) return known;
    if (this.unavailable.has(key)) return null;

    this.ownIndividualLookups++;
    let results: LookupResult[];
    try {
      results = await this.post([query], signal);
    } catch (err) {
      if (err instanceof ListenBrainzRejectedError || signal?.aborted) throw err;
      this.unavailable.add(key);
      return null;
    }
    const match = listenBrainzMatch(ListenBrainzRecordingClient.resultAt(results, 0), query);
    this.settle(key, match);
    return match;
  }

  /**
   * Answer the queries 50 per request. Every query in an answered batch is
   * settled (a match, or none), so nothing is left for one-by-one lookups.
   */
  async prefetch(
    queries: MusicBrainzQuery[],
    onEvent?: (event: RecordingLookupEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const pending = new Map<string, MusicBrainzQuery>();
    const cached = new Set<string>();
    const elsewhere: MusicBrainzQuery[] = [];
    for (const query of queries) {
      if (!query.track?.trim()) continue;
      if (!this.handles(query)) {
        elsewhere.push(query);
        continue;
      }
      const key = cacheKey(query);
      if (pending.has(key) || cached.has(key)) continue;
      if (this.known(key) !== undefined) cached.add(key);
      else pending.set(key, query);
    }

    const entries = [...pending];
    const batches: Array<typeof entries> = [];
    for (let i = 0; i < entries.length; i += LISTENBRAINZ_LOOKUPS_PER_POST) {
      batches.push(entries.slice(i, i + LISTENBRAINZ_LOOKUPS_PER_POST));
    }
    onEvent?.({
      kind: 'start',
      stage: 'recordings',
      service: SERVICE,
      items: entries.length,
      cached: cached.size,
      batches: batches.length,
      batchSize: LISTENBRAINZ_LOOKUPS_PER_POST,
    });
    const run = async (batch: typeof entries): Promise<true | string> => {
      let results: LookupResult[];
      try {
        results = await this.post(batch.map(([, q]) => q), signal);
      } catch (err) {
        if (err instanceof ListenBrainzRejectedError || signal?.aborted) throw err;
        return (err as { reason?: string }).reason ?? (err as Error)?.message ?? String(err);
      }
      batch.forEach(([key, q], i) => this.settle(key, listenBrainzMatch(ListenBrainzRecordingClient.resultAt(results, i), q)));
      return true;
    };
    const failed = await runBatchRounds({
      stage: 'recordings' as const,
      batches,
      run,
      http: this.http,
      pauseMs: this.batchRetryPauseMs,
      onEvent,
    });
    for (const [key] of failed) this.unavailable.add(key);

    if (this.fallback && elsewhere.length > 0) await this.fallback.prefetch(elsewhere, onEvent, signal);
  }
}
