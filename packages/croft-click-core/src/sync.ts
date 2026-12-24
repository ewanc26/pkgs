/**
 * Sync helpers — environment-agnostic.
 * Fetches existing records via CAR export and provides filter / dedup logic.
 * No CLI UI or caching; those are added by the CLI wrapper in src/lib/sync.ts.
 */

import type { Client } from '@atproto/lex'
import type { PlayRecord } from './types.js'
import { RECORD_TYPES, MAX_PDS_BATCH_SIZE } from './config.js'
import { fetchRepoViaCARWithClient } from './car-fetch.js'
import { retryWithBackoff } from './retry-helper.js'
import { com } from '@bsky/sdk/lexicons'
import { applyWritesWithHeaders } from './apply-writes.js'
import { RateLimiter, type PermitWaitInfo } from './rate-limiter.js'
import { isRateLimitError, errorHeaders } from './rate-limit-headers.js'
import {
  playRecordKey,
  trackTimeKey,
  normalizeString,
  epochMillis,
  primaryArtistKey,
} from './normalize.js'
import {
  toNorm,
  sourceOf,
  streamOf,
  betterRecord,
  hasMbIds,
  CROSS_SOURCE_WINDOW_MS,
} from './merge.js'

export interface ExistingRecord {
  uri: string;
  cid: string;
  value: PlayRecord;
}

export interface DedupGroup {
  key: string;
  records: ExistingRecord[];
}

/**
 * A single dedup decision for one cluster of near-identical records.
 *
 * `keep` is the record with the richest metadata (MusicBrainz IDs, ISRC,
 * duration, Spotify/Apple provenance); `remove` are the lesser copies slated for
 * deletion. `reason` is a short human-readable explanation surfaced in the plan
 * review.
 */
export interface DedupPlanGroup {
  key: string;
  keep: ExistingRecord;
  remove: ExistingRecord[];
  reason: string;
}

export interface DedupPlan {
  groups: DedupPlanGroup[];
  totalDuplicates: number;
  totalRecords: number;
}

export interface DedupPlanOptions {
  /** Window in ms within which same artist+track is one listen (default 60_000). */
  windowMs?: number;
  /**
   * The value to compare a record by, when it differs from the stored one —
   * e.g. with artist names canonicalised in memory, so "Tchaikovsky" and
   * "Чайковский" group together. Which copy is kept is still decided on the
   * stored values.
   */
  compareValue?: (record: ExistingRecord) => PlayRecord;
  /**
   * Group by the primary artist, so "A feat. B" and "A" for the same track
   * within the window are one listen.
   *
   * TODO: probably the right default. It is opt-in only because this plan
   * deletes records, and changing what counts as a duplicate shouldn't happen
   * silently; the import's existing-record checks (filterNewRecords) already
   * match this way, so grouping by the full credit is the odd one out. Make
   * this the default and drop the option.
   */
  matchPrimaryArtist?: boolean;
}

/** The default sync/dedup tolerance for "same listen" — see Bug 2. */
export const DEFAULT_DEDUP_WINDOW_MS = 60_000;

export function recordKey(r: PlayRecord): string {
  return playRecordKey(r);
}

/** In-session memory cache — avoids re-fetching within the same process/page. */
const sessionCache = new Map<string, Map<string, ExistingRecord>>();

/**
 * Forget the cached existing-records snapshot for `did` (or for every DID).
 *
 * The snapshot only describes the repo as it was when it was fetched. Call this
 * before publishing: once writes start, a later sync in the same session would
 * otherwise check against the stale snapshot and post the same plays again.
 */
export function clearExistingRecordsCache(did?: string): void {
  if (did) sessionCache.delete(did);
  else sessionCache.clear();
}

async function fetchPlayRecords(
  client: Client,
  did: string,
  signal: AbortSignal | undefined,
) {
  const collections = await Promise.all(
    RECORD_TYPES.map((collection) => fetchRepoViaCARWithClient(client, collection, did, signal)),
  );
  return collections.flat();
}

function collectionFromUri(uri: string): string {
  return uri.split('/').slice(3, -1).join('/');
}

/** Extract DID from a Client. */
function getDid(client: Client): string {
  return client.assertDid
}

