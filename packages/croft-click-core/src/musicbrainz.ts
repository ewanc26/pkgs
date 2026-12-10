/**
 * Music metadata enrichment — environment-agnostic.
 *
 * Missing Apple artists are first resolved against Apple's own public catalogue
 * using source-only duration/country hints retained during CSV conversion. Any
 * remaining gaps then fall back to MusicBrainz. Other sources continue to use
 * MusicBrainz directly.
 *
 * For Apple-origin records, an explicitly enriched import is strict: if neither
 * source can identify an artist, enrichment fails before the caller can publish
 * an incomplete play.
 */

import type { PlayRecord } from './types.js';
import {
  enrichWithAppleCatalog,
  type AppleCatalogProgress,
  type AppleCatalogSearchCache,
} from './apple-catalog.js';
import { normalizeMusicBrainzId } from './mbid.js';
import {
  MusicBrainzHttp,
  escapeLucene,
  runBatchRounds,
  type MusicBrainzAttemptFailure,
  type MusicBrainzStageEvent,
} from './musicbrainz-http.js';
import { normalizeString, splitArtistCredit, splitFeaturedTitle, stripReleaseSuffix } from './normalize.js';

const SEARCH_ENDPOINT = 'https://musicbrainz.org/ws/2/recording';

/** Only accept a match this confident. MusicBrainz scores 0–100. */
const DEFAULT_MIN_SCORE = 90;

export interface MusicBrainzQuery {
  track: string;
  artist?: string;
  release?: string;
  isrc?: string;
}

export interface MusicBrainzMatch {
  recordingMbId?: string;
  releaseMbId?: string;
  releaseName?: string;
  isrc?: string;
  /** Track length in seconds, from MusicBrainz's `length`, when present. */
  duration?: number;
  artists: Array<{ artistName: string; artistMbId?: string }>;
  /** MusicBrainz's own confidence, 0–100. */
  score: number;
}

export interface MusicBrainzOptions {
  /**
   * Sent as `User-Agent`. MusicBrainz requires a contactable identifier and
   * will reject or throttle generic ones.
   */
  userAgent: string;
  /** Minimum score to accept (default 90). */
  minScore?: number;
  /**
   * Optional cache of answers shared across client instances and runs:
   * matches, and `null` for a confirmed "no match". Outages are never stored.
   */
  matchCache?: {
    get(key: string): MusicBrainzMatch | null | undefined;
    set(key: string, match: MusicBrainzMatch | null): void;
  };
  /** Overridable for tests. */
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  /** Attempts per request when MusicBrainz is unreachable or busy (default 4). */
  maxAttempts?: number;
  /** Pause growth between those attempts (default 2 s); tests pass 0. */
  retryDelayMs?: number;
  /** Override only for deterministic tests; MusicBrainz requires ≥ 1 s. */
  requestIntervalMs?: number;
  /**
   * Title + artist pairs per batched recording search (default 5, 1–25).
   * Larger batches need fewer requests, but songs with many versions fill the
   * 100-result page sooner, and those queries are then asked one by one.
   */
  recordingBatchSize?: number;
  /** Pause before re-running failed batches (default 15 × the retry delay). */
  batchRetryPauseMs?: number;
  /** Called for each failed attempt, so a long silence can be explained. */
  onAttemptFailed?: (failure: MusicBrainzAttemptFailure) => void;
}

/**
 * What tidy and `--enrich` need from a recording lookup service: batched
 * answers first, then one-by-one lookups for what the batches left open.
 * Implemented by {@link MusicBrainzClient} and `ListenBrainzRecordingClient`.
 */
export interface RecordingLookupClient {
  /** Service name for progress output, when it isn't MusicBrainz. */
  readonly service?: string;
  /** Lookups that failed because the service could not be reached. */
  readonly unavailableCount: number;
  /** Requests sent so far, retries included. */
  readonly requestCount: number;
  /** Requests made by individual (non-batched) lookups. */
  readonly individualLookupCount: number;
  needsRequest(query: MusicBrainzQuery): boolean;
  lookup(query: MusicBrainzQuery, signal?: AbortSignal): Promise<MusicBrainzMatch | null>;
  prefetch(
    queries: MusicBrainzQuery[],
    onEvent?: (event: RecordingLookupEvent) => void,
    signal?: AbortSignal,
  ): Promise<void>;
}

/**
 * Recording lookup steps: `recordings` answers title + artist pairs in
 * batches; `recording-pass` then asks one by one about what they left open.
 */
