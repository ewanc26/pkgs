/**
 * Tidy mode: plan metadata fixes for records already in Teal.
 *
 * - artists: rewrite artist spellings to their MusicBrainz names
 *   ("Tchaikovsky" → "Чайковский"), adding artist MBIDs;
 * - albums:  drop Apple's " - Single" / " - EP" release suffixes;
 * - mbids:   look up missing recording and release MBIDs, which is what album
 *            art is found by. A release MBID is only taken when MusicBrainz's
 *            release has the record's own album title, so a play never gets a
 *            compilation's cover.
 *
 * The plan is built read-only; {@link applyTidyPlan} then writes it back.
 */

import type { Client } from '@atproto/lex';
import { com } from '@bsky/sdk/lexicons';
import {
  type ArtistLookupEvent,
  applyWritesWithHeaders,
  errorHeaders,
  normalizeHeaders,
  isRateLimitError,
  MAX_PDS_BATCH_SIZE,
  ProactiveRatePacer,
  RateLimiter,
  type PermitWaitInfo,
  RECORD_TYPE,
  retryWithBackoff,
  MusicBrainzArtistResolver,
  canonicalizeArtists,
  normalizeString,
  type RecordingLookupClient,
  type RecordingLookupEvent,
  stripReleaseSuffix,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '../types.js';
import { log } from '../utils/logger.js';
import { formatLocaleNumber } from '../utils/platform.js';
import { writePlanFile } from './plan-file.js';

export const TIDY_FIELDS = ['artists', 'albums', 'mbids'] as const;
export type TidyField = (typeof TIDY_FIELDS)[number];

type ChangedField = 'artists' | 'releaseName' | 'recordingMbId' | 'releaseMbId';

export interface TidyRecord {
  uri: string;
  cid: string;
  value: PlayRecord;
}

export interface TidyChange {
  uri: string;
  /** The record's CID when the plan was built; a record changed since is skipped. */
  cid: string;
  before: PlayRecord;
  after: PlayRecord;
  fields: ChangedField[];
}

export interface TidyPlan {
  total: number;
  changes: TidyChange[];
  counts: Record<ChangedField, number>;
  artistSpellings: number;
  artistsResolved: number;
  recordingQueries: number;
  recordingsMatched: number;
  /** Recording queries batches couldn't settle, asked one by one. */
  recordingIndividualLookups: number;
  /** Records skipped because only their artist MBIDs would change. */
  artistMbidOnlySkipped: number;
  unavailable: number;
}

export interface TidyOptions {
  fields: ReadonlySet<TidyField>;
  /**
   * Also update records whose only change would be an added or corrected
   * artist MBID. Off by default: it costs a write per record for a field the
   * site doesn't show. Artist MBIDs still ride along with any other change.
   */
  artistMbidOnly?: boolean;
  /**
   * Fill in artists for records that have none (`--fill-artists`). Runs before
   * the spelling and MBID steps, so the names it adds are canonicalised and
   * looked up like any other. It returns the records and how many lookups
   * MusicBrainz could not answer.
   */
  artistFiller?: (values: PlayRecord[]) => Promise<{ records: PlayRecord[]; unavailable: number }>;
  artistResolver?: MusicBrainzArtistResolver;
  recordingClient?: RecordingLookupClient;
  /** Each MusicBrainz step: artist batches and pass, then recording batches and pass. */
  onEvent?: (event: ArtistLookupEvent | RecordingLookupEvent) => void;
}

/** Parse `--tidy-fields artists,albums` (default: every field). */
export function parseTidyFields(value: string | undefined): Set<TidyField> {
  if (!value?.trim()) return new Set(TIDY_FIELDS);
  const fields = new Set<TidyField>();
  for (const raw of value.split(',')) {
    const field = raw.trim().toLowerCase();
    if (!(TIDY_FIELDS as readonly string[]).includes(field)) {
      throw new Error(`Unknown --tidy-fields entry "${raw.trim()}". Use any of: ${TIDY_FIELDS.join(', ')}`);
    }
    fields.add(field as TidyField);
  }
  return fields;
}

const releaseTitleKey = (name: string | undefined) => normalizeString(stripReleaseSuffix(name ?? ''));

function changedFields(before: PlayRecord, after: PlayRecord): ChangedField[] {
  const fields: ChangedField[] = [];
  if (JSON.stringify(before.artists ?? []) !== JSON.stringify(after.artists ?? [])) fields.push('artists');
  if (before.releaseName !== after.releaseName) fields.push('releaseName');
  if (before.recordingMbId !== after.recordingMbId) fields.push('recordingMbId');
  if (before.releaseMbId !== after.releaseMbId) fields.push('releaseMbId');
  return fields;
}

const sameArtistNames = (a: PlayRecord, b: PlayRecord) =>
  JSON.stringify((a.artists ?? []).map((artist) => artist.artistName)) ===
  JSON.stringify((b.artists ?? []).map((artist) => artist.artistName));

/**
 * Copy the artists from a MusicBrainz lookup onto a record that has none.
 * Nothing else is taken: the release and recording MBIDs, ISRC and duration
 * are left to the tidy steps, so a match on a compilation can't set cover art
 * or other fields the user did not ask to change.
 */
export function copyFilledArtists(value: PlayRecord, enriched: PlayRecord | undefined): PlayRecord {
  if (value.artists?.length || !enriched?.artists?.length) return value;
  return { ...value, artists: enriched.artists };
}

/**
 * `--fill-artists`: look up only the records that have no artist, and copy
 * back only their artists. The lookup gets an empty `musicServiceUri` for a
 * record that has none, because the enrichment code reads that field without a
 * check; the record written back is always the original.
 */
export async function fillMissingArtistsWith(
  values: PlayRecord[],
  enrich: (records: PlayRecord[]) => Promise<{ records: PlayRecord[]; unavailable: number }>,
): Promise<{ records: PlayRecord[]; unavailable: number; filled: number }> {
  const gapIndexes = values.flatMap((value, index) => (value.artists?.length ? [] : [index]));
  if (gapIndexes.length === 0) return { records: values, unavailable: 0, filled: 0 };
  const lookups = gapIndexes.map((index) => ({
    ...values[index],
    musicServiceUri: values[index].musicServiceUri ?? '',
  }));
  const result = await enrich(lookups);
  const records = [...values];
  let filled = 0;
  gapIndexes.forEach((index, n) => {
    const next = copyFilledArtists(values[index], result.records[n]);
    if (next !== values[index]) filled++;
    records[index] = next;
  });
  return { records, unavailable: result.unavailable, filled };
}

/** Work out every change tidy would make, without writing anything. */
export async function buildTidyPlan(records: TidyRecord[], opts: TidyOptions): Promise<TidyPlan> {
  let values = records.map((record) => record.value);
  let artistSpellings = 0;
  let artistsResolved = 0;
  let unavailable = 0;

  if (opts.fields.has('albums')) {
    values = values.map((value) => {
      if (!value.releaseName) return value;
      const releaseName = stripReleaseSuffix(value.releaseName);
      return releaseName === value.releaseName ? value : { ...value, releaseName };
    });
  }

  if (opts.fields.has('artists') && opts.artistFiller) {
    const filled = await opts.artistFiller(values);
    values = filled.records;
    unavailable += filled.unavailable;
  }

  if (opts.fields.has('artists') && opts.artistResolver) {
    const result = await canonicalizeArtists(values, opts.artistResolver, opts.onEvent);
    values = result.records;
    artistSpellings = result.spellings;
    artistsResolved = result.resolved;
    unavailable += result.unavailable;
  }

  let recordingQueries = 0;
  let recordingsMatched = 0;
  let recordingIndividualLookups = 0;
  if (opts.fields.has('mbids') && opts.recordingClient) {
    const client = opts.recordingClient;
    const unavailableBefore = client.unavailableCount;
    const queryKey = (value: PlayRecord) =>
      JSON.stringify([value.artists?.[0]?.artistName ?? '', value.trackName, value.releaseName ?? '']);
    const needing = values.filter((value) =>
      value.artists?.length && (!value.recordingMbId || (value.releaseName && !value.releaseMbId)));
    const queries = new Map<string, PlayRecord>();
    for (const value of needing) queries.set(queryKey(value), value);
    recordingQueries = queries.size;
    const toQuery = (value: PlayRecord) => ({
      track: value.trackName,
      artist: value.artists?.[0]?.artistName,
      release: value.releaseName,
      isrc: value.isrc,
    });
    await client.prefetch([...queries.values()].map(toQuery), opts.onEvent);

    const matches = new Map<string, Awaited<ReturnType<RecordingLookupClient['lookup']>>>();
    const individualBefore = client.individualLookupCount;
    const requestsBefore = client.requestCount;
    const passStarted = Date.now();
    const passUnavailableBefore = client.unavailableCount;
    const oneByOne = [...queries.values()].filter((value) => client.needsRequest(toQuery(value))).length;
    opts.onEvent?.({
      kind: 'start',
      stage: 'recording-pass',
      ...(client.service ? { service: client.service } : {}),
      items: queries.size,
      cached: queries.size - oneByOne,
      batches: oneByOne,
      batchSize: 1,
    });
    let processed = 0;
    for (const [key, value] of queries) {
      const match = await client.lookup(toQuery(value));
      if (match) {
        matches.set(key, match);
        recordingsMatched++;
      }
      opts.onEvent?.({
        kind: 'progress',
        stage: 'recording-pass',
        processed: ++processed,
        total: queries.size,
        requests: client.requestCount - requestsBefore,
        round: 1,
        resolved: recordingsMatched,
      });
    }
    opts.onEvent?.({
      kind: 'done',
      stage: 'recording-pass',
      items: queries.size,
      failed: client.unavailableCount - passUnavailableBefore,
      requests: client.requestCount - requestsBefore,
      elapsedMs: Date.now() - passStarted,
    });
    unavailable += client.unavailableCount - unavailableBefore;
    recordingIndividualLookups = client.individualLookupCount - individualBefore;

    values = values.map((value) => {
      const match = matches.get(queryKey(value));
      if (!match) return value;
      const next = { ...value };
      if (!next.recordingMbId && match.recordingMbId) next.recordingMbId = match.recordingMbId;
      if (
        next.releaseName && !next.releaseMbId && match.releaseMbId &&
        releaseTitleKey(match.releaseName) === releaseTitleKey(next.releaseName)
      ) {
        next.releaseMbId = match.releaseMbId;
      }
      return changedFields(value, next).length ? next : value;
    });
  }

  const counts: Record<ChangedField, number> = { artists: 0, releaseName: 0, recordingMbId: 0, releaseMbId: 0 };
  const changes: TidyChange[] = [];
  let artistMbidOnlySkipped = 0;
  records.forEach((record, i) => {
    const after = values[i]!;
    if (after === record.value) return;
    const fields = changedFields(record.value, after);
    if (fields.length === 0) return;
    if (!opts.artistMbidOnly && fields.length === 1 && fields[0] === 'artists' && sameArtistNames(record.value, after)) {
      artistMbidOnlySkipped++;
      return;
    }
    for (const field of fields) counts[field]++;
    changes.push({ uri: record.uri, cid: record.cid, before: record.value, after, fields });
  });

  return {
    total: records.length,
    changes,
    counts,
    artistSpellings,
    artistsResolved,
    recordingQueries,
    recordingsMatched,
    recordingIndividualLookups,
    artistMbidOnlySkipped,
    unavailable,
  };
}

const artistLabel = (value: PlayRecord) =>
  (value.artists ?? []).map((artist) => artist.artistName).join(' · ') || '(none)';

/** Print the plan, with the most frequent concrete rewrites per field. */
export function displayTidyPlan(plan: TidyPlan, dryRun = true): void {
  log.section(dryRun ? 'Tidy Preview (DRY RUN)' : 'Tidy Plan');
  log.info(`Records in Teal: ${formatLocaleNumber(plan.total)}`);
  log.info(`Records that would be updated: ${formatLocaleNumber(plan.changes.length)}`);
  log.info(`  artist names:        ${formatLocaleNumber(plan.counts.artists)}`);
  log.info(`  album suffixes:      ${formatLocaleNumber(plan.counts.releaseName)}`);
  log.info(`  recording MBIDs:     ${formatLocaleNumber(plan.counts.recordingMbId)}`);
  log.info(`  release MBIDs (art): ${formatLocaleNumber(plan.counts.releaseMbId)}`);
  if (plan.artistSpellings > 0) {
    log.info(`Artist spellings resolved on MusicBrainz: ${formatLocaleNumber(plan.artistsResolved)} of ${formatLocaleNumber(plan.artistSpellings)}`);
  }
  if (plan.recordingQueries > 0) {
    log.info(`Recordings matched on MusicBrainz: ${formatLocaleNumber(plan.recordingsMatched)} of ${formatLocaleNumber(plan.recordingQueries)} queries`);
    log.info(
      `  settled by batches: ${formatLocaleNumber(plan.recordingQueries - plan.recordingIndividualLookups)}, ` +
      `asked one by one: ${formatLocaleNumber(plan.recordingIndividualLookups)} ` +
      `(many one-by-one lookups suggest a smaller --musicbrainz-batch-size)`
    );
  }
  if (plan.artistMbidOnlySkipped > 0) {
    log.info(
      `Skipped ${formatLocaleNumber(plan.artistMbidOnlySkipped)} record(s) whose only change would be an artist MBID ` +
      `(--tidy-artist-mbids includes them)`
    );
  }
  if (plan.unavailable > 0) {
    log.warn(`${formatLocaleNumber(plan.unavailable)} lookup(s) failed because MusicBrainz could not be reached; run again to retry them.`);
  }

  const top = (label: string, field: ChangedField, render: (change: TidyChange) => string) => {
    const tally = new Map<string, number>();
    for (const change of plan.changes) {
      if (!change.fields.includes(field)) continue;
      const line = render(change);
      tally.set(line, (tally.get(line) ?? 0) + 1);
    }
    if (tally.size === 0) return;
    log.blank();
    log.info(`${label} (most frequent):`);
    for (const [line, count] of [...tally].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
      log.info(`  ${formatLocaleNumber(count).padStart(6)} × ${line}`);
    }
  };
  top('Artist names', 'artists', (c) => `${artistLabel(c.before)}  →  ${artistLabel(c.after)}`);
  top('Album titles', 'releaseName', (c) => `${c.before.releaseName}  →  ${c.after.releaseName}`);
  top('Release MBIDs added', 'releaseMbId', (c) => `${artistLabel(c.after)} — ${c.after.releaseName}`);
  log.blank();
}

/** Save every planned change as JSON Lines for review; returns the path. */
export function writeTidyPlan(plan: TidyPlan, dir: string): string {
  return writePlanFile('tidy', plan.changes, dir);
}

/** An UPDATE costs two points of the repository write budget. */
const POINTS_PER_UPDATE = 2;

const RETRYABLE_ERRORS = [
  'fetch failed', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED',
  'network', 'socket hang up', 'timeout', '503', '502', '504',
];

const rkeyOf = (uri: string) => uri.split('/').pop()!;

/** Sleep for `ms`, or less if `signal` aborts. */
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve) => {
  if (signal?.aborted) return resolve();
  const done = () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', done);
    resolve();
  };
  const timer = setTimeout(done, ms);
  signal?.addEventListener('abort', done, { once: true });
});

