/**
 * Artist-name cleanup for records already in Teal — environment-agnostic.
 *
 * Fixing the parser only cleans up new imports. Scrobbles written before that
 * fix keep YouTube's auto-generated "<Artist> - Topic" channel name, because
 * that is what was stored (issue #205). This rewrites those records in place
 * with `applyWrites#update`, keeping their record keys so a repair never
 * re-dates a play or duplicates it.
 *
 * Read-only analysis is separate from writing, the same way polish and
 * deduplicate work, so a plan can be shown and reviewed first.
 */

import type { Client } from '@atproto/lex';
import type { PlayRecord, PlayRecordArtist } from './types.js';
import { MAX_PDS_BATCH_SIZE, POINTS_PER_RECORD, RECORD_TYPE } from './config.js';
import { fetchAllRecordsForDedup, type ExistingRecord } from './sync.js';
import { applyWritesWithHeaders } from './apply-writes.js';
import { retryWithBackoff } from './retry-helper.js';
import { RateLimiter, type PermitWaitInfo } from './rate-limiter.js';
import { isRateLimitError, errorHeaders } from './rate-limit-headers.js';
import { cleanYouTubeArtistName } from './youtube-music.js';

export interface CleanupChange {
  /** The record as it is in the repo. */
  record: ExistingRecord;
  /** Record key inside the production collection. */
  rkey: string;
  /** The artist name as stored. */
  before: string;
  /** The cleaned artist name. */
  after: string;
  /** The record's value with the cleaned artist name(s). */
  value: PlayRecord;
}

export interface CleanupPlan {
  /** Production records examined. */
  scanned: number;
  changes: CleanupChange[];
}

export interface CleanupBackup {
  createdAt: string;
  collection: string;
  /** Each record as it was stored, with its key, so it can be restored by hand. */
  records: { uri: string; cid: string; rkey: string; value: unknown }[];
}

/**
 * The backup document a cleanup run writes before touching anything: the
 * originals, not the cleaned values. Environment-agnostic, so the CLI can save
 * it to disk and the web app can offer it as a download.
 */
export function buildCleanupBackup(
  plan: CleanupPlan,
  createdAt = new Date().toISOString()
): CleanupBackup {
  return {
    createdAt,
    collection: RECORD_TYPE,
    records: plan.changes.map((change) => ({
      uri: change.record.uri,
      cid: change.record.cid,
      rkey: change.rkey,
      value: change.record.value,
    })),
  };
}

/** A stored value, including the shape some other clients write. */
type StoredPlay = PlayRecord & { artistNames?: string[] };

interface CleanedName {
  before: string;
  after: string;
}

interface CleanedList<T> {
  list: T[];
  changed: boolean;
  /** The first suffix actually removed, for the plan's preview. */
  sample?: CleanedName;
}

/**
 * Strip the channel suffix from a list of names and collapse entries that end
 * up naming the same artist — `["mgk - Topic", "mgk"]` is one artist, not two.
 * The first occurrence wins, matching the rest of the dedup code.
 */
function cleanNames<T>(
  items: T[],
  nameOf: (item: T) => string,
  replace: (item: T, name: string) => T
): CleanedList<T> {
  const seen = new Set<string>();
  const list: T[] = [];
  let sample: CleanedName | undefined;

  for (const item of items) {
    const name = nameOf(item);
    // An empty result means the stored "name" was nothing but the suffix;
    // keeping the original is better than publishing an empty artist.
    const cleaned = cleanYouTubeArtistName(name) || name;
    if (!sample && cleaned !== name) sample = { before: name, after: cleaned };

    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(cleaned === name ? item : replace(item, cleaned));
  }

  return { list, changed: list.length !== items.length || Boolean(sample), sample };
}

const RETRYABLE_NETWORK_ERRORS = [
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
];

function rkeyFromUri(uri: string): string {
  return uri.split('/').pop() ?? '';
}

/**
 * Find every stored record whose artist name still carries YouTube's channel
 * suffix. Pure and read-only, so the plan can be previewed safely.
 *
 * Only the production collection is considered: the legacy alpha collection is
 * migrated by `polish`, not edited in place.
 */