export type RecordingLookupStage = 'recordings' | 'recording-pass';
export type RecordingLookupEvent = MusicBrainzStageEvent<RecordingLookupStage>;

function buildQuery(q: MusicBrainzQuery): string {
  const parts: string[] = [];
  if (q.isrc) parts.push(`isrc:"${escapeLucene(q.isrc)}"`);
  if (q.track) parts.push(`recording:"${escapeLucene(q.track)}"`);
  if (q.artist) parts.push(`artist:"${escapeLucene(q.artist)}"`);
  if (q.release) parts.push(`release:"${escapeLucene(q.release)}"`);
  return parts.join(' AND ');
}

/** MusicBrainz returns at most 100 search results per request. */
const BATCH_RESULT_LIMIT = 100;
/** Default title + artist pairs per OR-ed search; popular songs have many versions. */
export const DEFAULT_RECORDING_BATCH_SIZE = 5;
const MAX_RECORDING_BATCH_SIZE = 25;

const releaseKey = (title: string | undefined) => normalizeString(stripReleaseSuffix(title ?? ''));

/** Whether a recording's artist credit is the artist a query names. */
function creditMatches(recording: MbRecording, artist: string): boolean {
  const credits = recording['artist-credit'] ?? [];
  const full = credits.map((c) => (c.name ?? c.artist?.name ?? '') + (c.joinphrase ?? '')).join('');
  const primary = normalizeString(splitArtistCredit(artist)[0] ?? artist);
  return normalizeString(full) === normalizeString(artist) ||
    credits.some((c) => [c.name, c.artist?.name].some((name) => name && normalizeString(name) === primary));
}

function cacheKey(q: MusicBrainzQuery): string {
  return JSON.stringify([q.isrc ?? '', q.track, q.artist ?? '', q.release ?? '']).toLowerCase();
}

interface MbArtistCredit {
  name?: string;
  joinphrase?: string;
  artist?: { id?: string; name?: string };
}

/** A release as recording searches list it. */
export interface MusicBrainzSearchRelease {
  id?: string;
  title?: string;
  status?: string;
  date?: string;
  'release-group'?: { 'primary-type'?: string; 'secondary-types'?: string[] };
}

/** Release-group types, best first, for a play whose own album is unknown. */
const PRIMARY_TYPE_RANK: Record<string, number> = { album: 0, ep: 1, single: 2 };

/**
 * The release a play most likely came from when its own album is unknown:
 * an official album over an EP over a single, never a compilation, soundtrack,
 * live or remix release when anything else exists, and the earliest of equals.
 * MusicBrainz lists releases in no useful order, so its first is often a
 * compilation.
 */
export function preferredRelease<T extends MusicBrainzSearchRelease>(releases: T[] | undefined): T | undefined {
  if (!releases?.length) return undefined;
  const rank = (release: MusicBrainzSearchRelease): number[] => {
    const group = release['release-group'];
    const secondary = group?.['secondary-types']?.length ?? 0;
    const primary = PRIMARY_TYPE_RANK[group?.['primary-type']?.toLowerCase() ?? ''] ?? 3;
    const official = !release.status || release.status.toLowerCase() === 'official' ? 0 : 1;
    return [secondary > 0 ? 1 : 0, official, primary];
  };
  const date = (release: MusicBrainzSearchRelease) => release.date || '9999';
  return releases
    .map((release, index) => ({ release, index, rank: rank(release) }))
    .sort((a, b) => {
      for (let i = 0; i < a.rank.length; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i]! - b.rank[i]!;
      return date(a.release).localeCompare(date(b.release)) || a.index - b.index;
    })[0]!.release;
}

interface MbRecording {
  id?: string;
  score?: number;
  title?: string;
  /** Track length in seconds, when MusicBrainz has one for the recording. */
  length?: number | string;
  isrcs?: string[];
  'artist-credit'?: MbArtistCredit[];
  releases?: MusicBrainzSearchRelease[];
}

/** A MusicBrainz client that respects the service's rate limit across calls. */
export class MusicBrainzClient implements RecordingLookupClient {
  private readonly http: MusicBrainzHttp;
  private readonly minScore: number;
  private readonly matchCache: MusicBrainzOptions['matchCache'];
  private readonly cache = new Map<string, MusicBrainzMatch | null>();
  /**
   * Queries MusicBrainz couldn't answer this run (every batch round failed,
   * or an individual lookup gave up). Not cached; the next run asks again.
   */
  private readonly unavailable = new Set<string>();
  private readonly batchRetryPauseMs: number;
  /** Requests made by individual (non-batched) lookups. */
  individualLookupCount = 0;
  private readonly recordingBatchSize: number;

