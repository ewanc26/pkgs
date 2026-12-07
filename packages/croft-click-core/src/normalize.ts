/**
 * Shared normalisation for play records — environment-agnostic.
 *
 * Two concerns live here so the CLI and web front-end can never drift apart:
 *
 * 1. Timestamp canonicalisation. Different submission clients serialise the same
 *    instant in different string forms — `11:39:14Z` vs `11:39:14.000Z` vs
 *    `11:39:14+00:00` — which defeated record-key equality and produced thousands
 *    of duplicate scrobbles (see Bug 1). `canonicalizeTimestamp` parses every
 *    accepted shape and re-emits a single byte-identical ISO 8601 form, so the
 *    same listen always hashes to the same dedup key and, once published, the
 *    `playedTime` field is uniform across every client.
 *
 * 2. String comparison for matching artist / track names.
 *    `normalizeString` is case-insensitive, punctuation-insensitive, and applies
 *    Unicode NFKC equivalence first, so `Dagames`/`DAGames`,
 *    `jack stauber's`/`jack stauber's` (curly vs straight apostrophe) and
 *    `Bru-C`/`Bru-C` (non-breaking vs regular hyphen) collapse onto one value for
 *    the purposes of grouping, without rewriting the casing of the stored record
 *    (which would require an external authority and can be wrong — see Bug 4).
 */

import type { PlayRecord } from './types.js';

/**
 * Canonical ISO 8601 representation of a play timestamp.
 *
 * Parses any shape accepted by `new Date(...)` — bare ISO 8601, epoch millis,
 * `+00:00` offsets, etc. — and emits `toISOString()` (`YYYY-MM-DDTHH:mm:ss.000Z`).
 * `toISOString()` is the canonical form because three of the five source
 * converters already emit it; normalising the remaining two (Spotify and YouTube
 * pass timestamps through verbatim) to it yields byte-identical timestamps with
 * the least churn. If the input is not a parseable date it is returned trimmed
 * rather than throwing, so key construction degrades gracefully for malformed
 * data instead of aborting an entire import.
 */
export function canonicalizeTimestamp(playedTime: string): string {
  if (typeof playedTime !== 'string' || !playedTime.trim()) return '';
  const parsed = new Date(playedTime);
  if (Number.isNaN(parsed.getTime())) return playedTime.trim();
  return parsed.toISOString();
}

/**
 * Normalise a display string for case-/punctuation-/Unicode-insensitive
 * comparison, used by every dedup and sync-matching key.
 *
 * NFKC first (so compatibility forms — fullwidth letters, ligatures, curly
 * punctuation, non-breaking hyphens — fold to their canonical equivalents), then
 * lower-case, then strip everything that is not a letter, digit, or whitespace (any script),
 * then collapse runs of whitespace. Letters and digits are matched with Unicode
 * property classes, so non-Latin titles (e.g. 怪物) survive instead of collapsing
 * to an empty string that would make unrelated tracks compare equal. Two names that compare equal here are
 * treated as the same artist or track for dedup purposes.
 */
