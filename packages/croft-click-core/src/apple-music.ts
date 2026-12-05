/**
 * Apple Music CSV parsing — environment-agnostic.
 * No Node.js deps; file I/O is the caller's responsibility.
 */

import type { AppleMusicRecord, PlayRecord } from './types.js';
import type { AppleCatalogHint } from './apple-catalog.js';
import { registerAppleCatalogHint } from './apple-catalog.js';
import { RECORD_TYPE } from './config.js';
import { canonicalizeTimestamp, normalizeName, stripReleaseSuffix } from './normalize.js';

export type { AppleMusicRecord };

/**
 * The file we need out of an Apple Media Services export. Apple ships several
 * CSVs under `Apple Music Activity/`, and only this one has per-play rows with
 * timestamps; the similarly-named `Apple Music - Play History Daily Tracks.csv`
 * is daily aggregates with an entirely different set of columns.
 */
export const APPLE_MUSIC_EXPECTED_FILE = 'Apple Music Play Activity.csv';

/** The companion file that can supply the artists Play Activity no longer carries. */
export const APPLE_MUSIC_DAILY_TRACKS_FILE = 'Apple Music - Play History Daily Tracks.csv';

/**
 * Column holding the track title, oldest name first.
 *
 * Apple renamed this between export generations: pre-~2021 exports call it
 * `Content Name`, current ones `Song Name`. Accept either so a fresh export and
 * an archived one both import.
 */
const TITLE_COLUMNS = ['Content Name', 'Song Name'] as const;

/**
 * Columns that may hold an artist, best first.
 *
 * Current exports dropped the per-row `Artist Name` entirely. `Container Artist
 * Name` survives but is the artist page the user browsed from, populated only
 * occasionally, so the Daily Tracks file and catalogue enrichment remain the
 * normal recovery paths.
 */
const ARTIST_COLUMNS = ['Artist Name', 'Container Artist Name'] as const;

/** Columns that may hold the album/release title, best first. */
const ALBUM_COLUMNS = ['Album Name', 'Container Album Name'] as const;

/**
 * Thrown when a CSV parses fine but clearly isn't the Play Activity export —
 * without this the import just reports "0 records" and leaves the user guessing
 * which of Apple's many CSVs they were supposed to pick.
 */
export class AppleMusicSchemaError extends Error {
  constructor(public readonly foundColumns: string[]) {
    const preview = foundColumns.length
      ? foundColumns.slice(0, 8).map((c) => `"${c}"`).join(', ') +
        (foundColumns.length > 8 ? `, …(${foundColumns.length} columns total)` : '')
      : '(none)';

    super(
      `This CSV has no track-title column (${TITLE_COLUMNS.map((c) => `"${c}"`).join(' or ')}), ` +
        `so it isn't an Apple Music play history export. ` +
        `Found instead: ${preview}. ` +
        `Upload "${APPLE_MUSIC_EXPECTED_FILE}" from Apple_Media_Services/Apple Music Activity/ ` +
        `— the large one with one row per play.`
    );
    this.name = 'AppleMusicSchemaError';
  }
}

/** Read a column by trying each candidate name in order. */
function firstNonEmpty(r: AppleMusicRecord, columns: readonly string[]): string | undefined {
  for (const c of columns) {
    const v = (r as unknown as Record<string, string | undefined>)[c];
    if (v && v.trim()) return v.trim();
  }
  return undefined;
}

/** The track title for a row, under whichever column name this export uses. */
export function appleMusicTrackName(r: AppleMusicRecord): string | undefined {
  return firstNonEmpty(r, TITLE_COLUMNS);
}

/**
 * Normalises a title for cross-file matching: case, whitespace, and the
 * `- Single`/`- EP` suffixes Apple appends inconsistently between files.
 */