  constructor(opts: MusicBrainzOptions) {
    this.http = new MusicBrainzHttp(opts);
    this.minScore = opts.minScore ?? DEFAULT_MIN_SCORE;
    this.matchCache = opts.matchCache;
    this.batchRetryPauseMs = opts.batchRetryPauseMs ?? 15 * (opts.retryDelayMs ?? 2_000);
    this.recordingBatchSize = Math.min(
      MAX_RECORDING_BATCH_SIZE,
      Math.max(1, Math.floor(
        Number.isFinite(opts.recordingBatchSize) ? opts.recordingBatchSize! : DEFAULT_RECORDING_BATCH_SIZE,
      )),
    );
  }

  get cachedQueryCount(): number {
    return this.cache.size;
  }

  /** Lookups that failed because MusicBrainz could not be reached. */
  get unavailableCount(): number {
    return this.unavailable.size;
  }

  /** Requests sent so far, retries included. */
  get requestCount(): number {
    return this.http.requestCount;
  }

  /** Whether {@link lookup} would have to ask MusicBrainz about this query. */
  needsRequest(query: MusicBrainzQuery): boolean {
    if (!query.track?.trim()) return false;
    const key = cacheKey(query);
    if (this.cache.has(key) || this.unavailable.has(key)) return false;
    return this.matchCache?.get(`${this.minScore}:${key}`) === undefined;
  }

  async lookup(query: MusicBrainzQuery, signal?: AbortSignal): Promise<MusicBrainzMatch | null> {
    if (!query.track?.trim()) return null;

    const key = cacheKey(query);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    if (this.unavailable.has(key)) return null;

    const storeKey = `${this.minScore}:${key}`;
    const stored = this.matchCache?.get(storeKey);
    if (stored !== undefined) {
      this.cache.set(key, stored);
      return stored;
    }

    const url = `${SEARCH_ENDPOINT}?query=${encodeURIComponent(buildQuery(query))}&fmt=json&limit=1&inc=artists+releases+isrcs`;

    let body: unknown;
    this.individualLookupCount++;
    try {
      body = await this.http.getJson(url, signal);
    } catch {
      // Unreachable, still failing after retries, or aborted. This is not a
      // "no match", so nothing is cached and a later run retries it.
      if (!signal?.aborted) this.unavailable.add(key);
      return null;
    }
    const match = body === undefined ? null : this.pickMatch(body, query.release);

    this.cache.set(key, match);
    this.matchCache?.set(storeKey, match);
    return match;
  }

