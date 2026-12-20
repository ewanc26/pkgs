/**
 * Spotify JSON parsing — environment-agnostic.
 * No Node.js deps; file I/O is the caller's responsibility.
 */

import type { SpotifyRecord, PlayRecord } from './types.js';
import { RECORD_TYPE } from './config.js';
import { canonicalizeTimestamp, normalizeName } from './normalize.js';

export type { SpotifyRecord };

export const SPOTIFY_MIN_STREAM_MS = 30_000;

/**
 * Filter raw Spotify records, keeping only music tracks that Spotify counts as streams.
 */
export function parseSpotifyJsonContent(records: SpotifyRecord[]): SpotifyRecord[] {
  return records.filter(
    (r) => r.master_metadata_track_name && r.master_metadata_album_artist_name && isSpotifyStream(r)
  );
}

/** Spotify counts a play after 30 seconds and leaves private sessions out. */
export function isSpotifyStream(r: Pick<SpotifyRecord, 'ms_played' | 'incognito_mode'>): boolean {
  return r.ms_played >= SPOTIFY_MIN_STREAM_MS && !r.incognito_mode;
}

/**
 * When a Spotify play started. Spotify's `ts` is when the play ended (its
 * "stream ended" time, in UTC), and `ms_played` is how long it lasted, so the
 * start is `ts` minus `ms_played`. A missing, non-numeric or non-positive
 * `ms_played` leaves `ts` as the start: a zero-length play starts when it ends.
 */
export function spotifyPlayStart(ts: string, msPlayed: number): string {
  const endIso = canonicalizeTimestamp(ts);
  const endMs = Date.parse(endIso);
  if (!Number.isFinite(endMs) || !Number.isFinite(msPlayed) || msPlayed <= 0) return endIso;
  return canonicalizeTimestamp(new Date(endMs - msPlayed).toISOString());
}

/**
 * Convert a Spotify record to an ATProto play record.
 *
 * @param clientAgent  The `submissionClientAgent` string for this runtime.
 */
export function convertSpotifyToPlayRecord(r: SpotifyRecord, clientAgent: string): PlayRecord | null {
  // Podcast episodes and local files come through with no track metadata; the
  // lexicon requires `trackName`, and a play with no title says nothing.
  const trackName = r.master_metadata_track_name;
  if (!trackName) return null;

  const artistName = r.master_metadata_album_artist_name;

  const record: PlayRecord = {
    $type: RECORD_TYPE,
    trackName: normalizeName(trackName),
    // Left off when unknown rather than filled with a placeholder, so
    // MusicBrainz enrichment can still see it as a gap to fill.
    ...(artistName ? { artists: [{ artistName: normalizeName(artistName) }] } : {}),
    // `playedTime` is the datetime playback began (the lexicon's definition),
    // but Spotify's `ts` is when it ended, so the start is derived from
    // `ms_played`. Canonicalised so copies of the same instant from other
    // clients collide and publish byte-identical timestamps (Bug 1).
    playedTime: spotifyPlayStart(r.ts, r.ms_played),
    submissionClientAgent: clientAgent,
    musicServiceUri: 'https://open.spotify.com/',
  };

  if (r.master_metadata_album_album_name) record.releaseName = normalizeName(r.master_metadata_album_album_name);
  if (r.spotify_track_uri) {
    const id = r.spotify_track_uri.replace('spotify:track:', '');
    record.originUri = `https://open.spotify.com/track/${id}`;
  }

  // NOTE: Spotify does NOT expose track length in the export — `ms_played` is
  // *how long the user listened*, not the duration of the track (a skipped play
  // would report a few seconds). Publishing it as `duration` would mislabel
  // short skips as short tracks, so we deliberately leave `duration` unset and
  // rely on optional MusicBrainz enrichment to fill it where available.
  // (See Bug 3.)

  return record;
}