export function buildArtistCleanupPlan(records: ExistingRecord[]): CleanupPlan {
  const changes: CleanupChange[] = [];
  let scanned = 0;

  for (const record of records) {
    if (!record.uri.includes(`/${RECORD_TYPE}/`)) continue;
    scanned++;

    const stored = record.value as StoredPlay;
    const artists = stored.artists
      ? cleanNames<PlayRecordArtist>(stored.artists, (a) => a.artistName, (a, artistName) => ({
          ...a,
          artistName,
        }))
      : undefined;
    // Some clients store the credit list as plain `artistNames` strings.
    const names = Array.isArray(stored.artistNames)
      ? cleanNames<string>(stored.artistNames, (n) => n, (_item, name) => name)
      : undefined;

    // Records that only lose duplicate entries are not a channel-suffix fix.
    const sample = artists?.sample ?? names?.sample;
    if (!sample) continue;

    const value: StoredPlay = { ...stored };
    if (artists) value.artists = artists.list;
    if (names) value.artistNames = names.list;

    changes.push({
      record,
      rkey: rkeyFromUri(record.uri),
      before: sample.before,
      after: sample.after,
      value,
    });
  }

  return { scanned, changes };
}

/**
 * Fetch the repo via CAR and build a cleanup plan. Performs no writes.
 */
export async function analyzeArtistNames(client: Client, signal?: AbortSignal): Promise<CleanupPlan> {
  const records = await fetchAllRecordsForDedup(client, undefined, signal);
  return buildArtistCleanupPlan(records);
}

export interface CleanupOptions {
  /** Report the plan as done without writing (the caller still previews it). */
  dryRun?: boolean;
  /** Called after each record is decided: (done, total). */
  onProgress?: (done: number, total: number) => void;
  /** Called while paused for quota, with the reason and resume time. */
  onWait?: (info: PermitWaitInfo) => void;
  /** Polled during a quota wait; return true once to end the wait and retry. */
  retryNow?: () => boolean;
  signal?: AbortSignal;
}

export interface CleanupResult {
  updated: number;
  failed: number;
}

/**
 * Rewrite each planned record in place with its cleaned artist name.
 *
 * The write is an update under the existing record key, so the play keeps its
 * timestamp and nothing is re-published or duplicated. Failures are counted and
 * left untouched, so running cleanup again finishes the job.
 */
export async function applyArtistCleanup(
  client: Client,
  plan: CleanupPlan,
  opts: CleanupOptions = {}
): Promise<CleanupResult> {
  const did = client.assertDid;
  if (!did) throw new Error('No authenticated session');

  const { dryRun = false, onProgress, onWait, retryNow, signal } = opts;
  signal?.throwIfAborted();

  const total = plan.changes.length;
  if (dryRun) return { updated: total, failed: 0 };
  if (total === 0) return { updated: 0, failed: 0 };

  const rl = new RateLimiter({ headroom: 0.15 });
  let updated = 0;
  let failed = 0;

  for (let i = 0; i < total; i += MAX_PDS_BATCH_SIZE) {
    signal?.throwIfAborted();
    const batch = plan.changes.slice(i, i + MAX_PDS_BATCH_SIZE);
    const batchPoints = batch.length * rl.getPointsPerRecord(POINTS_PER_RECORD);

    await rl.waitForPermit(batchPoints, () => signal?.aborted ?? false, onWait, retryNow);
    signal?.throwIfAborted();

    const writes = batch.map((change) => ({
      $type: 'com.atproto.repo.applyWrites#update' as const,
      collection: RECORD_TYPE,
      rkey: change.rkey,
      value: { ...change.value, $type: RECORD_TYPE },
    }));

    try {
      const response = await retryWithBackoff(
        async () => await applyWritesWithHeaders(client, { repo: did, writes }, { signal }),
        {
          maxAttempts: 3,
          initialDelayMs: 1000,
          backoffMultiplier: 2,
          retryableErrors: RETRYABLE_NETWORK_ERRORS,
        }
      );

      rl.noteSuccess();
      if (Object.keys(response.headers).length > 0) rl.updateFromHeaders(response.headers, batch.length);

      const results = (response.results ?? []) as any[];
      for (let j = 0; j < batch.length; j++) {
        const result = results[j];
        if (result && !('error' in result)) updated++;
        else failed++;
        onProgress?.(updated + failed, total);
      }
    } catch (err: unknown) {
      if (signal?.aborted) throw err;

      if (isRateLimitError(err)) {
        rl.refund(batchPoints);
        rl.handleRateLimitHit(errorHeaders(err));
        // The next iteration's waitForPermit sits out the block.
        i -= MAX_PDS_BATCH_SIZE;
        continue;
      }

      for (let j = 0; j < batch.length; j++) {
        failed++;
        onProgress?.(updated + failed, total);
      }
    }
  }

  return { updated, failed };
}