export async function fetchExistingRecords(
  client: Client,
  onProgress?: (fetched: number) => void,
  forceRefresh = false,
  signal?: AbortSignal
): Promise<Map<string, ExistingRecord>> {
  const did = getDid(client);
  if (!did) throw new Error('No authenticated session');

  if (!forceRefresh && sessionCache.has(did)) {
    return sessionCache.get(did)!;
  }

  signal?.throwIfAborted();

  // The session's own fetch handler resolves the PDS origin and refreshes
  // expired credentials before retrying, so there is no token dance to do here.
  let carRecords: Awaited<ReturnType<typeof fetchPlayRecords>>;
  try {
    carRecords = await fetchPlayRecords(client, did, signal);
  } catch (err) {
    sessionCache.delete(did);
    throw err;
  }

  const map = new Map<string, ExistingRecord>();
  for (const rec of carRecords) {
    const value = rec.value as unknown as PlayRecord;
    map.set(recordKey(value), { uri: rec.uri, cid: rec.cid, value });
  }

  onProgress?.(map.size);
  sessionCache.set(did, map);
  return map;
}

/**
 * Index existing records by normalised primary artist|track and per-minute bucket so the
 * sync filter can cheaply scan neighbouring minute buckets for the ±windowMs
 * match (Bug 2). Records without an artist still bucket under an empty artist
 * key so they can be matched by title + time alone.
 */
function buildWindowIndex(
  existing: Map<string, ExistingRecord>,
): Map<string, Map<number, ExistingRecord[]>> {
  const index = new Map<string, Map<number, ExistingRecord[]>>();
  for (const rec of existing.values()) {
    const artist = primaryArtistKey(rec.value);
    const track = normalizeString(rec.value.trackName);
    const bucket = Math.floor(epochMillis(rec.value) / 60_000);
    const nk = `${artist}|||${track}`;
    let minuteMap = index.get(nk);
    if (!minuteMap) {
      minuteMap = new Map();
      index.set(nk, minuteMap);
    }
    let arr = minuteMap.get(bucket);
    if (!arr) {
      arr = [];
      minuteMap.set(bucket, arr);
    }
    arr.push(rec);
  }
  return index;
}

/**
 * True when a record is the same listen as an existing one within the time
 * window — same normalised primary artist + track and timestamps within
 * ±windowMs. The primary artist ignores featured artists, so "A, B" and "A"
 * reported for one listen by two scrobblers still match.
 */
function matchesWithinWindow(
  record: PlayRecord,
  index: Map<string, Map<number, ExistingRecord[]>>,
  windowMs: number,
): boolean {
  const artist = primaryArtistKey(record);
  const track = normalizeString(record.trackName);
  const nk = `${artist}|||${track}`;
  const minuteMap = index.get(nk);
  if (!minuteMap || minuteMap.size === 0) return false;

  const recordTs = epochMillis(record);
  const bucket = Math.floor(recordTs / 60_000);
  const span = Math.max(1, Math.ceil(windowMs / 60_000));
  for (let b = bucket - span; b <= bucket + span; b++) {
    const arr = minuteMap.get(b);
    if (!arr) continue;
    for (const candidate of arr) {
      if (Math.abs(epochMillis(candidate.value) - recordTs) <= windowMs) return true;
    }
  }
  return false;
}

/**
 * Filter out records that already exist in Teal.
 *
 * A new record is dropped when any of the following hold:
 *  1. An exact canonical key (normalised artist + track + canonical timestamp)
 *     already exists — the same instant regardless of how the timestamp string
 *     was serialised by the submitting client (Bug 1).
 *  2. A record with the same normalised artist + track was played within ±60s
 *     (configurable) — catches the cross-source pattern where a Last.fm scrobble
 *     and a Spotify stream-start land a few seconds apart, and same-source
 *     double-fires (Bug 2). The window is deliberately 60s, not 5 minutes: a
 *     genuine deliberate replay of a short track within a longer window is real
 *     behaviour worth preserving.
 *  3. The legacy artist-missing fallback: when the incoming row carries no artist
 *     but an existing copy of the same title at the same instant does, it is the
 *     same event. When both sides have artists and they disagree, the incoming
 *     record is preserved rather than collapsed, since the title may be shared.
 *
 *  4. A record from a *different* known source (e.g. Last.fm vs Spotify, Apple
 *     import vs live scrobble) within `crossSourceWindowMs` (default 15 min;
 *     0 disables), matched one-to-one against existing records.
 *
 * @param windowMs  Same-listen tolerance in milliseconds (default 60_000).
 */
/**
 * How many records a resumed import may skip by position.
 *
 * Once the existing records have been read and filtered out, the list holds only
 * unpublished plays, so skipping a saved count as well would drop plays that were
 * never written. The count only applies when the repo could not be read and the
 * list is unfiltered.
 */
export function resumeOffset(savedCount: number, existingFiltered: boolean): number {
  return existingFiltered ? 0 : savedCount;
}