function titleKey(title: string): string {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s*\([^)]*\)$/g, '')
    .replace(/\s*-\s*(single|ep)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Build a title → artist lookup from `Apple Music - Play History Daily Tracks.csv`.
 *
 * The files share no stable join key, so title matching is necessarily a
 * fallback. Only titles that map to exactly one artist are accepted; an
 * ambiguous title is deliberately left for catalogue enrichment instead of
 * silently assigning the first artist encountered.
 */
export function parseDailyTracksArtistMap(rows: Array<Record<string, string>>): Map<string, string> {
  const candidates = new Map<string, Set<string>>();

  for (const row of rows) {
    let description = row['Track Description']?.trim();
    if (!description) {
      // Try Track Play History format
      description = row['Track Name']?.trim() || row['track name']?.trim();
    }
    if (!description) {
      // Fallback: look in first value
      const values = Object.values(row);
      for (const v of values) {
        if (typeof v === 'string' && v.includes(' - ')) {
          description = v.trim();
          break;
        }
      }
    }
    if (!description) continue;

    const sep = description.indexOf(' - ');
    if (sep <= 0) continue;

    const artist = description.slice(0, sep).trim();
    const title = description.slice(sep + 3).trim();
    if (!artist || !title) continue;

    const key = titleKey(title);
    const artists = candidates.get(key) ?? new Set<string>();
    artists.add(artist);
    candidates.set(key, artists);
    // Also try with trailing parentheticals stripped
    const key2 = title.replace(/\s*\([^)]*\)$/g, '').trim();
    if (key2 && key2 !== title) {
      const k2 = titleKey(key2);
      if (k2 !== key) {
        const a2 = candidates.get(k2) ?? new Set<string>();
        a2.add(artist);
        candidates.set(k2, a2);
      }
    }
  }

  const map = new Map<string, string>();
  for (const [key, artists] of candidates) {
    if (artists.size === 1) map.set(key, artists.values().next().value!);
  }
  return map;
}

/**
 * Build source-only hints used to validate an Apple catalogue search result.
 * These hints never become part of the published ATProto record.
 */
export function appleCatalogHintFromAppleMusicRecord(r: AppleMusicRecord): AppleCatalogHint {
  const rawDuration = r['Media Duration In Milliseconds'] || r['Play Duration Milliseconds'];
  const duration = rawDuration ? Number(rawDuration) : NaN;
  const country = r['ISO Country']?.trim().toUpperCase();

  return {
    ...(Number.isFinite(duration) && duration > 0 ? { durationMs: duration } : {}),
    ...(country && /^[A-Z]{2}$/.test(country) ? { country } : {}),
  };
}

/** Current exports contain zero-duration radio/metadata rows alongside tracks. */
function isNonTrackMetadataRow(r: AppleMusicRecord): boolean {
  const itemType = r['Item Type']?.trim();
  const duration = Number(r['Media Duration In Milliseconds']);
  return Boolean(itemType && itemType !== 'ITUNES_STORE_CONTENT' && Number.isFinite(duration) && duration === 0);
}

/**
 * Filter raw Apple Music records, keeping only actual played tracks.
 *
 * Artist is deliberately not required here — current exports don't carry one,
 * and it is recovered later. Zero-duration radio/metadata events are excluded;
 * otherwise they can masquerade as song rows simply because Apple populated
 * `Song Name` on the event.
 */
export function parseAppleMusicCsvContent(records: AppleMusicRecord[]): AppleMusicRecord[] {
  if (records.length > 0) {
    const columns = Object.keys(records[0] as unknown as Record<string, unknown>);
    const normalised = new Set(columns.map((c) => c.replace(/^﻿/, '').trim()));
    if (!TITLE_COLUMNS.some((c) => normalised.has(c))) {
      throw new AppleMusicSchemaError(columns);
    }
  }

  return records.filter(
    (r) =>
      appleMusicTrackName(r) &&
      (r['Event End Timestamp'] || r['Event Start Timestamp']) &&
      !isNonTrackMetadataRow(r)
  );
}

