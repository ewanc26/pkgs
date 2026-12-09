/**
 * Canonical album titles from MusicBrainz — environment-agnostic.
 *
 * The same release reaches Teal under several spellings: Last.fm has "Лiрика"
 * with a Latin "i" where Apple has "Лірика", "Внеклассное Чтение" in title
 * case where MusicBrainz has "Внеклассное чтение". Sites group plays into
 * albums by title, so each spelling becomes an album of its own. A play that
 * carries a release MBID can take MusicBrainz's title for that release.
 *
 * A title is only rewritten when it is the same title spelled differently:
 * case, punctuation, Latin/Cyrillic look-alike letters and "ё"/"е" aside, the
 * two must agree. A release MBID that points at a differently named release is
 * more likely wrong than the title, so such plays are left alone.
 */

import type { PlayRecord } from './types.js';
import { normalizeMusicBrainzId } from './mbid.js';
import { normalizeString, stripReleaseSuffix } from './normalize.js';
import {
  MusicBrainzHttp,
  runBatchRounds,
  type MusicBrainzHttpOptions,
  type MusicBrainzStageEvent,
} from './musicbrainz-http.js';

const RELEASE_ENDPOINT = 'https://musicbrainz.org/ws/2/release';
/** IDs per `reid:(…)` search: each ID matches one release, so 50 always fit. */
const ID_BATCH_SIZE = 50;

/** Cyrillic letters that look like Latin ones, folded onto the Latin letter. */
const LOOKALIKES: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', з: '3', і: 'i', ї: 'i', ј: 'j', к: 'k', м: 'm', н: 'h',
  о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x', ѕ: 's', ԁ: 'd', ү: 'y', һ: 'h',
};

/**
 * A title reduced to what a reader sees: {@link normalizeString} without
 * Apple's release suffix, with look-alike Cyrillic and Latin letters folded
 * together. Only for comparing two spellings of one title.
 */
export function releaseTitleSkeleton(title: string): string {
  return [...normalizeString(stripReleaseSuffix(title))].map((ch) => LOOKALIKES[ch] ?? ch).join('');
}

export type ReleaseTitleStage = 'release-titles';
export type ReleaseTitleEvent = MusicBrainzStageEvent<ReleaseTitleStage>;

/** A persistent cache of answers by bare MBID; `null` records "MusicBrainz has none". */
export interface MusicBrainzIdCache<T> {
  get(id: string): T | null | undefined;
  set(id: string, value: T | null): void;
}

export interface ReleaseTitleOptions extends MusicBrainzHttpOptions {
  signal?: AbortSignal;
  /** Pause before re-running failed batches (default 15 × the retry delay). */
  batchRetryPauseMs?: number;
}

interface MbRelease {
  id?: string;
  title?: string;
}

/** Looks up release titles by MBID, 50 per request. */
export class MusicBrainzReleaseResolver {
  private readonly http: MusicBrainzHttp;
  private readonly titles = new Map<string, string | null>();
  private readonly unavailable = new Set<string>();
  private readonly batchRetryPauseMs: number;

  constructor(private readonly opts: ReleaseTitleOptions & { cache?: MusicBrainzIdCache<string> }) {
    this.http = new MusicBrainzHttp(opts);
    this.batchRetryPauseMs = opts.batchRetryPauseMs ?? 15 * (opts.retryDelayMs ?? 2_000);
  }

  /** Releases MusicBrainz could not be asked about this run. */
  get unavailableCount(): number {
    return this.unavailable.size;
  }

  get requestCount(): number {
    return this.http.requestCount;
  }

  /** The title MusicBrainz gives a release, once {@link prefetch} has asked. */
  title(releaseMbId: string | undefined): string | undefined {
    const id = bareId(releaseMbId);
    return (id && this.titles.get(id)) || undefined;
  }

  async prefetch(releaseMbIds: Iterable<string>, onEvent?: (event: ReleaseTitleEvent) => void): Promise<void> {
    const ids = fromCache(releaseMbIds, this.titles, this.opts.cache);
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += ID_BATCH_SIZE) batches.push(ids.slice(i, i + ID_BATCH_SIZE));
    onEvent?.({
      kind: 'start',
      stage: 'release-titles',
      items: ids.length,
      cached: ids.cached,
      batches: batches.length,
      batchSize: ID_BATCH_SIZE,
    });
    const failed = await runBatchRounds({
      stage: 'release-titles' as const,
      batches,
      http: this.http,
      pauseMs: this.batchRetryPauseMs,
      onEvent,
      run: async (batch) => {
        const query = `reid:(${batch.map((id) => `"${id}"`).join(' OR ')})`;
        let body: { releases?: MbRelease[] } | undefined;
        try {
          body = await this.http.getJson(
            `${RELEASE_ENDPOINT}?query=${encodeURIComponent(query)}&fmt=json&limit=100`,
            this.opts.signal,
          ) as typeof body;
        } catch (err) {
          if (this.opts.signal?.aborted) throw err;
          return (err as { reason?: string }).reason ?? (err as Error)?.message ?? String(err);
        }
        // A 4xx: MusicBrainz rejected the query, which says nothing about the
        // releases in it, so the batch counts as unavailable and isn't cached.
        if (!body) return 'request rejected by MusicBrainz';
        const found = new Map((body.releases ?? []).map((release) => [release.id?.toLowerCase(), release.title]));
        for (const id of batch) {
          const title = found.get(id) ?? null;
          this.titles.set(id, title);
          this.opts.cache?.set(id, title);
        }
        return true;
      },
    });
    for (const id of failed) this.unavailable.add(id);
  }
}