export function filterNewRecords(
  records: PlayRecord[],
  existing: Map<string, ExistingRecord>,
  opts?: { windowMs?: number; crossSourceWindowMs?: number }
): PlayRecord[] {
  const windowMs = opts?.windowMs ?? DEFAULT_DEDUP_WINDOW_MS;
  const crossMs = opts?.crossSourceWindowMs ?? CROSS_SOURCE_WINDOW_MS;
  const windowIndex = buildWindowIndex(existing);

  // Cross-source tier: the same listen reported by a different service can sit
  // far beyond windowMs (for example, an end-time stamp from a service that
  // reports when a play finished, against a start-time stamp here).
  // Matches are one-to-one so real repeats still get through.
  const byTrack = new Map<string, ExistingRecord[]>();
  if (crossMs > 0) {
    for (const e of existing.values()) {
      const k = `${primaryArtistKey(e.value)}|||${normalizeString(e.value.trackName)}`;
      const g = byTrack.get(k);
      if (g) g.push(e);
      else byTrack.set(k, [e]);
    }
  }
  const claimed = new Set<ExistingRecord>();
  const matchesCrossSource = (record: PlayRecord): boolean => {
    if (crossMs <= 0) return false;
    if (sourceOf(record) === 'unknown') return false;
    const src = streamOf(record);
    const k = `${primaryArtistKey(record)}|||${normalizeString(record.trackName)}`;
    const ts = epochMillis(record);
    let best: ExistingRecord | undefined;
    let bestGap = Infinity;
    for (const e of byTrack.get(k) ?? []) {
      if (claimed.has(e)) continue;
      if (sourceOf(e.value) === 'unknown') continue;
      const eSrc = streamOf(e.value);
      if (eSrc === src) continue;
      const gap = Math.abs(epochMillis(e.value) - ts);
      if (gap <= crossMs && gap < bestGap) {
        best = e;
        bestGap = gap;
      }
    }
    if (!best) return false;
    claimed.add(best);
    return true;
  };

  const byTrackTime = new Map<string, ExistingRecord[]>();
  for (const existingRecord of existing.values()) {
    const key = trackTimeKey(existingRecord.value);
    const group = byTrackTime.get(key);
    if (group) group.push(existingRecord);
    else byTrackTime.set(key, [existingRecord]);
  }

  return records.filter((record) => {
    if (existing.has(recordKey(record))) return false;
    if (matchesWithinWindow(record, windowIndex, windowMs)) return false;
    if (matchesCrossSource(record)) return false;

    const candidates = byTrackTime.get(trackTimeKey(record));
    if (!candidates?.length) return true;

    const artist = normalizeString(record.artists?.[0]?.artistName ?? '');
    if (!artist) return false;

    // If the incoming row has an artist but an existing copy does not, it is
    // still the same event. When both artists are known and differ, preserve it.
    return !candidates.some((candidate) => {
      const candidateArtist = normalizeString(candidate.value.artists?.[0]?.artistName ?? '');
      return !candidateArtist;
    });
  });
}

export async function fetchAllRecordsForDedup(
  client: Client,
  onProgress?: (fetched: number) => void,
  signal?: AbortSignal
): Promise<ExistingRecord[]> {
  const did = getDid(client);
  if (!did) throw new Error('No authenticated session');

  signal?.throwIfAborted();

  const carRecords = await fetchPlayRecords(client, did, signal);

  const all: ExistingRecord[] = carRecords.map((rec) => ({
    uri: rec.uri,
    cid: rec.cid,
    value: rec.value as unknown as PlayRecord,
  }));

  onProgress?.(all.length);
  return all;
}

export function findDuplicateGroups(records: ExistingRecord[]): DedupGroup[] {
  const groups = new Map<string, ExistingRecord[]>();
  for (const rec of records) {
    const key = recordKey(rec.value);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(rec);
  }
  const result: DedupGroup[] = [];
  for (const [key, recs] of groups) {
    if (recs.length > 1) result.push({ key, records: recs });
  }
  return result;
}

/**
 * Build a safe, reviewable deduplication plan for a live repo.
 *
 * Groups records by normalised artist + track, then clusters records whose
 * timestamps fall within the ±windowMs tolerance (default 60s). Within each
 * cluster the richest record is kept (MusicBrainz IDs, ISRC, duration, then
 * Spotify over Apple over others via {@link betterRecord}) and the rest are
 * marked for deletion. This catches every one of the five production duplicate
 * causes at once:
 *
 *  - timestamp format variance (`14Z` vs `14.000Z`) → 0ms gap → one cluster
 *  - cross-source ±seconds plays (Last.fm vs Spotify)
 *  - same-source double-fires 30–60s apart
 *  - case / Unicode spelling variants (`Dagames`/`DAGames`, curly vs straight
 *    apostrophes, non-breaking hyphens) → normalised to one key
 *
 * The result is read-only and dry-run safe; deletion is performed separately by
 * {@link removeDuplicateRecords}.
 */