export interface TidyApplyResult {
  updated: number;
  failed: number;
  /** Stopped by `signal` before every change was sent. */
  cancelled: boolean;
}

export interface TidyApplyOptions {
  onProgress?: (done: number, total: number) => void;
  /** Called while paused for quota, with the reason and resume time. */
  onWait?: (info: PermitWaitInfo) => void;
  /** Polled during a quota wait; return true once to end the wait and retry. */
  retryNow?: () => boolean;
  /**
   * The write limiter to use, so tidy shares the persisted quota and daily
   * budget with the other commands. Defaults to an in-memory one.
   */
  limiter?: RateLimiter;
  /**
   * Stops before the next write: a wait for the rate limit or between batches
   * ends at once. A write already sent is never aborted, so its outcome is known.
   */
  signal?: AbortSignal;
}

/**
 * Write a tidy plan back to the repository: each change replaces its record
 * with the planned `after` value under the same rkey, so plays keep their
 * identity and timestamps.
 *
 * Updates go out through `applyWrites` in batches, paced by the server's
 * rate-limit headers; a 429 waits for the window and retries the batch. Since
 * one bad record fails a whole `applyWrites` call, a failed batch is retried
 * record by record with `putRecord`, guarded by the planned CID so a record
 * edited since the plan was built is left alone.
 */
