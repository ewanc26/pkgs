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
 * - album-fill:  give plays with no album one: the album most other plays of
 *            the same recording (or artist and title) have, else the album
 *            MusicBrainz lists the recording on, preferring an official
 *            album over an EP or single, and never a compilation if it can.
 * - album-context: move plays heard in the middle of an album, but saved
 *            with the single or another release of the song, onto that album.
 * - album-names: retitle albums to MusicBrainz's title for their release MBID
 *            ("Лiрика" with a Latin "i" → "Лірика"), so one album isn't split
 *            across spellings. Only spellings of the same title are changed.
 * - play-start: move Spotify plays from the time they ended (what Spotify
 *            exports as `ts`) to the time they started, `ms_played` earlier.
 *            Needs the Spotify export, since `ms_played` isn't kept in Teal.
 *            Opt-in: it is not in the default fields.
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
  canonicalizeReleaseTitles,
  MusicBrainzReleaseResolver,
  type MusicBrainzRecordingReleases,
  canonicalizeTimestamp,
  normalizeString,
  releaseTitleSkeleton,
  type RecordingReleasesEvent,
  type ReleaseTitleEvent,
  type RecordingLookupClient,
  type RecordingLookupEvent,
  type SpotifyRecord,
  spotifyPlayStart,
  stripReleaseSuffix,
} from '@ewanc26/croft-click-core';
import type { PlayRecord } from '../types.js';
import { log } from '../utils/logger.js';
import { formatLocaleNumber } from '../utils/platform.js';
import { writePlanFile } from './plan-file.js';
import * as fs from 'node:fs';
import * as readline from 'node:readline';

export const TIDY_FIELDS = ['artists', 'albums', 'mbids', 'album-fill', 'album-context', 'album-names', 'play-start'] as const;
export type TidyField = (typeof TIDY_FIELDS)[number];

/** Fields tidy runs unless told otherwise. play-start is opt-in: it needs a Spotify export. */
const DEFAULT_TIDY_FIELDS = TIDY_FIELDS.filter((field) => field !== 'play-start');

type ChangedField = 'artists' | 'releaseName' | 'recordingMbId' | 'releaseMbId' | 'playedTime';

/** The service a Spotify import stamps on each play (`musicServiceUri`). */
export const SPOTIFY_SERVICE_URI = 'https://open.spotify.com/';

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
  /** Plays given an album by other plays of the same track. */
  albumsFilledFromPlays: number;
  /** Plays given an album by MusicBrainz. */
  albumsFilledFromMusicBrainz: number;
  /** Plays moved onto the album their listening session was playing. */
  albumsFixedFromSessions: number;
  /** Plays retitled to MusicBrainz's album title. */
  albumTitlesRenamed: number;
  /** Present when play-start ran with a Spotify export. */
  playStarts?: PlayStartSummary;
  unavailable: number;
}

/** What the play-start step found, beyond the changes it planned. */
export interface PlayStartSummary {
  /** Spotify plays moved to their start time. */
  restored: number;
  /** Spotify plays whose export rows give more than one start for them. */
  ambiguous: number;
  /** Spotify plays with no export row at their stored time (other exports, or nothing to match). */
  unmatched: number;
  /**
   * Spotify plays probably already moved: an export row starts at their stored
   * time. Not proof, since the play's own row may be missing from the export.
   */
  alreadyRestored: number;
}

export interface TidyOptions {
  fields: ReadonlySet<TidyField>;
  /**
   * The rows of a Spotify extended streaming history export, for play-start.
   * `ms_played` is only in the export, so this is needed for that field.
   */
  playStarts?: SpotifyRecord[];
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
  releaseResolver?: MusicBrainzReleaseResolver;
  recordingReleases?: MusicBrainzRecordingReleases;
  /**
   * Ctrl+C: stops the recording lookups. The MusicBrainz resolvers take the
   * same signal in their constructors.
   */
  signal?: AbortSignal;
  /** Each MusicBrainz step: artists, recordings, then release titles. */
  onEvent?: (event: ArtistLookupEvent | RecordingLookupEvent | ReleaseTitleEvent | RecordingReleasesEvent) => void;
}

