/**
 * What Malachite offers, declared once for its terminal menu, its `--help`
 * and malachite-web's mode picker.
 */
import type { ImportMode } from './types.js';

/** One thing a tool offers, as every interface shows it. */
export interface Offering<T extends string = string> {
  value: T;
  /** Short name, e.g. "Spotify". */
  label: string;
  /** One line saying what it does. */
  hint: string;
  /** Heading it is listed under, e.g. "Import". */
  group?: string;
}

export const MALACHITE_MODES: readonly Offering<ImportMode>[] = [
  { value: 'lastfm', group: 'Import', label: 'Last.fm', hint: 'Import scrobbles from a Last.fm export or the Last.fm API' },
  { value: 'spotify', group: 'Import', label: 'Spotify', hint: 'Import play history from a Spotify JSON export' },
  { value: 'apple', group: 'Import', label: 'Apple Music', hint: 'Import history from an Apple Data Privacy CSV' },
  { value: 'youtube', group: 'Import', label: 'YouTube Music', hint: 'Import history from a Google Takeout JSON' },
  { value: 'listenbrainz', group: 'Import', label: 'ListenBrainz', hint: 'Import listens from a ListenBrainz export' },
  { value: 'combined', group: 'Import', label: 'Combined', hint: 'Merge several sources, removing duplicates' },
  { value: 'sync', group: 'Import', label: 'Sync', hint: 'Import only records not already in Teal' },
  { value: 'deduplicate', group: 'Maintenance', label: 'Deduplicate', hint: 'Find and remove duplicate records, after showing the plan' },
  { value: 'polish', group: 'Maintenance', label: 'Polish', hint: 'Migrate legacy fm.teal.alpha scrobbles to fm.teal.feed.play' },
  { value: 'cleanup', group: 'Maintenance', label: 'Clean up', hint: 'Fix artist names YouTube left with a "- Topic" suffix' },
];

/** The files each mode reads. */
export function malachiteModeNeeds(mode: ImportMode | null) {
  return {
    lastfm: mode === 'lastfm' || mode === 'combined' || mode === 'sync',
    spotify: mode === 'spotify' || mode === 'combined',
    apple: mode === 'apple' || mode === 'combined',
    youtube: mode === 'youtube' || mode === 'combined',
    listenbrainz: mode === 'listenbrainz' || mode === 'combined',
    files: mode !== 'deduplicate' && mode !== 'polish' && mode !== 'cleanup',
  };
}
