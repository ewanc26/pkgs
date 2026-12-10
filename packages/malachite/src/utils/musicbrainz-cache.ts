import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  AppleCatalogSearchCache,
  ArtistResolutionCache,
  ITunesSearchResult,
  CanonicalArtist,
  MusicBrainzMatch,
  MusicBrainzIdCache,
  MusicBrainzOptions,
  RecordingRelease,
} from '@ewanc26/croft-click-core';

const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** "Not found" answers expire sooner: MusicBrainz is edited continuously. */
const NOT_FOUND_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** One JSON file per key, written atomically; reads and writes are best effort. */
function fileCache<T>(cacheDir: string, prefix: string) {
  const pathFor = (key: string) => {
    const hash = createHash('sha256').update(key).digest('hex');
    return join(cacheDir, `${prefix}-${hash}.json`);
  };

  return {
    read(key: string, ttlFor: (value: T) => number, valid: (value: unknown) => value is T): T | undefined {
      const path = pathFor(key);
      try {
        const age = Date.now() - statSync(path).mtimeMs;
        const value: unknown = JSON.parse(readFileSync(path, 'utf8'));
        if (valid(value) && age <= ttlFor(value)) return value;
      } catch {
        // Missing or unreadable entries are cache misses.
      }
      return undefined;
    },
    write(key: string, value: T): void {
      const path = pathFor(key);
      const temporaryPath = `${path}.${randomUUID()}.tmp`;
      try {
        mkdirSync(cacheDir, { recursive: true, mode: 0o700 });
        writeFileSync(temporaryPath, JSON.stringify(value), { mode: 0o600 });
        renameSync(temporaryPath, path);
      } catch {
        try {
          rmSync(temporaryPath, { force: true });
        } catch {
          // Cache writes are best effort.
        }
      }
    },
  };
}

function isMatch(value: unknown): value is MusicBrainzMatch {
  const match = value as MusicBrainzMatch | null;
  return typeof match?.score === 'number' && Array.isArray(match.artists) &&
    match.artists.length > 0 && match.artists.every(artist => typeof artist?.artistName === 'string');
}

/**
 * Recording answers from `--enrich` and tidy: matches for 30 days, confirmed
 * "no match" (stored as `null`) for 7. Outages never reach the cache.
 */
export function createMusicBrainzCache(
  cacheDir: string,
  prefix = 'musicbrainz-v1',
): NonNullable<MusicBrainzOptions['matchCache']> {
  const files = fileCache<MusicBrainzMatch | null>(cacheDir, prefix);
  const isAnswer = (value: unknown): value is MusicBrainzMatch | null => value === null || isMatch(value);
  return {
    get: (key) => files.read(key, (match) => (match ? CACHE_TTL_MS : NOT_FOUND_TTL_MS), isAnswer),
    set: (key, match) => files.write(key, match),
  };
}

/** Recording answers from ListenBrainz's MBID mapper; same lifetimes, own files. */
export function createListenBrainzLookupCache(cacheDir: string): NonNullable<MusicBrainzOptions['matchCache']> {
  return createMusicBrainzCache(cacheDir, 'listenbrainz-lookup-v1');
}

type StoredArtist = { artist: CanonicalArtist | null };

function isStoredArtist(value: unknown): value is StoredArtist {
  if (typeof value !== 'object' || value === null || !('artist' in value)) return false;
  const artist = (value as StoredArtist).artist;
  return artist === null || (typeof artist?.artistName === 'string' && artist.artistName.length > 0);
}

/** Artist-name resolutions for `--canonical-artists`; misses expire after 7 days. */
export function createMusicBrainzArtistCache(cacheDir: string): ArtistResolutionCache {
  const files = fileCache<StoredArtist>(cacheDir, 'musicbrainz-artist-v1');
  return {
    get: (key) => files.read(key, (stored) => (stored.artist ? CACHE_TTL_MS : NOT_FOUND_TTL_MS), isStoredArtist),
    set: (key, artist) => files.write(key, { artist }),
  };
}

/**
 * Apple catalogue (iTunes Search) answers for `--enrich`, keyed by title and
 * storefront. Answers with results last 30 days, empty ones 7 days.
 */
export function createAppleCatalogCache(cacheDir: string): AppleCatalogSearchCache {
  const files = fileCache<ITunesSearchResult[]>(cacheDir, 'apple-catalog-v1');
  const isResults = (value: unknown): value is ITunesSearchResult[] => Array.isArray(value);
  return {
    get: (key) => files.read(key, (results) => (results.length ? CACHE_TTL_MS : NOT_FOUND_TTL_MS), isResults),
    set: (key, results) => files.write(key, results),
  };
}

type Stored<T> = { value: T | null };

/** Answers keyed by MBID, wrapped so a stored "none" (`null`) reads back as one. */
function idCache<T>(cacheDir: string, prefix: string, valid: (value: unknown) => value is T): MusicBrainzIdCache<T> {
  const files = fileCache<Stored<T>>(cacheDir, prefix);
  const isStored = (stored: unknown): stored is Stored<T> =>
    typeof stored === 'object' && stored !== null && 'value' in stored &&
    ((stored as Stored<T>).value === null || valid((stored as Stored<T>).value));
  return {
    get: (id) => files.read(id, (stored) => (stored.value === null ? NOT_FOUND_TTL_MS : CACHE_TTL_MS), isStored)?.value,
    set: (id, value) => files.write(id, { value }),
  };
}

/** MusicBrainz's title for a release MBID, for tidy's album-names. */
export function createReleaseTitleCache(cacheDir: string): MusicBrainzIdCache<string> {
  return idCache(cacheDir, 'musicbrainz-release-title-v1', (value): value is string => typeof value === 'string');
}

/** The releases a recording MBID appears on, for tidy's album-context. */
export function createRecordingReleasesCache(cacheDir: string): MusicBrainzIdCache<RecordingRelease[]> {
  return idCache(cacheDir, 'musicbrainz-recording-releases-v1', (value): value is RecordingRelease[] =>
    Array.isArray(value) && value.every((release) =>
      typeof release?.releaseMbId === 'string' && typeof release?.title === 'string'));
}