/** Parse `--tidy-fields artists,albums` (default: every field). */
export function parseTidyFields(value: string | undefined): Set<TidyField> {
  if (!value?.trim()) return new Set(DEFAULT_TIDY_FIELDS);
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

/** Spellings of one album title compare equal: case, punctuation, suffixes and look-alike letters aside. */
const releaseTitleKey = (name: string | undefined) => releaseTitleSkeleton(name ?? '');

function changedFields(before: PlayRecord, after: PlayRecord): ChangedField[] {
  const fields: ChangedField[] = [];
  if (JSON.stringify(before.artists ?? []) !== JSON.stringify(after.artists ?? [])) fields.push('artists');
  if (before.releaseName !== after.releaseName) fields.push('releaseName');
  if (before.recordingMbId !== after.recordingMbId) fields.push('recordingMbId');
  if (before.releaseMbId !== after.releaseMbId) fields.push('releaseMbId');
  if (before.playedTime !== after.playedTime) fields.push('playedTime');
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

const trackKey = (value: PlayRecord) =>
  JSON.stringify([normalizeString(value.artists?.[0]?.artistName ?? ''), normalizeString(value.trackName)]);

/** Album names scrobblers write when they don't know the album. */
const PLACEHOLDER_ALBUMS = new Set(['<unknown>', '[unknown]', 'unknown album']);
const hasAlbum = (value: PlayRecord) =>
  Boolean(value.releaseName) && !PLACEHOLDER_ALBUMS.has(value.releaseName!.trim().toLowerCase());

/** Plays further apart than this aren't one listening session. */
const SESSION_GAP_MS = 30 * 60_000;

/**
 * Give plays with no album (or a placeholder like "<Unknown>") an album.
 *
 * First from context: when the plays of the same artist right before and
 * after it come from one album, and other plays show this track on that
 * album, it is that album: someone playing an album through hears it from
 * that album, not from the single or compilation it was also released on.
 *
 * Otherwise the album most other plays of the same track have: plays of the
 * same recording MBID first, else of the same artist and title. The album
 * must account for more than half of those plays, so a song heard both as a
 * single and on its album isn't guessed at. Its most common spelling is
 * taken, with a release MBID when any play has one.
 */
export function fillAlbumsFromPlays(values: PlayRecord[]): { records: PlayRecord[]; filled: number } {
  const index = albumIndex(values);
  const session = sessionContext(values);
  let filled = 0;
  const records = values.map((value, i) => {
    if (hasAlbum(value)) return value;
    const albums = index.albumsOf(value);
    const around = albums && session.albumAround(i);
    const album = around && albums.has(around.key) ? spellingOf(albums.get(around.key)!) : albums && index.majority(albums);
    if (!album) return value;
    filled++;
    return withAlbum(value, album);
  });
  return { records, filled };
}

/**
 * Put plays heard in the middle of an album back on that album: when the
 * same artist's plays right before and after it (within half an hour) all
 * come from album A, the play has another album, and the track is on A
 * (other plays show it there, or MusicBrainz lists its recording on A), it
 * takes A's title and release MBID from those neighbours. A song released as
 * a single and then on its album otherwise lands on the single.
 */
export async function fixAlbumsFromSessions(
  values: PlayRecord[],
  recordingReleases?: MusicBrainzRecordingReleases,
  onEvent?: (event: RecordingReleasesEvent) => void,
): Promise<{ records: PlayRecord[]; fixed: number; unavailable: number }> {
  const index = albumIndex(values);
  const session = sessionContext(values);
  // Only plays the album surrounds on both sides move: where two albums meet,
  // each side would otherwise be pulled onto the other. A play that names its
  // recording is only matched to plays of that recording, so a remix isn't
  // taken for the original.
  const candidates = new Map<number, { neighbour: PlayRecord; askMusicBrainz: boolean }>();
  const needMusicBrainz = new Set<string>();
  values.forEach((value, i) => {
    if (!hasAlbum(value)) return;
    // The same song on repeat says nothing about which album was playing.
    const around = session.albumAround(i, { otherTracks: true });
    const own = releaseTitleKey(value.releaseName);
    // "The Black Parade" and "The Black Parade (Deluxe Edition)" are one album.
    if (!around || own.startsWith(around.key) || around.key.startsWith(own)) return;
    if (around.sides < 2) return;
    const known = index.albumsOf(value, { strict: true })?.has(around.key) ?? false;
    const askMusicBrainz = !known && Boolean(value.recordingMbId);
    if (!known && !askMusicBrainz) return;
    candidates.set(i, { neighbour: around.neighbour, askMusicBrainz });
    if (askMusicBrainz) needMusicBrainz.add(value.recordingMbId!);
  });

  const unavailableBefore = recordingReleases?.unavailableCount ?? 0;
  if (recordingReleases && needMusicBrainz.size > 0) await recordingReleases.prefetch(needMusicBrainz, onEvent);

  let fixed = 0;
  const records = values.map((value, i) => {
    const candidate = candidates.get(i);
    if (!candidate) return value;
    const { neighbour } = candidate;
    const key = releaseTitleKey(neighbour.releaseName);
    const onAlbum = (recordingReleases?.releases(value.recordingMbId) ?? [])
      .filter((release) => releaseTitleKey(release.title) === key);
    if (candidate.askMusicBrainz && onAlbum.length === 0) return value;
    // The neighbours' release when the recording is on it (or MusicBrainz
    // wasn't asked), else the release MusicBrainz lists it on.
    const releaseMbId = !onAlbum.length || onAlbum.some((release) => release.releaseMbId === neighbour.releaseMbId)
      ? neighbour.releaseMbId
      : onAlbum[0]!.releaseMbId;
    fixed++;
    return withAlbum(value, releaseMbId
      ? { releaseName: neighbour.releaseName!, releaseMbId }
      : { releaseName: neighbour.releaseName! });
  });
  return { records, fixed, unavailable: (recordingReleases?.unavailableCount ?? 0) - unavailableBefore };
}

type Album = { releaseName: string; releaseMbId?: string };
/** Title key → spelling ([name, MBID] as JSON) → plays. */
type AlbumTally = Map<string, Map<string, number>>;

function withAlbum(value: PlayRecord, album: Album): PlayRecord {
  const next = { ...value, ...album };
  if (!album.releaseMbId) delete next.releaseMbId;
  return next;
}

/** The most played spelling of an album, a release MBID breaking ties; MBID borrowed from another spelling if needed. */
function spellingOf(spellingCounts: Map<string, number>): Album {
  const spellings = [...spellingCounts].map(([key, count]) => {
    const [releaseName, releaseMbId] = JSON.parse(key) as [string, string];
    return { releaseName, releaseMbId, count };
  });
  spellings.sort((a, b) => b.count - a.count || Number(Boolean(b.releaseMbId)) - Number(Boolean(a.releaseMbId)));
  const top = spellings[0]!;
  const releaseMbId = top.releaseMbId || spellings.find((s) => s.releaseMbId)?.releaseMbId;
  return releaseMbId ? { releaseName: top.releaseName, releaseMbId } : { releaseName: top.releaseName };
}

/** Which albums each track was heard on, by recording MBID and by artist + title. */
function albumIndex(values: PlayRecord[]) {
  const tally = (map: Map<string, AlbumTally>, key: string, album: Album) => {
    const albums = map.get(key) ?? new Map<string, Map<string, number>>();
    map.set(key, albums);
    const titleKey = releaseTitleKey(album.releaseName);
    const spellings = albums.get(titleKey) ?? new Map<string, number>();
    albums.set(titleKey, spellings);
    const spelling = JSON.stringify([album.releaseName, album.releaseMbId ?? '']);
    spellings.set(spelling, (spellings.get(spelling) ?? 0) + 1);
  };
  const byRecording = new Map<string, AlbumTally>();
  const byTrack = new Map<string, AlbumTally>();
  for (const value of values) {
    if (!hasAlbum(value)) continue;
    const album = { releaseName: value.releaseName!, releaseMbId: value.releaseMbId };
    if (value.recordingMbId) tally(byRecording, value.recordingMbId, album);
    if (value.artists?.length) tally(byTrack, trackKey(value), album);
  }
  const chosen = new Map<AlbumTally, Album | null>();
  return {
    /** With `strict`, a play that names its recording looks only at plays of that recording. */
    albumsOf: (value: PlayRecord, opts: { strict?: boolean } = {}): AlbumTally | undefined =>
      value.recordingMbId && (opts.strict || byRecording.has(value.recordingMbId))
        ? byRecording.get(value.recordingMbId)
        : value.artists?.length ? byTrack.get(trackKey(value)) : undefined,
    /** The album with more than half of the plays, if there is one. */
    majority(albums: AlbumTally): Album | null {
      if (chosen.has(albums)) return chosen.get(albums)!;
      const totals = [...albums.values()].map((spellings) => [...spellings.values()].reduce((a, b) => a + b, 0));
      const all = totals.reduce((a, b) => a + b, 0);
      const best = totals.indexOf(Math.max(...totals));
      const album = totals[best]! * 2 > all ? spellingOf([...albums.values()][best]!) : null;
      chosen.set(albums, album);
      return album;
    },
  };
}

/** Each play's neighbours in time, for telling which album a session was playing. */
function sessionContext(values: PlayRecord[]) {
  const time = (value: PlayRecord) => Date.parse(value.playedTime) || 0;
  const order = values.map((_, i) => i).sort((a, b) => time(values[a]!) - time(values[b]!));
  const position = new Map(order.map((index, pos) => [index, pos]));
  const artistOf = (value: PlayRecord) => normalizeString(value.artists?.[0]?.artistName ?? '');
  return {
    /**
     * The album of the same artist's plays right before and after this one,
     * with the nearer of them. One side is enough, but when both are there
     * they must agree; `sides` says how many were found, so a caller can ask
     * for both, as {@link fixAlbumsFromSessions} does.
     */
    albumAround(index: number, opts: { otherTracks?: boolean } = {}): { key: string; neighbour: PlayRecord; sides: number } | undefined {
      const value = values[index]!;
      const artist = artistOf(value);
      if (!artist) return undefined;
      const pos = position.get(index)!;
      const found: PlayRecord[] = [];
      for (const step of [-1, 1]) {
        const neighbour = values[order[pos + step]!];
        if (!neighbour || Math.abs(time(neighbour) - time(value)) > SESSION_GAP_MS) continue;
        if (artistOf(neighbour) !== artist || !hasAlbum(neighbour)) continue;
        if (opts.otherTracks && normalizeString(neighbour.trackName) === normalizeString(value.trackName)) continue;
        found.push(neighbour);
      }
      if (!found.length) return undefined;
      const key = releaseTitleKey(found[0]!.releaseName);
      if (!found.every((neighbour) => releaseTitleKey(neighbour.releaseName) === key)) return undefined;
      const nearest = found.reduce((a, b) =>
        Math.abs(time(a) - time(value)) <= Math.abs(time(b) - time(value)) ? a : b);
      return { key, neighbour: nearest, sides: found.length };
    },
  };
}

/**
 * Move Spotify plays from their end time to their start time
 * ({@link spotifyPlayStart}), using only the export and the stored times. The
 * record's rkey plays no part, so the order plays were published in doesn't matter.
 *
 * A play is still at its end if an export row ends at its stored time, and
 * probably already moved if an export row starts there. Anything else is left alone:
 * - both, or export rows that give different starts: ambiguous;
 * - neither: not in this export;
 * - a zero-length play, which starts when it ends: nothing to move.
 * Checking for "probably already moved" first means a rerun can't move a play twice.
 */
export function restorePlayStarts(
  records: TidyRecord[],
  exportRows: SpotifyRecord[],
): { values: PlayRecord[]; summary: PlayStartSummary } {
  const byEnd = new Map<string, SpotifyRecord[]>();
  const byStart = new Map<string, SpotifyRecord[]>();
  const add = (index: Map<string, SpotifyRecord[]>, key: string, row: SpotifyRecord) => {
    const group = index.get(key);
    if (group) group.push(row);
    else index.set(key, [row]);
  };
  for (const row of exportRows) {
    if (!row.master_metadata_track_name) continue;
    const track = normalizeString(row.master_metadata_track_name);
    add(byEnd, `${canonicalizeTimestamp(row.ts)}|${track}`, row);
    add(byStart, `${spotifyPlayStart(row.ts, row.ms_played)}|${track}`, row);
  }

  const summary: PlayStartSummary = { restored: 0, ambiguous: 0, unmatched: 0, alreadyRestored: 0 };
  const values = records.map(({ value }) => {
    if (value.musicServiceUri !== SPOTIFY_SERVICE_URI) return value;
    const stored = canonicalizeTimestamp(value.playedTime);
    const key = `${stored}|${normalizeString(value.trackName)}`;
    const atEnd = byEnd.get(key) ?? [];
    const atStart = byStart.get(key) ?? [];

    const starts = new Set(atEnd.map((row) => spotifyPlayStart(row.ts, row.ms_played)));
    if (starts.size === 1 && starts.has(stored)) return value;

    if (atStart.length > 0) {
      if (atEnd.length > 0) summary.ambiguous++;
      else summary.alreadyRestored++;
      return value;
    }
    if (atEnd.length === 0) {
      summary.unmatched++;
      return value;
    }
    if (starts.size > 1) {
      summary.ambiguous++;
      return value;
    }
    summary.restored++;
    return { ...value, playedTime: [...starts][0]! };
  });
  return { values, summary };
}

/**
 * How many Spotify plays in `records` are still at their end time, by the same
 * rule the repair uses. A Spotify import calls this before publishing: a
 * re-import would publish such plays a second time.
 */
export function spotifyPlaysStillAtEnd(records: TidyRecord[], exportRows: SpotifyRecord[]): number {
  return restorePlayStarts(records, exportRows).summary.restored;
}

/** Work out every change tidy would make, without writing anything. */
export async function buildTidyPlan(records: TidyRecord[], opts: TidyOptions): Promise<TidyPlan> {
  let values = records.map((record) => record.value);
  let playStarts: PlayStartSummary | undefined;
  // First, so the album steps that group plays by time see the corrected start times.
  if (opts.fields.has('play-start') && opts.playStarts) {
    const result = restorePlayStarts(records, opts.playStarts);
    values = result.values;
    playStarts = result.summary;
  }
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

  let albumsFilledFromPlays = 0;
  if (opts.fields.has('album-fill')) {
    const result = fillAlbumsFromPlays(values);
    values = result.records;
    albumsFilledFromPlays = result.filled;
  }

  let albumsFixedFromSessions = 0;
  if (opts.fields.has('album-context')) {
    const result = await fixAlbumsFromSessions(values, opts.recordingReleases, opts.onEvent);
    values = result.records;
    albumsFixedFromSessions = result.fixed;
    unavailable += result.unavailable;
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
  let albumsFilledFromMusicBrainz = 0;
  const addIds = opts.fields.has('mbids');
  const fillAlbums = opts.fields.has('album-fill');
  if ((addIds || fillAlbums) && opts.recordingClient) {
    const client = opts.recordingClient;
    const unavailableBefore = client.unavailableCount;
    const queryKey = (value: PlayRecord) =>
      JSON.stringify([value.artists?.[0]?.artistName ?? '', value.trackName, hasAlbum(value) ? value.releaseName : '']);
    const needing = values.filter((value) => value.artists?.length && (
      (addIds && (!value.recordingMbId || (value.releaseName && !value.releaseMbId))) ||
      (fillAlbums && !hasAlbum(value))));
    const queries = new Map<string, PlayRecord>();
    for (const value of needing) queries.set(queryKey(value), value);
    recordingQueries = queries.size;
    const toQuery = (value: PlayRecord) => ({
      track: value.trackName,
      artist: value.artists?.[0]?.artistName,
      release: hasAlbum(value) ? value.releaseName : undefined,
      isrc: value.isrc,
    });
    await client.prefetch([...queries.values()].map(toQuery), opts.onEvent, opts.signal);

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
      opts.signal?.throwIfAborted();
      const match = await client.lookup(toQuery(value), opts.signal);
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
      // A play that names its recording only takes an album from that recording.
      if (
        fillAlbums && !hasAlbum(next) && match.releaseName &&
        (!value.recordingMbId || value.recordingMbId === match.recordingMbId)
      ) {
        next.releaseName = match.releaseName;
        if (match.releaseMbId) next.releaseMbId = match.releaseMbId;
        albumsFilledFromMusicBrainz++;
      }
      if (addIds && !next.recordingMbId && match.recordingMbId) next.recordingMbId = match.recordingMbId;
      if (
        addIds &&
        next.releaseName && !next.releaseMbId && match.releaseMbId &&
        releaseTitleKey(match.releaseName) === releaseTitleKey(next.releaseName)
      ) {
        next.releaseMbId = match.releaseMbId;
      }
      return changedFields(value, next).length ? next : value;
    });
  }

  let albumTitlesRenamed = 0;
  if (opts.fields.has('album-names') && opts.releaseResolver) {
    const result = await canonicalizeReleaseTitles(values, opts.releaseResolver, opts.onEvent);
    values = result.records;
    albumTitlesRenamed = result.renamed;
    unavailable += result.unavailable;
  }

  const counts: Record<ChangedField, number> = { artists: 0, releaseName: 0, recordingMbId: 0, releaseMbId: 0, playedTime: 0 };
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
    albumsFilledFromPlays,
    albumsFilledFromMusicBrainz,
    albumsFixedFromSessions,
    albumTitlesRenamed,
    playStarts,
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
  log.info(`  album titles:        ${formatLocaleNumber(plan.counts.releaseName)}`);
  if (plan.albumsFilledFromPlays || plan.albumsFilledFromMusicBrainz) {
    log.info(`    missing albums filled from other plays: ${formatLocaleNumber(plan.albumsFilledFromPlays)}`);
    log.info(`    missing albums filled from MusicBrainz: ${formatLocaleNumber(plan.albumsFilledFromMusicBrainz)}`);
  }
  if (plan.albumsFixedFromSessions) {
    log.info(`    moved onto the album being played:      ${formatLocaleNumber(plan.albumsFixedFromSessions)}`);
  }
  if (plan.albumTitlesRenamed) {
    log.info(`    retitled to MusicBrainz's spelling:     ${formatLocaleNumber(plan.albumTitlesRenamed)}`);
  }
  log.info(`  recording MBIDs:     ${formatLocaleNumber(plan.counts.recordingMbId)}`);
  log.info(`  release MBIDs (art): ${formatLocaleNumber(plan.counts.releaseMbId)}`);
  if (plan.playStarts) {
    const ps = plan.playStarts;
    log.info(`  play start times:    ${formatLocaleNumber(plan.counts.playedTime)}`);
    if (ps.alreadyRestored > 0) log.info(`    probably already moved to their start (left alone): ${formatLocaleNumber(ps.alreadyRestored)}`);
    if (ps.unmatched > 0) log.info(`    Spotify plays not in this export (left alone): ${formatLocaleNumber(ps.unmatched)}`);
    if (ps.ambiguous > 0) log.warn(`    ${formatLocaleNumber(ps.ambiguous)} play(s) match export rows that disagree, or match both an end and a start (left alone)`);
  }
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
  top('Album titles', 'releaseName', (c) =>
    `${artistLabel(c.after)} — ${c.before.releaseName ?? '(no album)'}  →  ${c.after.releaseName}`);
  top('Release MBIDs added', 'releaseMbId', (c) => `${artistLabel(c.after)} — ${c.after.releaseName}`);
  log.blank();
}

/** Save every planned change as JSON Lines for review; returns the path. */
export function writeTidyPlan(plan: TidyPlan, dir: string): string {
  return writePlanFile('tidy', plan.changes, dir);
}

/**
 * Parse one line of a plan file, as writeTidyPlan wrote it. Refuses a line
 * for another account or collection: applying writes by rkey to the signed-in
 * repository, so a foreign plan would overwrite unrelated records.
 */
export function parseTidyChange(line: string, did: string, lineNo: number): TidyChange {
  const bad = (why: string) => new Error(`Plan file line ${lineNo}: ${why}. Is this a tidy plan file?`);
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    throw bad('not JSON');
  }
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw bad('not a plan entry');
  const { uri, cid, before, after, fields } = entry as Record<string, unknown>;
  if (typeof uri !== 'string' || typeof cid !== 'string') throw bad('missing uri or cid');
  if (!before || typeof before !== 'object' || !after || typeof after !== 'object') throw bad('missing before or after');
  if (!Array.isArray(fields) || !fields.every((f) => typeof f === 'string')) throw bad('missing fields');
  // at://<did>/<collection>/<rkey>
  const parts = uri.split('/');
  if (parts.length !== 5 || parts[0] !== 'at:' || parts[1] !== '' || !parts[4]) throw bad(`malformed uri ${uri}`);
  if (parts[2] !== did) throw new Error(`Plan file line ${lineNo} is for ${parts[2]}, not the signed-in account ${did}. Sign in as that account, or use its plan.`);
  if (parts[3] !== RECORD_TYPE) throw bad(`collection ${parts[3]} is not ${RECORD_TYPE}`);
  return { uri, cid, before: before as TidyChange['before'], after: after as TidyChange['after'], fields: fields as TidyChange['fields'] };
}