export async function applyTidyPlan(
  client: Client,
  plan: TidyPlan,
  opts: TidyApplyOptions = {},
): Promise<TidyApplyResult> {
  const { onProgress, onWait, retryNow, signal } = opts;
  const stopped = () => signal?.aborted ?? false;
  const did = client.assertDid;
  const changes = plan.changes;
  const rl = opts.limiter ?? new RateLimiter({ headroom: 0.15 });
  const pacer = new ProactiveRatePacer();
  let updated = 0;
  let failed = 0;
  const report = () => onProgress?.(updated + failed, changes.length);
  const waitForPermit = async (points: number) => {
    await rl.waitForPermit(points, stopped, onWait, retryNow);
    return !stopped();
  };
  const learn = (headers: Record<string, string>, records?: number) => {
    if (Object.keys(headers).length > 0) rl.updateFromHeaders(headers, records);
  };
  const rateLimited = (err: unknown) => {
    const headers = errorHeaders(err);
    rl.handleRateLimitHit(Object.keys(headers).length > 0 ? headers : undefined);
  };

  // The first batch is full size and teaches the limiter the server's policy;
  // after that the pacer sizes batches so the pause between them stays short
  // (it is capped at 5 minutes) while keeping below the daily write budget.
  let batchSize: number = MAX_PDS_BATCH_SIZE;
  let i = 0;
  while (i < changes.length) {
    const batch = changes.slice(i, i + batchSize);
    const points = batch.length * POINTS_PER_UPDATE;
    if (!(await waitForPermit(points))) return { updated, failed, cancelled: true };

    const writes = batch.map((change) => ({
      $type: 'com.atproto.repo.applyWrites#update' as const,
      collection: RECORD_TYPE,
      rkey: rkeyOf(change.uri),
      value: { ...change.after, $type: RECORD_TYPE },
    }));

    try {
      const response = await retryWithBackoff(
        () => applyWritesWithHeaders(client, { repo: did, writes }),
        { maxAttempts: 3, initialDelayMs: 1000, backoffMultiplier: 2, retryableErrors: RETRYABLE_ERRORS },
      );
      learn(response.headers, batch.length);
      updated += batch.length;
      i += batch.length;
      report();
    } catch (err: unknown) {
      if (isRateLimitError(err)) {
        rl.refund(points);
        rateLimited(err);
        continue;
      }
      rl.refund(points);
      for (const change of batch) {
        for (;;) {
          if (!(await waitForPermit(POINTS_PER_UPDATE))) return { updated, failed, cancelled: true };
          try {
            const response = await (client as any).xrpc(com.atproto.repo.putRecord.main, {
              body: {
                repo: did,
                collection: RECORD_TYPE,
                rkey: rkeyOf(change.uri),
                record: { ...change.after, $type: RECORD_TYPE },
                swapRecord: change.cid,
              },
            });
            learn(normalizeHeaders(response.headers), 1);
            updated++;
          } catch (recordErr: unknown) {
            if (isRateLimitError(recordErr)) {
              rl.refund(POINTS_PER_UPDATE);
              rateLimited(recordErr);
              continue;
            }
            rl.refund(POINTS_PER_UPDATE);
            failed++;
            log.debug(`Tidy update failed for ${change.uri}: ${(recordErr as Error).message}`);
          }
          break;
        }
        report();
      }
      i += batch.length;
    }

    if (i < changes.length) {
      const cap = rl.getServerCapacity();
      if (cap) {
        // An UPDATE's known cost, not one measured from headers: other apps
        // writing at the same time inflate the measurement, and the pacer
        // only applies the daily write window to a CREATE or UPDATE cost.
        const remaining = rl.getActualRemaining();
        const pacing = pacer.calculateDelay(batch.length, cap.limit, cap.windowSeconds, remaining, POINTS_PER_UPDATE);
        batchSize = pacer.calculateOptimalBatchSize(cap.limit, cap.windowSeconds, remaining, MAX_PDS_BATCH_SIZE, POINTS_PER_UPDATE);
        await sleep(pacing.delayMs, signal);
      }
    }
  }

  return { updated, failed, cancelled: false };
}