  /**
   * Answer many title + artist queries with one OR-ed search per 10, so a
   * later {@link lookup} of the same query is served from memory. A query is
   * settled only by an exact match (same normalised title, and the artist
   * credited), or as "none" when the complete result list holds no exact
   * match; a truncated list leaves it for an individual lookup. Queries
   * without an artist are skipped: they need the individual, scored search.
   */
  async prefetch(
    queries: MusicBrainzQuery[],
    onEvent?: (event: RecordingLookupEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const pending = new Map<string, MusicBrainzQuery>();
    const cached = new Set<string>();
    for (const query of queries) {
      if (!query.track?.trim() || !query.artist?.trim()) continue;
      const key = cacheKey(query);
      if (pending.has(key) || cached.has(key)) continue;
      if (this.cache.has(key)) {
        cached.add(key);
        continue;
      }
      const stored = this.matchCache?.get(`${this.minScore}:${key}`);
      if (stored !== undefined) {
        this.cache.set(key, stored);
        cached.add(key);
        continue;
      }
      pending.set(key, query);
    }

    const entries = [...pending];
    const batches: Array<typeof entries> = [];
    for (let i = 0; i < entries.length; i += this.recordingBatchSize) {
      batches.push(entries.slice(i, i + this.recordingBatchSize));
    }
    onEvent?.({
      kind: 'start',
      stage: 'recordings',
      items: entries.length,
      cached: cached.size,
      batches: batches.length,
      batchSize: this.recordingBatchSize,
    });
    const run = async (batch: typeof entries): Promise<true | string> => {
      const search = batch
        .map(([, q]) => `(recording:"${escapeLucene(q.track)}" AND artist:"${escapeLucene(q.artist!)}")`)
        .join(' OR ');
      let body: { recordings?: MbRecording[]; count?: number } | undefined;
      try {
        body = await this.http.getJson(
          `${SEARCH_ENDPOINT}?query=${encodeURIComponent(search)}&fmt=json&limit=${BATCH_RESULT_LIMIT}`,
          signal,
        ) as typeof body;
      } catch (err) {
        if (signal?.aborted) throw err;
        return (err as { reason?: string }).reason ?? (err as Error)?.message ?? String(err);
      }

      const recordings = body?.recordings ?? [];
      const complete = (body?.count ?? recordings.length) <= recordings.length;
      for (const [key, q] of batch) {
        const exact = recordings.filter((recording) =>
          normalizeString(recording.title ?? '') === normalizeString(q.track) && creditMatches(recording, q.artist!));
        const wanted = releaseKey(q.release);
        const best = (wanted && exact.find((recording) =>
          recording.releases?.some((release) => releaseKey(release.title) === wanted))) || exact[0];
        const match = best ? this.toMatch(best, q.release) : null;
        if (match) {
          this.cache.set(key, match);
          this.matchCache?.set(`${this.minScore}:${key}`, match);
        } else if (complete) {
          this.cache.set(key, null);
          this.matchCache?.set(`${this.minScore}:${key}`, null);
        }
      }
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
    // Asking these one by one would cost one request each against a service
    // that just failed every round; leave them for the next run instead.
    for (const [key] of failed) this.unavailable.add(key);
  }

  private pickMatch(body: unknown, releaseTitle?: string): MusicBrainzMatch | null {
    const recordings = (body as { recordings?: MbRecording[] })?.recordings;
    const top = recordings?.[0];
    if (!top) return null;

    const score = typeof top.score === 'number' ? top.score : 0;
    if (score < this.minScore) return null;
    return this.toMatch(top, releaseTitle);
  }

  /**
   * Shape a recording as a match. Its release is the one titled like
   * `releaseTitle` when the recording appears on it, else the
   * {@link preferredRelease}, so a play's own album wins over a compilation.
   */
  private toMatch(top: MbRecording, releaseTitle?: string): MusicBrainzMatch | null {
    const score = typeof top.score === 'number' ? top.score : 0;
    const artists = (top['artist-credit'] ?? [])
      .map((credit) => {
        const artistName = credit.name ?? credit.artist?.name;
        if (!artistName) return null;
        const artistMbId = normalizeMusicBrainzId(credit.artist?.id);
        return artistMbId ? { artistName, artistMbId } : { artistName };
      })
      .filter((a): a is { artistName: string; artistMbId?: string } => a !== null);

    if (artists.length === 0) return null;

    const wanted = releaseKey(releaseTitle);
    const release = (wanted && top.releases?.find((r) => releaseKey(r.title) === wanted)) || preferredRelease(top.releases);
    const lengthSec = typeof top.length === 'string' ? Number(top.length) : top.length;
    return {
      recordingMbId: normalizeMusicBrainzId(top.id),
      releaseMbId: normalizeMusicBrainzId(release?.id),
      releaseName: release?.title,
      isrc: top.isrcs?.[0],
      duration: Number.isFinite(lengthSec && lengthSec > 0 ? lengthSec : NaN) ? Math.round(lengthSec!) : undefined,
      artists,
      score,
    };
  }
}

export interface EnrichProgress {
  /** MusicBrainz enrichment candidates processed so far. */
  processed: number;
  /** Records MusicBrainz successfully enriched. */
  enriched: number;
  /** Total records that require MusicBrainz enrichment. */
  total: number;
}

export interface EnrichOptions extends MusicBrainzOptions {
  onProgress?: (p: EnrichProgress) => void;
  /** Step-by-step MusicBrainz activity: batches, retries, the one-by-one pass. */
  onMusicBrainzEvent?: (event: RecordingLookupEvent) => void;
  /** Progress for the Apple-catalogue stage that runs before MusicBrainz. */
  onAppleCatalogProgress?: (p: AppleCatalogProgress) => void;
  /** Disable Apple-native enrichment, primarily for isolated MusicBrainz tests. */
  appleCatalog?: boolean;
  /** Separate fetch stub so MusicBrainz test doubles aren't sent Apple requests. */
  appleCatalogFetchImpl?: typeof fetch;
  /** Override only for deterministic tests. */
  appleCatalogRequestIntervalMs?: number;
  /** Persistent cache of Apple catalogue search answers. */
  appleCatalogCache?: AppleCatalogSearchCache;
  /** Apple storefronts to search after a play's own (default US). */
  appleCatalogStorefronts?: string[];
  /**
   * Permit unresolved Apple artists after enrichment. Off by default: normal
   * Malachite imports must either resolve every Apple artist or abort before
   * publication. This exists only for callers that explicitly want best-effort
   * metadata analysis without publishing.
   */
  allowUnresolvedApple?: boolean;
  /**
   * Also look up records that already have an artist, to add missing MBIDs.
   * Off by default: it means a network round trip for nearly every record.
   */
  includeRecordsWithArtists?: boolean;
  /** Recording lookups through another service (default: MusicBrainz with these options). */
  recordingClient?: RecordingLookupClient;
}

function needsLookup(record: PlayRecord, includeRecordsWithArtists: boolean | undefined): boolean {
  const needsArtist = !record.artists?.length;
  const needsIds = !record.recordingMbId || !record.artists?.[0]?.artistMbId;
  return needsArtist || Boolean(includeRecordsWithArtists && needsIds);
}

function isAppleArtistGap(record: PlayRecord): boolean {
  return record.musicServiceUri.toLowerCase().includes('music.apple.com') && !record.artists?.length;
}

export class UnresolvedAppleArtistsError extends Error {
  readonly count: number;
  readonly sampleTitles: string[];

  constructor(records: PlayRecord[], musicBrainzUnavailable = 0) {
    const uniqueTitles = [...new Set(records.map((record) => record.trackName))];
    const sampleTitles = uniqueTitles.slice(0, 5);
    const suffix = uniqueTitles.length > sampleTitles.length ? ', …' : '';
    const outage = musicBrainzUnavailable > 0
      ? ` ${musicBrainzUnavailable.toLocaleString()} MusicBrainz lookup(s) failed because the ` +
        `service could not be reached; running again later may resolve them.`
      : '';
    super(
      `Could not resolve an artist for ${records.length.toLocaleString()} Apple Music play(s) ` +
        `after Apple catalogue and MusicBrainz lookup. Nothing was published. ` +
        `Unresolved title(s): ${sampleTitles.join(', ')}${suffix}.${outage}`,
    );
    this.name = 'UnresolvedAppleArtistsError';
    this.count = records.length;
    this.sampleTitles = sampleTitles;
  }
}

/**
 * Fill missing metadata, preferring Apple's own catalogue for Apple-origin rows
 * before falling back to MusicBrainz.
 *
 * Apple artist gaps are strict by default. This function runs before publishing
 * in both Malachite runtimes, so throwing here guarantees that `--enrich` never
 * writes a partially artist-less Apple import.
 */
export async function enrichWithMusicBrainz(
  records: PlayRecord[],
  opts: EnrichOptions
): Promise<{
  records: PlayRecord[];
  enriched: number;
  appleEnriched: number;
  musicBrainzEnriched: number;
  unresolvedApple: number;
  /** MusicBrainz lookups that failed because the service was unreachable. */
  musicBrainzUnavailable: number;
}> {
  let working = records;
  let appleEnriched = 0;

  const hasAppleGaps = working.some(isAppleArtistGap);
  // Existing MusicBrainz tests inject one protocol-specific fetch stub. Unless
  // a separate Apple stub is supplied, keep those tests isolated from Apple.
  const canUseAppleFetch = !opts.fetchImpl || Boolean(opts.appleCatalogFetchImpl);
  if (opts.appleCatalog !== false && hasAppleGaps && canUseAppleFetch) {
    const appleResult = await enrichWithAppleCatalog(working, undefined, {
      fetchImpl: opts.appleCatalogFetchImpl,
      signal: opts.signal,
      onProgress: opts.onAppleCatalogProgress ?? opts.onProgress,
      requestIntervalMs: opts.appleCatalogRequestIntervalMs,
      searchCache: opts.appleCatalogCache,
      storefronts: opts.appleCatalogStorefronts,
    });
    working = appleResult.records;
    appleEnriched = appleResult.enriched;
  }

  const client: RecordingLookupClient = opts.recordingClient ?? new MusicBrainzClient(opts);
  // Records that already name their artist can be answered in batches.
  await client.prefetch(
    working
      .filter((record) => record.artists?.length && needsLookup(record, opts.includeRecordsWithArtists))
      .map((record) => ({
        track: record.trackName,
        artist: record.artists?.[0]?.artistName,
        release: record.releaseName,
        isrc: record.isrc,
      })),
    opts.onMusicBrainzEvent,
    opts.signal,
  );
  const out: PlayRecord[] = [];
  const queryOf = (record: PlayRecord): MusicBrainzQuery => ({
    track: record.trackName,
    artist: record.artists?.[0]?.artistName,
    release: record.releaseName,
    isrc: record.isrc,
  });
  const lookups = working.filter((record) => needsLookup(record, opts.includeRecordsWithArtists));
  const totalLookups = lookups.length;
  const passStarted = Date.now();
  const requestsBefore = client.requestCount;
  const unavailableBefore = client.unavailableCount;
  const askedOneByOne = new Set(lookups.map(queryOf).filter((query) => client.needsRequest(query))
    .map((query) => JSON.stringify(query)));
  opts.onMusicBrainzEvent?.({
    kind: 'start',
    stage: 'recording-pass',
    ...(client.service ? { service: client.service } : {}),
    items: totalLookups,
    // Records answered from the cache or the batches; the rest ask one by one.
    cached: lookups.filter((record) => !askedOneByOne.has(JSON.stringify(queryOf(record)))).length,
    batches: askedOneByOne.size,
    batchSize: 1,
  });
  let processed = 0;
  let musicBrainzEnriched = 0;
  const passProgress = () => opts.onMusicBrainzEvent?.({
    kind: 'progress',
    stage: 'recording-pass',
    processed,
    total: totalLookups,
    requests: client.requestCount - requestsBefore,
    round: 1,
    resolved: musicBrainzEnriched,
  });

  for (const record of working) {
    const needsArtist = !record.artists?.length;
    const needsIds = !record.recordingMbId || !record.artists?.[0]?.artistMbId;

    if (!needsArtist && !(opts.includeRecordsWithArtists && needsIds)) {
      out.push(record);
      continue;
    }

    let match = await client.lookup(queryOf(record), opts.signal);
    if (!match && needsArtist) {
      // "Лебединое озеро (feat. Rachmaninoff)": MusicBrainz titles the recording "Лебединое озеро"
      // and credits Rachmaninoff, so ask for that. The release is left out, since
      // it usually carries the same "(feat. …)" and would then match nothing.
      const { title, featured } = splitFeaturedTitle(record.trackName);
      if (featured) match = await client.lookup({ track: title, artist: featured }, opts.signal);
    }
    processed++;

    if (!match) {
      out.push(record);
      opts.onProgress?.({ processed, enriched: musicBrainzEnriched, total: totalLookups });
      passProgress();
      continue;
    }

    const next: PlayRecord = { ...record };
    if (needsArtist) next.artists = match.artists;
    if (!next.recordingMbId && match.recordingMbId) next.recordingMbId = match.recordingMbId;
    if (!next.releaseMbId && match.releaseMbId) next.releaseMbId = match.releaseMbId;
    if (!next.releaseName && match.releaseName) next.releaseName = match.releaseName;
    if (!next.isrc && match.isrc) next.isrc = match.isrc;
    // Backfill a true track length (seconds) where no source provided one —
    // Apple provides it directly, Spotify does not, so MusicBrainz fills the gap.
    if (!next.duration && match.duration) next.duration = match.duration;

    out.push(next);
    musicBrainzEnriched++;
    opts.onProgress?.({ processed, enriched: musicBrainzEnriched, total: totalLookups });
    passProgress();
  }
  opts.onMusicBrainzEvent?.({
    kind: 'done',
    stage: 'recording-pass',
    items: totalLookups,
    failed: client.unavailableCount - unavailableBefore,
    requests: client.requestCount - requestsBefore,
    elapsedMs: Date.now() - passStarted,
  });

  const unresolvedAppleRecords = out.filter(isAppleArtistGap);
  if (unresolvedAppleRecords.length > 0 && !opts.allowUnresolvedApple) {
    throw new UnresolvedAppleArtistsError(unresolvedAppleRecords, client.unavailableCount);
  }

  return {
    records: out,
    enriched: appleEnriched + musicBrainzEnriched,
    appleEnriched,
    musicBrainzEnriched,
    unresolvedApple: unresolvedAppleRecords.length,
    musicBrainzUnavailable: client.unavailableCount,
  };
}