/**
 * Read a tidy plan file (JSON Lines) back into its changes, streaming it since
 * a large library's plan runs to hundreds of thousands of lines.
 */
export async function readTidyPlanFile(file: string, did: string): Promise<TidyChange[]> {
  const changes: TidyChange[] = [];
  const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let lineNo = 0;
  for await (const line of lines) {
    lineNo++;
    if (line.trim() === '') continue;
    changes.push(parseTidyChange(line, did, lineNo));
  }
  return changes;
}

/** Stable JSON for comparing record values: sorted keys, and `$type` left out. */
function comparableRecord(value: object): string {
  const { $type: _type, ...rest } = value as Record<string, unknown>;
  return JSON.stringify(rest, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

export interface PendingTidySplit {
  /** Changes to send: the record is still as the plan saw it. */
  pending: TidyChange[];
  /** The record already has the planned value (an earlier run applied it). */
  applied: number;
  /** The record was edited since the plan, so it is left alone. */
  changed: number;
  /** The record is gone from the repository, so it is left alone. */
  missing: number;
}

/**
 * Sort a saved plan against the repository as it is now. Only a record still
 * at the planned CID is written; one already holding its planned value counts
 * as applied, which makes a rerun after a stop pick up where it left off.
 */
export function splitPendingTidyChanges(
  changes: readonly TidyChange[],
  current: ReadonlyMap<string, { cid: string; value: object }>,
): PendingTidySplit {
  const split: PendingTidySplit = { pending: [], applied: 0, changed: 0, missing: 0 };
  for (const change of changes) {
    const now = current.get(change.uri);
    if (!now) {
      split.missing++;
    } else if (comparableRecord(now.value) === comparableRecord(change.after)) {
      split.applied++;
    } else if (now.cid === change.cid) {
      split.pending.push(change);
    } else {
      split.changed++;
    }
  }
  return split;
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
  plan: Pick<TidyPlan, 'changes'>,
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