export function buildDedupPlan(
  records: ExistingRecord[],
  opts: DedupPlanOptions = {}
): DedupPlan {
  const windowMs = opts.windowMs ?? DEFAULT_DEDUP_WINDOW_MS;
  const compared = opts.compareValue ?? ((rec: ExistingRecord) => rec.value);

  // Group by normalised artist|track (case + punctuation + Unicode
  // insensitive); the full first credit unless matchPrimaryArtist is set.
  const artistKey = opts.matchPrimaryArtist
    ? primaryArtistKey
    : (value: PlayRecord) => normalizeString(value.artists?.[0]?.artistName ?? '');
  const groups = new Map<string, ExistingRecord[]>();
  for (const rec of records) {
    const value = compared(rec);
    const key = `${artistKey(value)}|||${normalizeString(value.trackName)}`;
    const g = groups.get(key);
    if (g) g.push(rec);
    else groups.set(key, [rec]);
  }

  const out: DedupPlanGroup[] = [];
  let totalDuplicates = 0;

  for (const [key, recs] of groups) {
    if (recs.length < 2) continue;
    recs.sort((a, b) => epochMillis(a.value) - epochMillis(b.value));

    // Cluster records whose timestamps are within windowMs of the previous
    // record in the run. This is the "within ±windowMs of an existing record in
    // the cluster" rule from Bug 2, applied over the existing dataset: a same-
    // instant re-import (0ms gap), a 30–60s double-fire, or a cross-source
    // overlap all collapse; a deliberate replay >60s later does not.
    let cluster: ExistingRecord[] = [recs[0]];
    for (let i = 1; i < recs.length; i++) {
      if (epochMillis(recs[i].value) - epochMillis(cluster[cluster.length - 1].value) <= windowMs) {
        cluster.push(recs[i]);
      } else {
        if (cluster.length > 1) {
          out.push(finalizeGroup(key, cluster));
          totalDuplicates += cluster.length - 1;
        }
        cluster = [recs[i]];
      }
    }
    if (cluster.length > 1) {
      out.push(finalizeGroup(key, cluster));
      totalDuplicates += cluster.length - 1;
    }
  }

  return { groups: out, totalDuplicates, totalRecords: records.length };
}

function finalizeGroup(key: string, cluster: ExistingRecord[]): DedupPlanGroup {
  const best = pickBest(cluster);
  const remove = cluster.filter((r) => r !== best);
  return {
    key,
    keep: best,
    remove,
    reason: duplicateReason(cluster, best),
  };
}

function pickBest(cluster: ExistingRecord[]): ExistingRecord {
  return cluster.slice(1).reduce(
    (best, cur) => {
      const a = toNorm(best.value, sourceOf(best.value));
      const b = toNorm(cur.value, sourceOf(cur.value));
      const resolved = (n: typeof a) => (n.source === 'lastfm' || n.source === 'listenbrainz') && hasMbIds(n);
      // betterRecord only has a reason to prefer one copy when the copies come
      // from different sources or only one is resolved against MusicBrainz.
      if (a.source !== b.source || resolved(a) !== resolved(b)) {
        return betterRecord(a, b) === a.original ? best : cur;
      }
      return compareSameSource(best.value, cur.value) >= 0 ? best : cur;
    },
    cluster[0],
  );
}

const METADATA_FIELDS = ['recordingMbId', 'releaseMbId', 'isrc', 'duration', 'releaseName'] as const;

/**
 * Between copies from the same source: the one with more metadata, then the
 * fuller artist credit ("A, B" over "A", so a featured artist isn't lost),
 * then the earlier one. Positive when `a` is better.
 */
function compareSameSource(a: PlayRecord, b: PlayRecord): number {
  const fields = (r: PlayRecord) =>
    METADATA_FIELDS.filter((field) => r[field] !== undefined && r[field] !== null && r[field] !== '').length +
    (r.artists ?? []).filter((artist) => artist.artistMbId).length;
  const credit = (r: PlayRecord) => r.artists ?? [];
  const creditLength = (r: PlayRecord) => credit(r).reduce((sum, artist) => sum + (artist.artistName?.length ?? 0), 0);
  return (fields(a) - fields(b)) ||
    (credit(a).length - credit(b).length) ||
    (creditLength(a) - creditLength(b));
}

