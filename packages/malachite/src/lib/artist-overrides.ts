/**
 * Hand-made answers for artist spellings MusicBrainz gets wrong
 * (`--artist-overrides <file.json>`), used wherever artist names are
 * rewritten: tidy, and `--canonical-artists` in imports and deduplicate.
 *
 * The file is a JSON object from spelling to what to do with it:
 *
 *   {
 *     "оркестр": "keep",
 *     "Some Artist": { "mbid": "https://musicbrainz.org/artist/…" },
 *     "Kenshi Yonezu": { "mbid": "…", "name": "Kenshi Yonezu" }
 *   }
 *
 * - "keep" (or {}): leave the spelling, and any MBID it already has, as is;
 * - "mbid": that artist's MBID, as a UUID or a MusicBrainz URL;
 * - "name": the name to write instead of the spelling (kept by default).
 *
 * Spellings are matched case-, punctuation- and Unicode-insensitively, both as
 * a whole credit and as one part of one ("Stravinsky & оркестр").
 */

import * as fs from 'node:fs';
import { type ArtistOverride, artistOverrideKey, normalizeMusicBrainzId } from '@ewanc26/croft-click-core';

export function readArtistOverrides(filePath: string): Map<string, ArtistOverride> {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new Error(`Could not read --artist-overrides ${filePath}: ${(err as Error).message}`);
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`--artist-overrides ${filePath} must hold a JSON object: { "spelling": "keep" | { "mbid"?, "name"? } }`);
  }

  const overrides = new Map<string, ArtistOverride>();
  for (const [spelling, value] of Object.entries(raw)) {
    const where = `--artist-overrides ${filePath}, "${spelling}"`;
    const key = artistOverrideKey(spelling);
    if (!key) throw new Error(`${where}: empty spelling`);
    if (overrides.has(key)) throw new Error(`${where}: listed twice`);
    if (value === 'keep') {
      overrides.set(key, {});
      continue;
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error(`${where}: expected "keep" or { "mbid"?, "name"? }`);
    }
    const { mbid, name, ...rest } = value as Record<string, unknown>;
    const unknown = Object.keys(rest);
    if (unknown.length) throw new Error(`${where}: unknown field(s) ${unknown.join(', ')}`);
    if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
      throw new Error(`${where}: "name" must be a non-empty string`);
    }
    let artistMbId: string | undefined;
    if (mbid !== undefined) {
      artistMbId = typeof mbid === 'string' ? normalizeMusicBrainzId(mbid) : undefined;
      if (!artistMbId) throw new Error(`${where}: "mbid" is not a MusicBrainz ID: ${JSON.stringify(mbid)}`);
    }
    overrides.set(key, {
      ...(typeof name === 'string' ? { artistName: name.trim() } : {}),
      ...(artistMbId ? { artistMbId } : {}),
    });
  }
  return overrides;
}
