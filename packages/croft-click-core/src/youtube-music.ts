/**
 * YouTube Music JSON parsing — environment-agnostic.
 * No Node.js deps; file I/O is the caller's responsibility.
 */

import type { YouTubeMusicRecord, PlayRecord } from './types.js';
import { RECORD_TYPE } from './config.js';
import { canonicalizeTimestamp, normalizeName } from './normalize.js';

export type { YouTubeMusicRecord };

/**
 * Google publishes official releases through auto-generated
 * "<Artist> - Topic" channels, so Takeout records the artist as, say,
 * "mgk - Topic". The suffix names YouTube's channel, not the artist (#205).
 *
 * En and em dashes appear as well as the plain hyphen, so all three are accepted.
 */
const TOPIC_CHANNEL_SUFFIX = /\s*[-–—]\s*topic\s*$/i;

/**
 * The artist name Takeout recorded, without YouTube's auto-generated channel
 * suffix. Shared with the `cleanup` mode, which repairs records imported before
 * this was applied.
 */
export function cleanYouTubeArtistName(name: string): string {
  const stored = normalizeName(name);
  const stripped = stored.replace(TOPIC_CHANNEL_SUFFIX, '');
  // Only tidy whitespace when a suffix was actually removed, so a name that
  // never carried one is left byte-for-byte alone.
  return stripped === stored ? stored : stripped.trim();
}

/**
 * Podcasts are played through YouTube Music and land in the same export as
 * songs, under the same "YouTube Music" header — Takeout records no media type.
 * A channel or URL that names a podcast is the signal available without also
 * dropping music published on artists' own channels: those have no "- Topic"
 * channel, so requiring one would lose them (#205).
 */
const PODCAST_NAME = /\bpodcasts?\b/i;

function isPodcast(r: YouTubeMusicRecord): boolean {
  if (r.titleUrl && /\/podcasts?\//i.test(r.titleUrl)) return true;
  return [r.title, ...(r.subtitles ?? []).map((s) => s.name)].some(
    (name) => typeof name === 'string' && PODCAST_NAME.test(name)
  );
}

/** Whether the record came from one of Google's auto-generated music channels. */
function isTopicChannel(r: YouTubeMusicRecord): boolean {
  const channel = r.subtitles?.[0]?.name;
  return typeof channel === 'string' && TOPIC_CHANNEL_SUFFIX.test(channel);
}

export interface YouTubeMusicParseOptions {
  /**
   * Keep only tracks Google publishes through its auto-generated
   * "<Artist> - Topic" channels.
   *
   * Takeout records no media type, so this is the only reliable way to exclude
   * podcasts and other videos published on ordinary channels (`WVFRM Podcast`,
   * `Telex.hu`) that the name check below cannot recognise. The trade-off is
   * that music an artist uploaded to their own channel is dropped too, which is
   * why it is opt-in.
   */
  songsOnly?: boolean;
}

/**
 * Filter raw YouTube Music records, keeping only actual music tracks.
 * Google Takeout includes video views, searches and podcasts, so we filter by
 * header, by the "Watched" verb, and by podcast channel names. With
 * `songsOnly`, everything outside Google's auto-generated music channels is
 * dropped as well.
 */
export function parseYouTubeMusicJsonContent(
  records: YouTubeMusicRecord[],
  opts: YouTubeMusicParseOptions = {}
): YouTubeMusicRecord[] {
  return records.filter(
    (r) =>
      r.header === 'YouTube Music' &&
      r.title &&
      r.title.startsWith('Watched ') &&
      r.subtitles &&
      r.subtitles.length > 0 &&
      !isPodcast(r) &&
      (!opts.songsOnly || isTopicChannel(r))
  );
}

/**
 * Convert a YouTube Music record to an ATProto play record.
 *
 * @param clientAgent  The `submissionClientAgent` string for this runtime.
 */
export function convertYouTubeMusicToPlayRecord(r: YouTubeMusicRecord, clientAgent: string): PlayRecord | null {
  // Takeout puts the artist in the first subtitle, but sometimes that's a bare
  // channel URL instead of a name. Either way, an unusable value means we leave
  // `artists` off rather than inventing one — a placeholder would also hide the
  // record from MusicBrainz enrichment, which looks for a missing artist.
  const subtitle = r.subtitles?.[0]?.name;
  const artistName =
    subtitle && !subtitle.includes('music.youtube.com') ? cleanYouTubeArtistName(subtitle) : '';
  const artists: PlayRecord['artists'] | undefined = artistName ? [{ artistName }] : undefined;

  // Strip "Watched " prefix from title
  let trackName = r.title ?? '';
  if (trackName.startsWith('Watched ')) {
    trackName = trackName.substring(8);
  }
  // `trackName` is the lexicon's only required field.
  if (!trackName) return null;

  const record: PlayRecord = {
    $type: RECORD_TYPE,
    trackName: normalizeName(trackName),
    ...(artists ? { artists } : {}),
    playedTime: canonicalizeTimestamp(r.time),
    submissionClientAgent: clientAgent,
    musicServiceUri: 'https://music.youtube.com/',
    ...(r.titleUrl ? { originUri: r.titleUrl } : {}),
  };

  return record;
}