function duplicateReason(cluster: ExistingRecord[], kept: ExistingRecord): string {
  const spellings = [...new Set(cluster.map((r) => r.value.artists?.[0]?.artistName ?? ''))];
  const spelled = spellings.length > 1 ? `; artist written as ${spellings.map((name) => `"${name}"`).join(' / ')}` : '';
  if (cluster.length === 2) return `exact or near-duplicate (within 60s, same artist+track${spelled})`;
  return `${cluster.length - 1} near-duplicates (within 60s, same artist+track${spelled})`;
}

/**
 * Delete one record via `com.atproto.repo.deleteRecord`.
 *
 * Fallback path for records that failed inside an {@link removeDuplicateRecords}
 * batch — a single bad rkey fails its whole `applyWrites` call, so the batch is
 * retried record-by-record to preserve the "remove what we can" behaviour.
 */
async function deleteRecord(
  client: Client,
  uri: string,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    await client.call(com.atproto.repo.deleteRecord.main as any,
      { repo: getDid(client)!, collection: collectionFromUri(uri), rkey: uri.split('/').pop()! },
      { signal }
    );
    return true;
  } catch (err: unknown) {
    if (signal?.aborted) throw err;
    return false;
  }
}

/**
 * Execute a deduplication plan: delete every record marked `remove`.
 *
 * Deletions are batched via `com.atproto.repo.applyWrites` (up to
 * {@link MAX_PDS_BATCH_SIZE} per call — the PDS hard limit), turning a few
 * thousand duplicates into a few dozen HTTP round-trips instead of one
 * round-trip per record. DELETE costs 1 rate-limit point per record either
 * way, so batching saves requests, not quota. If a batch fails (one bad rkey
 * fails the whole atomic call), the batch falls back to per-record
 * `deleteRecord` calls so salvageable deletions still go through.
 *
 * The plan itself is built read-only by {@link buildDedupPlan}; this performs
 * only the deletions.
 */
export async function removeDuplicateRecords(
  client: Client,
  plan: DedupPlan,
  onProgress?: (removed: number) => void,
  signal?: AbortSignal,
  wait: {
    onWait?: (info: PermitWaitInfo) => void;
    retryNow?: () => boolean;
    /** The write limiter to use, so the caller can share one across commands. */
    limiter?: RateLimiter;
  } = {}
): Promise<number> {
  const rl = wait.limiter ?? new RateLimiter()
  const isAborted = () => signal?.aborted ?? false
  const targets = plan.groups.flatMap((group) => group.remove);
  let removed = 0;

  for (let i = 0; i < targets.length; i += MAX_PDS_BATCH_SIZE) {
    const batch = targets.slice(i, i + MAX_PDS_BATCH_SIZE);
    // A DELETE costs one write point.
    await rl.waitForPermit(batch.length, isAborted, wait.onWait, wait.retryNow);
    signal?.throwIfAborted();
    const writes = batch.map((rec) => ({
      $type: 'com.atproto.repo.applyWrites#delete',
      collection: collectionFromUri(rec.uri),
      rkey: rec.uri.split('/').pop()!,
    }));

    try {
      const response = await retryWithBackoff(
        () => applyWritesWithHeaders(client, { repo: getDid(client)!, writes }, { signal }),
        {
          maxAttempts: 3,
          initialDelayMs: 1000,
          backoffMultiplier: 2,
          retryableErrors: [
            'fetch failed',
            'ECONNRESET',
            'ETIMEDOUT',
            'ENOTFOUND',
            'ECONNREFUSED',
            'network',
            'socket hang up',
            'timeout',
            '503',
            '502',
            '504',
          ],
        }
      );
      rl.noteSuccess();
      if (Object.keys(response.headers).length > 0) rl.updateFromHeaders(response.headers, batch.length);
      removed += batch.length;
      onProgress?.(removed);
    } catch (err: unknown) {
      if (signal?.aborted) throw err;

      if (isRateLimitError(err)) {
        // Falling back to single deletes would only be refused 200 more times.
        rl.refund(batch.length);
        rl.handleRateLimitHit(errorHeaders(err));
        i -= MAX_PDS_BATCH_SIZE;
        continue;
      }

      // Batch failed (applyWrites is atomic — one bad rkey fails all 200).
      // Fall back to per-record deletes so salvageable deletions still run.
      for (const rec of batch) {
        signal?.throwIfAborted();
        if (await deleteRecord(client, rec.uri, signal)) {
          removed++;
          onProgress?.(removed);
        }
      }
    }
  }

  return removed;
}
