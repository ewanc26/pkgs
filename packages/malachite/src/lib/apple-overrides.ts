/**
 * Hand-written artists for Apple Music plays nothing else can attribute
 * (`--apple-artist-overrides <file.json>`): tracks gone from the catalogue,
 * or titles too generic to search for.
 *
 * The file is a JSON array:
 *
 *   [
 *     { "title": "Вальс", "album": "Щелкунчик", "artist": "Рахманинов" },
 *     { "title": "Herald of Darkness (feat. Alan Wake & Mr. Door)", "artist": "Old Gods of Asgard" }
 *   ]
 *
 * `title` is matched case-, punctuation- and Unicode-insensitively; `album`,
 * when given, must match too (Apple's " - Single" / " - EP" suffixes are
 * ignored). `artist` may also be `artists`, a list. Only plays that still
 * have no artist are filled; nothing already attributed is changed.
 */

import * as fs from 'node:fs';
import { normalizeString, stripReleaseSuffix } from '@ewanc26/croft-click-core';
import type { PlayRecord } from '../types.js';

interface Override {
  title: string;
  album?: string;
  artists: string[];
}

const albumKey = (value: string | undefined) => normalizeString(stripReleaseSuffix(value ?? ''));

/** Read and validate an overrides file; throws with the offending entry. */
export function readAppleArtistOverrides(filePath: string): Override[] {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read --apple-artist-overrides ${filePath}: ${(err as Error).message}`);
  }
  if (!Array.isArray(raw)) {
    throw new Error(`--apple-artist-overrides ${filePath} must hold a JSON array of { title, album?, artist }`);
  }
  return raw.map((entry, i) => {
    const e = entry as { title?: unknown; album?: unknown; artist?: unknown; artists?: unknown };
    const artists = Array.isArray(e.artists) ? e.artists : [e.artist];
    if (typeof e.title !== 'string' || !e.title.trim() ||
        !artists.length || !artists.every((a) => typeof a === 'string' && a.trim())) {
      throw new Error(`--apple-artist-overrides entry ${i + 1} needs a "title" and an "artist" (or "artists"): ${JSON.stringify(entry)}`);
    }
    if (e.album !== undefined && typeof e.album !== 'string') {
      throw new Error(`--apple-artist-overrides entry ${i + 1}: "album" must be a string`);
    }
    return { title: e.title, album: e.album, artists: (artists as string[]).map((a) => a.trim()) };
  });
}

/** Fill the artist of unattributed plays that match an override. */
export function applyAppleArtistOverrides(
  records: PlayRecord[],
  overrides: Override[]
): { records: PlayRecord[]; filled: number; unused: Override[] } {
  const used = new Set<Override>();
  let filled = 0;
  const out = records.map((record) => {
    if (record.artists?.length) return record;
    const title = normalizeString(record.trackName);
    const override = overrides.find((o) =>
      normalizeString(o.title) === title && (o.album === undefined || albumKey(o.album) === albumKey(record.releaseName)));
    if (!override) return record;
    used.add(override);
    filled++;
    return { ...record, artists: override.artists.map((artistName) => ({ artistName })) };
  });
  return { records: out, filled, unused: overrides.filter((o) => !used.has(o)) };
}