const bareId = (mbid: string | undefined) => normalizeMusicBrainzId(mbid)?.slice('mbid:'.length);

/**
 * The distinct bare IDs not yet known this run, after taking what the disk
 * cache holds; `cached` counts the IDs the cache answered.
 */
function fromCache<T>(
  mbids: Iterable<string>,
  known: Map<string, T | null>,
  cache: MusicBrainzIdCache<T> | undefined,
): string[] & { cached: number } {
  let cached = 0;
  const ids = [...new Set([...mbids].map(bareId).filter((id): id is string => Boolean(id)))].filter((id) => {
    if (known.has(id)) return false;
    const stored = cache?.get(id);
    if (stored === undefined) return true;
    known.set(id, stored);
    cached++;
    return false;
  });
  return Object.assign(ids, { cached });
}

/**
 * Give every play with a release MBID MusicBrainz's title for that release,
 * where the two are spellings of the same title.
 */
export async function canonicalizeReleaseTitles(
  records: PlayRecord[],
  resolver: MusicBrainzReleaseResolver,
  onEvent?: (event: ReleaseTitleEvent) => void,
): Promise<{ records: PlayRecord[]; renamed: number; releases: number; unavailable: number }> {
  const ids = records.filter((record) => record.releaseName && record.releaseMbId).map((record) => record.releaseMbId!);
  const unavailableBefore = resolver.unavailableCount;
  await resolver.prefetch(ids, onEvent);
  let renamed = 0;
  const out = records.map((record) => {
    if (!record.releaseName || !record.releaseMbId) return record;
    const title = resolver.title(record.releaseMbId);
    if (!title || title === record.releaseName) return record;
    if (releaseTitleSkeleton(title) !== releaseTitleSkeleton(record.releaseName)) return record;
    renamed++;
    return { ...record, releaseName: title };
  });
  return {
    records: out,
    renamed,
    releases: new Set(ids.map(bareId)).size,
    unavailable: resolver.unavailableCount - unavailableBefore,
  };
}

const RECORDING_ENDPOINT = 'https://musicbrainz.org/ws/2/recording';

export type RecordingReleasesStage = 'recording-releases';
export type RecordingReleasesEvent = MusicBrainzStageEvent<RecordingReleasesStage>;

/** A release a recording appears on. */
export interface RecordingRelease {
  /** `mbid:<uuid>` */
  releaseMbId: string;
  title: string;
}

/**
 * Looks up which releases recordings appear on, by recording MBID, 50 per
 * request: to tell whether a song heard as a single is also on an album.
 */
export class MusicBrainzRecordingReleases {
  private readonly http: MusicBrainzHttp;
  private readonly found = new Map<string, RecordingRelease[] | null>();
  private readonly unavailable = new Set<string>();
  private readonly batchRetryPauseMs: number;

  constructor(private readonly opts: ReleaseTitleOptions & { cache?: MusicBrainzIdCache<RecordingRelease[]> }) {
    this.http = new MusicBrainzHttp(opts);
    this.batchRetryPauseMs = opts.batchRetryPauseMs ?? 15 * (opts.retryDelayMs ?? 2_000);
  }

  get unavailableCount(): number {
    return this.unavailable.size;
  }

  get requestCount(): number {
    return this.http.requestCount;
  }

  /** The releases MusicBrainz lists for a recording, once {@link prefetch} has asked. */
  releases(recordingMbId: string | undefined): RecordingRelease[] {
    const id = bareId(recordingMbId);
    return (id && this.found.get(id)) || [];
  }

  async prefetch(recordingMbIds: Iterable<string>, onEvent?: (event: RecordingReleasesEvent) => void): Promise<void> {
    const ids = fromCache(recordingMbIds, this.found, this.opts.cache);
    const batches: string[][] = [];
    for (let i = 0; i < ids.length; i += ID_BATCH_SIZE) batches.push(ids.slice(i, i + ID_BATCH_SIZE));
    onEvent?.({
      kind: 'start',
      stage: 'recording-releases',
      items: ids.length,
      cached: ids.cached,
      batches: batches.length,
      batchSize: ID_BATCH_SIZE,
    });
    const failed = await runBatchRounds({
      stage: 'recording-releases' as const,
      batches,
      http: this.http,
      pauseMs: this.batchRetryPauseMs,
      onEvent,
      run: async (batch) => {
        const query = `rid:(${batch.map((id) => `"${id}"`).join(' OR ')})`;
        let body: { recordings?: Array<{ id?: string; releases?: MbRelease[] }> } | undefined;
        try {
          body = await this.http.getJson(
            `${RECORDING_ENDPOINT}?query=${encodeURIComponent(query)}&fmt=json&limit=100`,
            this.opts.signal,
          ) as typeof body;
        } catch (err) {
          if (this.opts.signal?.aborted) throw err;
          return (err as { reason?: string }).reason ?? (err as Error)?.message ?? String(err);
        }
        if (!body) return 'request rejected by MusicBrainz';
        const byId = new Map<string, RecordingRelease[]>();
        for (const recording of body.recordings ?? []) {
          const id = recording.id?.toLowerCase();
          if (!id) continue;
          const releases = (recording.releases ?? []).flatMap((release) => {
            const releaseMbId = normalizeMusicBrainzId(release.id);
            return releaseMbId && release.title ? [{ releaseMbId, title: release.title }] : [];
          });
          byId.set(id, [...(byId.get(id) ?? []), ...releases]);
        }
        for (const id of batch) {
          const releases = byId.get(id) ?? null;
          this.found.set(id, releases);
          this.opts.cache?.set(id, releases);
        }
        return true;
      },
    });
    for (const id of failed) this.unavailable.add(id);
  }
}