/**
 * Play Activity event types that are not playback segments. `PLAY_START` marks
 * the moment playback began (no end, zero duration) and is always followed by
 * a `PLAY_END` for the same segment; `LYRIC_DISPLAY` logs the lyrics view.
 */
const NON_PLAYBACK_EVENT_TYPES = new Set(['PLAY_START', 'LYRIC_DISPLAY']);

/** Last.fm's scrobble rule: half the track or four minutes, whichever is less. */
const SCROBBLE_MAX_THRESHOLD_MS = 240_000;
/** Played-time threshold when the track length is unknown. */
const SCROBBLE_UNKNOWN_LENGTH_THRESHOLD_MS = 30_000;
/** A segment resuming the same track mid-way within this gap continues the listen. */
export const APPLE_RESUME_GAP_MS = 60 * 60 * 1000;

export interface ApplePlayCollapseOptions {
  /** Drop listens below Last.fm's scrobble threshold (default true). */
  scrobbleRule?: boolean;
  /** Longest pause that still counts as the same listen (default 1 hour). */
  resumeGapMs?: number;
}

export interface ApplePlayCollapseResult {
  /** One row per listen, with segment play durations summed. */
  records: AppleMusicRecord[];
  /** `PLAY_START` / `LYRIC_DISPLAY` rows that were not playback segments. */
  nonPlaybackEvents: number;
  /** Segments folded into an earlier segment of the same listen. */
  mergedSegments: number;
  /** Listens dropped for being played too briefly to count as a scrobble. */
  partialPlays: number;
}

