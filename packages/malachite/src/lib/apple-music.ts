/**
 * Apple Music CSV — CLI wrapper.
 * Re-exports the environment-agnostic core and adds a Node.js fs loader.
 */

import * as fs from 'fs';
import { parse } from 'csv-parse/sync';
import type { PlayRecord } from '../types.js';
import type { AppleMusicRecord } from '@ewanc26/croft-click-core';
import {
  parseAppleMusicCsvContent,
  convertAppleMusicToPlayRecord as coreConvert,
  parseDailyTracksArtistMap,
  collapseAppleMusicPlays,
} from '@ewanc26/croft-click-core';
import { VERSION } from '../config.js';
import { backfillAppleRecords, parseAppleLibraryFile } from './apple-library.js';

export { parseAppleMusicCsvContent };
export type { AppleMusicRecord };

const CLI_AGENT = `malachite/v${VERSION}`;

export interface AppleMusicCsvOptions {
  /** Keep every playback segment as its own play (pre-collapse behaviour). */
  rawPlays?: boolean;
}

/**
 * Read an Apple Music CSV file from disk and return one row per listen.
 *
 * Play Activity logs every pause, scrub and resume separately, so segments of
 * one listen are merged and listens below Last.fm's scrobble threshold are
 * dropped, unless `rawPlays` is set.
 */
export function parseAppleMusicCsv(filePath: string, opts: AppleMusicCsvOptions = {}): AppleMusicRecord[] {
  console.log(`Reading Apple Music export: ${filePath}`);
  const content = fs.readFileSync(filePath, 'utf-8');
  const cleanContent = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

  const rawRecords = parse(cleanContent, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
  }) as AppleMusicRecord[];

  const records = parseAppleMusicCsvContent(rawRecords);
  console.log(`✓ Parsed ${records.length} valid playback records (filtered non-track/invalid records)`);
  if (opts.rawPlays) {
    console.log('');
    return records;
  }

  const collapsed = collapseAppleMusicPlays(records);
  console.log(
    `✓ ${collapsed.records.length} listen(s) after skipping ${collapsed.nonPlaybackEvents} play-start/lyrics event(s), ` +
      `merging ${collapsed.mergedSegments} resumed segment(s) and dropping ${collapsed.partialPlays} partial play(s) ` +
      `(below Last.fm's half-the-track-or-4-minutes rule; --apple-raw-plays keeps them)\n`
  );
  return collapsed.records;
}

/** Convert a parsed Apple Music CSV record to an ATProto play record. */
export function convertAppleMusicToPlayRecord(
  record: AppleMusicRecord,
  _configOrUnused?: unknown,
  _debug?: boolean,
  artistLookup?: Map<string, string>
): PlayRecord | null {
  return coreConvert(record, CLI_AGENT, artistLookup);
}

/** Convert all Apple rows; source-only catalogue hints are registered in core. */
export function convertAppleMusicRecords(
  records: AppleMusicRecord[],
  artistLookup?: Map<string, string>
): PlayRecord[] {
  const converted = records
    .map((record) => coreConvert(record, CLI_AGENT, artistLookup))
    .filter((record): record is PlayRecord => record !== null);

  const withoutArtist = converted.filter((record) => !record.artists?.length).length;
  if (withoutArtist > 0) {
    console.log(
      `⚠ ${withoutArtist} of ${converted.length} play(s) still need an artist. ` +
        `Pass --enrich to resolve them against Apple's catalogue and MusicBrainz before publishing.\n`
    );
  }

  return converted;
}

/**
 * Read `Apple Music - Play History Daily Tracks.csv` and build the title → artist
 * lookup that current Play Activity exports need.
 */
export function parseAppleMusicDailyTracksCsv(filePath: string): Map<string, string> {
  console.log(`Reading Apple Music daily tracks: ${filePath}`);
  const content = fs.readFileSync(filePath, 'utf-8');
  const cleanContent = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;

  const rows = parse(cleanContent, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
  }) as Array<Record<string, string>>;

  const map = parseDailyTracksArtistMap(rows);
  console.log(`✓ Recovered ${map.size} unambiguous artist names\n`);
  return map;
}

/** English region name ("Russia", "United States") → ISO 3166-1 alpha-2 code. */
function regionCodesByName(): Map<string, string> {
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const map = new Map<string, string>();
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      try {
        // Skip deprecated aliases (SU → RU, BU → MM) that share a name.
        if (Intl.getCanonicalLocales(`und-${code}`)[0] !== `und-${code}`) continue;
        const name = names.of(code);
        if (name && name !== code) map.set(name.toLowerCase(), code);
      } catch {
        // Not a region code.
      }
    }
  }
  return map;
}

/**
 * The storefronts the account used, most-played first, from the `Country`
 * column of `Apple Music - Play History Daily Tracks.csv`. Play Activity
 * often leaves `ISO Country` empty, and searching another country's
 * storefront misses releases only sold locally.
 */
export function detectAppleStorefronts(filePath: string): string[] {
  const content = fs.readFileSync(filePath, 'utf-8');
  const rows = parse(content.charCodeAt(0) === 0xfeff ? content.slice(1) : content, {
    columns: true,
    skip_empty_lines: true,
    relax_quotes: true,
  }) as Array<Record<string, string>>;
  const codes = regionCodesByName();
  const counts = new Map<string, number>();
  for (const row of rows) {
    const code = codes.get((row['Country'] ?? '').trim().toLowerCase());
    if (code) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).map(([code]) => code);
}

/**
 * Fill missing track length, album and artist from an iTunes/Music `Library.xml`
 * or the export's `Apple Music Library Tracks.json(.zip)`.
 */
export function applyAppleLibrary(
  records: AppleMusicRecord[],
  libraryPath: string,
  artistLookup?: Map<string, string>
): AppleMusicRecord[] {
  console.log(`Reading Apple Music library: ${libraryPath}`);
  const tracks = parseAppleLibraryFile(libraryPath);
  console.log(`✓ Read ${tracks.length} library track(s)`);
  const { records: filled, filled: count } = backfillAppleRecords(records, tracks, artistLookup);
  console.log(`✓ Filled in details for ${count} play(s) from the library\n`);
  return filled;
}