export function normalizeString(value: string): string {
  const s = typeof value !== 'string' ? '' : value;
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The normalised "first artist" of a record, or '' when none is present. */
export function normalizedFirstArtist(record: PlayRecord): string {
  return normalizeString(record.artists?.[0]?.artistName ?? '');
}

/**
 * Separators between several credited artists in one artist string, as
 * Last.fm ("A, B"), Apple ("A & B"), Apple's library ("A/B") and others write
 * them. Splitting on these is only safe for comparison or when every part is
 * confirmed separately: "Earth, Wind & Fire" is one artist.
 */
const ARTIST_SEPARATOR_RE = /\s*(?:,|;|\/|\s&\s|\s+(?:feat\.?|ft\.?|featuring|and)\s+)\s*/i;

/** Split an artist string into the artists it credits, best first. */
export function splitArtistCredit(name: string): string[] {
  return name.split(ARTIST_SEPARATOR_RE).map((part) => part.trim()).filter(Boolean);
}

/**
 * The normalised primary artist of a record: the first artist credited in its
 * first artist string. "Чайковский, Rachmaninoff" and "Чайковский" share one,
 * so the same listen reported with and without its featured artists matches.
 */
export function primaryArtistKey(record: PlayRecord): string {
  const first = record.artists?.[0]?.artistName ?? '';
  return normalizeString(splitArtistCredit(first)[0] ?? first);
}

/**
 * Drop the " - Single" / " - EP" Apple appends to release titles. The same
 * release otherwise shows up twice in album stats ("Щелкунчик" and "Щелкунчик -
 * Single"), and MusicBrainz release titles never carry the suffix.
 */
export function stripReleaseSuffix(releaseName: string): string {
  return releaseName.replace(/\s+[-–—]\s+(?:Single|EP)\s*$/i, '').trim() || releaseName;
}

/** The normalised track title of a record. */
export function normalizedTrack(record: PlayRecord): string {
  return normalizeString(record.trackName);
}

/**
 * The single dedup key shared by every matching path — local input dedup,
 * remote sync filtering, and the historical CAR-cache. Composed of the
 * normalised artist, normalised track, and a canonical timestamp so that none
 * of the three known duplicate causes (timestamp format variance, casing /
 * Unicode spelling differences, missing artists) can defeat equality.
 */
export function playRecordKey(record: PlayRecord): string {
  return `${normalizedFirstArtist(record)}|||${normalizedTrack(record)}|||${canonicalizeTimestamp(record.playedTime)}`;
}

/**
 * A looser key: normalised artist + normalised track + the playedTime rounded
 * down to the minute. Used to bucket existing records so the sync filter can
 * scan neighbouring minute buckets for the ±60-second window match (Bug 2) while
 * still treating different tracks / spelling variants independently.
 */
export function trackTimeKey(record: PlayRecord): string {
  return `${normalizedTrack(record)}|||${canonicalizeTimestamp(record.playedTime)}`;
}

/** Milliseconds since the epoch for a record's canonical timestamp. */
export function epochMillis(record: PlayRecord): number {
  return new Date(canonicalizeTimestamp(record.playedTime)).getTime();
}

/**
 * Unicode NFKC normalisation for display names — applied at ingest so the
 * stored record carries the canonical spelling rather than a compatibility
 * form. Folds fullwidth letters and ligatures to their canonical equivalents
 * while preserving case (we deliberately do not rewrite casing — that needs an
 * external authority and can be wrong; see Bug 4). Apostrophe / hyphen
 * *variants* (curly vs straight, non-breaking vs regular) are not Unicode
 * equivalents, so they are left intact here and equated instead at the dedup
 * key level by `normalizeString`'s punctuation stripping.
 */
export function normalizeName(name: string): string {
  const s = typeof name !== 'string' ? '' : name;
  return s.normalize('NFKC');
}

/** Unicode scripts a title is checked against; extend as needed. */
const SCRIPTS = [
  'Latin', 'Cyrillic', 'Greek', 'Armenian', 'Georgian', 'Hebrew', 'Arabic', 'Devanagari', 'Thai',
  'Hangul', 'Hiragana', 'Katakana', 'Han',
] as const;
const SCRIPT_PATTERNS = SCRIPTS.map((script) => [script, new RegExp(`\\p{Script=${script}}`, 'gu')] as const);

/** The writing system most of a string's letters belong to, if one leads. */
export function dominantScript(value: string): string | undefined {
  const counts = SCRIPT_PATTERNS
    .map(([script, pattern]) => [script, (value.match(pattern) ?? []).length] as const)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  if (!counts.length || counts[1]?.[1] === counts[0]![1]) return undefined;
  return counts[0]![0];
}

/**
 * Split a featured-artist credit out of a title: "Лебединое озеро (feat. Rachmaninoff)"
 * → { title: "Лебединое озеро", featured: "Rachmaninoff" }. Titles without one come back
 * unchanged with no `featured`.
 */
export function splitFeaturedTitle(title: string): { title: string; featured?: string } {
  const match = title.match(/^(.*?)\s*[([]\s*(?:feat\.?|ft\.?|featuring|при уч\.?)\s+([^)\]]+?)\s*[)\]](.*)$/i)
    ?? title.match(/^(.*?)\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i);
  if (!match) return { title };
  const rest = (match[3] ?? '').trim();
  const cleaned = `${match[1]!.trim()}${rest ? ` ${rest}` : ''}`.trim();
  const featured = match[2]!.trim();
  return cleaned && featured ? { title: cleaned, featured } : { title };
}