function millis(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Apple timestamps come as ISO 8601 or space-separated, with or without a zone. */
function appleTimestamp(raw: string): string {
  let value = raw;
  if (!value.includes('T')) value = value.replace(' ', 'T');
  if (!value.endsWith('Z') && !value.includes('+')) value += 'Z';
  return value;
}

function appleEpoch(raw: string | undefined): number {
  return raw ? Date.parse(appleTimestamp(raw)) : NaN;
}

/**
 * Turn Play Activity's playback segments into one row per listen.
 *
 * Apple logs every pause, scrub and resume as its own row, plus separate
 * play-start and lyrics events, so a single listen can span a dozen rows.
 * Consecutive segments of the same track on the same device are merged when
 * the later one resumes mid-track (start position > 0); a segment starting from
 * 0 is a new listen. With `scrobbleRule` (the default) a listen counts only
 * once it was played for half its length or four minutes, matching Last.fm.
 * Rows without a play duration (older exports) are always kept.
 */
export function collapseAppleMusicPlays(
  records: AppleMusicRecord[],
  opts: ApplePlayCollapseOptions = {},
): ApplePlayCollapseResult {
  const scrobbleRule = opts.scrobbleRule ?? true;
  const resumeGapMs = opts.resumeGapMs ?? APPLE_RESUME_GAP_MS;

  let nonPlaybackEvents = 0;
  const segments: Array<{ row: AppleMusicRecord; index: number; start: number; end: number }> = [];
  for (const [index, row] of records.entries()) {
    if (NON_PLAYBACK_EVENT_TYPES.has(row['Event Type']?.trim().toUpperCase() ?? '')) {
      nonPlaybackEvents++;
      continue;
    }
    const start = appleEpoch(row['Event Start Timestamp'] || row['Event End Timestamp']);
    const end = appleEpoch(row['Event End Timestamp'] || row['Event Start Timestamp']);
    segments.push({ row, index, start, end });
  }
  segments.sort((a, b) => (a.start - b.start) || (a.index - b.index));

  type Listen = { rows: AppleMusicRecord[]; identity: string; end: number };
  const listens: Listen[] = [];
  const lastOnDevice = new Map<string, Listen>();
  let mergedSegments = 0;

  for (const { row, start, end } of segments) {
    const device = row['Device Identifier']?.trim() ?? '';
    const identity = `${titleKey(appleMusicTrackName(row) ?? '')}|${firstNonEmpty(row, ALBUM_COLUMNS) ?? ''}`;
    const startPosition = millis(row['Start Position In Milliseconds']);
    const previous = lastOnDevice.get(device);

    if (
      previous &&
      previous.identity === identity &&
      startPosition !== undefined &&
      startPosition > 0 &&
      start - previous.end <= resumeGapMs
    ) {
      previous.rows.push(row);
      if (!(previous.end >= end)) previous.end = end;
      mergedSegments++;
      continue;
    }

    const listen: Listen = { rows: [row], identity, end };
    listens.push(listen);
    lastOnDevice.set(device, listen);
  }

  let partialPlays = 0;
  const out: AppleMusicRecord[] = [];
  for (const { rows } of listens) {
    const first = rows[0]!;
    const last = rows[rows.length - 1]!;
    const durations = rows.map((r) => millis(r['Play Duration Milliseconds']));
    const played = durations.every((d) => d !== undefined)
      ? durations.reduce<number>((sum, d) => sum + d!, 0)
      : undefined;

    if (scrobbleRule && played !== undefined) {
      const length = Math.max(0, ...rows.map((r) => millis(r['Media Duration In Milliseconds']) ?? 0));
      const threshold = length > 0
        ? Math.min(length / 2, SCROBBLE_MAX_THRESHOLD_MS)
        : SCROBBLE_UNKNOWN_LENGTH_THRESHOLD_MS;
      if (played < threshold) {
        partialPlays++;
        continue;
      }
    }

    if (rows.length === 1) {
      out.push(first);
      continue;
    }
    out.push({
      ...first,
      'Event End Timestamp': last['Event End Timestamp'] || first['Event End Timestamp'],
      'End Position In Milliseconds': last['End Position In Milliseconds'],
      'End Reason Type': last['End Reason Type'],
      ...(played !== undefined ? { 'Play Duration Milliseconds': String(played) } : {}),
    });
  }

  return { records: out, nonPlaybackEvents, mergedSegments, partialPlays };
}

/**
 * Convert an Apple Music record to an ATProto play record.
 *
 * @param clientAgent  The `submissionClientAgent` string for this runtime.
 */
export function convertAppleMusicToPlayRecord(
  r: AppleMusicRecord,
  clientAgent: string,
  artistLookup?: Map<string, string>
): PlayRecord | null {
  const trackName = appleMusicTrackName(r);
  if (!trackName) return null;

  const artistName = firstNonEmpty(r, ARTIST_COLUMNS) ?? artistLookup?.get(titleKey(trackName));
  const artists: PlayRecord['artists'] | undefined = artistName ? [{ artistName: normalizeName(artistName) }] : undefined;
  const releaseName = firstNonEmpty(r, ALBUM_COLUMNS);

  // Canonicalise the timestamp exactly like every other source (Bug 1): normalise
  // Apple's space-separated forms to ISO 8601 and force UTC before collapsing to
  // a single byte-identical timestamp shape.
  const rawTime = r['Event End Timestamp'] || r['Event Start Timestamp'] || new Date().toISOString();
  const playedTime = canonicalizeTimestamp(appleTimestamp(rawTime));

  // `Media Duration In Milliseconds` is the true track length (not the portion
  // actually played), so it is a faithful source for the lexicon `duration`
  // field (Bug 3).
  const durationMs = Number(r['Media Duration In Milliseconds']);
  const duration = Number.isFinite(durationMs) && durationMs > 0
    ? Math.round(durationMs / 1000)
    : undefined;

  const record: PlayRecord = {
    $type: RECORD_TYPE,
    trackName: normalizeName(trackName),
    playedTime,
    submissionClientAgent: clientAgent,
    musicServiceUri: 'https://music.apple.com/',
    ...(duration ? { duration } : {}),
  };

  if (artists) record.artists = artists;
  if (releaseName) record.releaseName = stripReleaseSuffix(normalizeName(releaseName));

  registerAppleCatalogHint(record, appleCatalogHintFromAppleMusicRecord(r));
  return record;
}
