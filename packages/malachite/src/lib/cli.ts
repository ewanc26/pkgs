#!/usr/bin/env node
import { Client } from '@atproto/lex'
import { com } from '@bsky/sdk/lexicons'
import type { PlayRecord, Config, CommandLineArgs, PublishResult, UnresolvedAppleAction } from '../types.js';
import { MALACHITE_MODES, malachiteModeNeeds, type ImportMode, type Offering } from '@ewanc26/croft-click-core';
import { runAccountCommand } from '@ewanc26/tui/accounts';
import { CliUsageError, runCli, standardOptions, type CliSpec, type CliValues, type OptionSpec } from '@ewanc26/tui/cli';
import { chooseOutcome, input, select } from '@ewanc26/tui/prompt';
import { authenticate, listAccounts, oauth, resolveIdentity } from './auth.js';
import { parseLastFmCsv, convertToPlayRecord, fetchLastFmToTempFile } from '../lib/csv.js';
import * as fs from 'fs';
import * as path from 'path';
import { parseSpotifyJson, convertSpotifyToPlayRecord } from '../lib/spotify.js';
import type { SpotifyRecord } from '../lib/spotify.js';
import {
  parseAppleMusicCsv,
  parseAppleMusicDailyTracksCsv,
  detectAppleStorefronts,
  convertAppleMusicRecords,
  applyAppleLibrary,
} from '../lib/apple-music.js';
import { parseYouTubeMusicJson, convertYouTubeMusicToPlayRecord } from '../lib/youtube-music.js';
import { parseListenBrainzJson, convertListenBrainzToPlayRecord, fetchListenBrainzToFile, isListenBrainzSnapshot } from '../lib/listenbrainz.js';
import { parseCombinedExports } from '../lib/merge.js';
import { applyAppleArtistOverrides, readAppleArtistOverrides } from './apple-overrides.js';
import { readArtistOverrides } from './artist-overrides.js';
import {
  enrichWithMusicBrainz,
  UnresolvedAppleArtistsError,
  filterNewRecords as filterNewRecordsCore,
  canonicalizeArtists,
  MusicBrainzArtistResolver,
  MusicBrainzClient,
  MusicBrainzReleaseResolver,
  MusicBrainzRecordingReleases,
  ListenBrainzRecordingClient,
  type RecordingLookupClient,
} from '@ewanc26/croft-click-core';
import { publishRecordsWithApplyWrites } from './publisher.js';
import { prompt, confirm, promptPath, isNonInteractive } from '../utils/input.js';
import { sortRecords } from '../utils/helpers.js';
import config, { VERSION, RECORD_TYPE, LEGACY_RECORD_TYPE } from '../config.js';
import { DEFAULT_DEDUP_WINDOW_MS } from '@ewanc26/croft-click-core';
import { terminalWaitCallbacks } from '../utils/wait-display.js';
import { createWriteLimiter } from '../utils/rate-limit-store.js';
import { startTui, stopTui, exit } from '../utils/tui.js';
import { fileLink, percentOf, reportCancelled, reportOutcome, reportResume, reportWorking } from '@ewanc26/tui/status';
import { fetchExistingRecords, fetchAllRecords, filterNewRecords, displaySyncStats, deduplicateInputRecords, analyzeDuplicates, displayDedupPlan, writeDedupPlan, removeDuplicateRecords, createRecordKey } from './sync.js';
import { analyzeLegacyRecords, displayPolishPlan, migrateLegacyRecords, writePolishPlan } from './polish.js';
import { applyTidyPlan, buildTidyPlan, displayTidyPlan, fillMissingArtistsWith, parseTidyFields, readTidyPlanFile, splitPendingTidyChanges, spotifyPlaysStillAtEnd, writeTidyPlan, type TidyChange, type TidyField } from './tidy.js';
import { analyzeArtistNames, displayCleanupPlan, applyArtistCleanup, writeCleanupBackup } from './cleanup.js';
import { ensureRockskyAccess, crossPostToRocksky, analyzeRockskyDuplicates } from './rocksky.js';
import { LogLevel, log } from '../utils/logger.js';
import { registerKillswitch, killswitchSignal, isImportCancelled, cancelSignal } from '../utils/killswitch.js';
import { clearCache, clearAllCaches } from '../utils/teal-cache.js';
import { createAppleCatalogCache, createListenBrainzLookupCache, createMusicBrainzCache, createMusicBrainzArtistCache, createRecordingReleasesCache, createReleaseTitleCache } from '../utils/musicbrainz-cache.js';
import { createMusicBrainzReporter } from '../utils/musicbrainz-progress.js';
import { hasStoredCredentials, clearCredentials, getCredentialsInfo } from '../utils/credentials.js';
import {
  loadImportState,
  createImportState,
  displayResumeInfo,
  clearImportState,
  ImportState,
} from '../utils/import-state.js';
import { formatLocaleNumber, getMalachiteCacheDir, getMalachiteLogsDir } from '../utils/platform.js';

/**
 * Validate and normalize mode
 */
function validateMode(mode: string): 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync' | 'deduplicate' | 'polish' | 'cleanup' | 'tidy' {
  const validModes = ['lastfm', 'spotify', 'apple', 'youtube', 'listenbrainz', 'combined', 'sync', 'deduplicate', 'polish', 'cleanup', 'tidy'];
  const normalized = mode.toLowerCase();
  if (!validModes.includes(normalized)) {
    throw new Error(`Invalid mode: ${mode}. Must be one of: ${validModes.join(', ')}`);
  }
  return normalized as 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync' | 'deduplicate' | 'polish' | 'cleanup' | 'tidy';
}

/**
 * Malachite's modes plus those only the CLI has: tidy rewrites records in
 * place, which malachite-web doesn't offer.
 */
const MODES: readonly Offering<ImportMode | 'tidy'>[] = [
  ...MALACHITE_MODES,
  { value: 'tidy', group: 'Maintenance', label: 'Tidy', hint: 'Fix artist names, albums (missing, split spellings, suffixes) and missing MBIDs in records already in Teal, after showing the plan' },
];

const IMPORT = 'Import';
const APPLE = 'Apple Music';
const DELETE = 'Maintenance';
const ARTISTS = 'Artist names';
const deprecated = (name: string, short?: string): OptionSpec => ({
  name, short, type: 'string', hidden: true, description: '',
});

export const spec: CliSpec = {
  name: 'malachite',
  summary: 'Import your listening history to Teal (fm.teal.feed.play)',
  usage: ['-i <export> [-m <mode>] [options]', '-m deduplicate | polish | cleanup | tidy [options]', 'tui [options]'],
  options: [
    {
      name: 'mode', short: 'm', type: 'string', value: 'mode',
      description: `What to do: ${MODES.map((m) => m.value).join(', ')} (default lastfm)`,
    },
    { ...standardOptions.input('Last.fm CSV, or the export for --mode'), aliases: ['file'] },
    standardOptions.dryRun('Show what would happen without writing or deleting records'),
    standardOptions.yes('Go ahead without asking first'),
    { name: 'reverse', short: 'r', type: 'boolean', description: 'Newest records first (default oldest first)', aliases: ['reverse-chronological'] },
    { name: 'fresh', type: 'boolean', description: 'Ignore the cache and any import left unfinished' },
    { name: 'rocksky', type: 'boolean', description: 'Also write plays as Rocksky scrobbles (with polish: cross-post the ones Rocksky is missing; with deduplicate: also remove Rocksky duplicates)' },
    { name: 'dedup-window', type: 'string', value: 'seconds', description: 'With deduplicate: plays of the same track this close together are one listen (default 60)' },
    { name: 'spotify-input', type: 'string', value: 'path', group: IMPORT, description: 'Spotify JSON export', aliases: ['spotify-file'] },
    { name: 'youtube-input', type: 'string', value: 'path', group: IMPORT, description: 'YouTube Music JSON export (Google Takeout)' },
    { name: 'songs-only', type: 'boolean', group: IMPORT, description: 'YouTube: keep only songs from auto-generated "<Artist> - Topic" channels (drops podcasts and videos, and music artists uploaded themselves)' },
    { name: 'listenbrainz-input', type: 'string', value: 'path', group: IMPORT, description: 'ListenBrainz export: .zip, folder, or .json/.jsonl' },
    { name: 'lastfm-user', type: 'string', value: 'name', group: IMPORT, description: 'Fetch scrobbles from the Last.fm API instead of --input' },
    { name: 'lastfm-api-key', type: 'string', value: 'key', group: IMPORT, description: 'Your free Last.fm API key (or LASTFM_API_KEY); https://www.last.fm/api/account/create' },
    { name: 'apple-input', type: 'string', value: 'path', group: APPLE, description: '"Apple Music Play Activity.csv"' },
    { name: 'apple-daily-tracks', type: 'string', value: 'path', group: APPLE, description: '"Apple Music - Play History Daily Tracks.csv", which fills in artists the play activity leaves out' },
    { name: 'apple-library', type: 'string', value: 'path', group: APPLE, description: 'Your Music "Library.xml", or "Apple Music Library Tracks.json" (.json or .json.zip) from the Apple data export, which fills in lengths, albums and artists' },
    { name: 'apple-raw-plays', type: 'boolean', group: APPLE, description: 'Import every playback segment as its own play (default: merge pause/resume segments and drop listens shorter than half the track or 4 minutes, like Last.fm)' },
    { name: 'enrich', type: 'boolean', group: APPLE, description: 'Look missing artists up on MusicBrainz (one a second, so slow for big imports)' },
    { name: 'apple-storefront', type: 'string', value: 'codes', group: APPLE, description: 'Apple storefronts to search with --enrich, e.g. "ru,am" (default: the countries in --apple-daily-tracks, most-played first, else US)' },
    { name: 'apple-artist-overrides', type: 'string', value: 'file', group: APPLE, description: 'JSON list of artists for Apple plays nothing else attributes: [{"title", "album"?, "artist"}]' },
    { name: 'tidy-fields', type: 'string', value: 'list', group: DELETE, description: 'Fixes tidy plans, comma-separated (default: artists,albums,mbids,album-fill,album-context,album-names; play-start is opt-in)' },
    { name: 'spotify-export', type: 'string', value: 'path', group: DELETE, description: 'With tidy: a Spotify extended streaming history export (file or folder). Moves Spotify plays from the time they ended to the time they started, using ms_played. On its own it runs only play-start' },
    { name: 'tidy-artist-mbids', type: 'boolean', group: DELETE, description: 'With tidy, also update records whose only change would be an added artist MBID (off by default: a write per record for a field sites rarely show)' },
    { name: 'apply-plan', type: 'string', value: 'file', group: DELETE, description: 'With tidy: write a plan saved by an earlier run (its tidy-plan-*.jsonl file) instead of planning again. Records already updated are skipped, so after a stop run the same command again' },
    { name: 'fill-artists', type: 'boolean', group: DELETE, description: 'With tidy, look up artists for records that have none (MusicBrainz, one request a second, as --enrich does on import)' },
    { name: 'musicbrainz-batch-size', type: 'string', value: 'n', group: APPLE, description: 'Tracks per batched MusicBrainz recording search for tidy and --enrich (default 5, max 25); bigger is faster unless many of your tracks have lots of versions' },
    { name: 'recording-lookup', type: 'string', value: 'service', group: APPLE, description: 'Where tidy and --enrich look up recordings: musicbrainz (default) or listenbrainz, the ListenBrainz MBID mapper (50 tracks a request; plays with no artist still go to MusicBrainz)' },
    { name: 'listenbrainz-token', type: 'string', value: 'token', group: APPLE, description: 'ListenBrainz user token (or LISTENBRAINZ_TOKEN). With -m listenbrainz and no --input, fetches your listens; also used by --recording-lookup listenbrainz. Free at https://listenbrainz.org/settings/' },
    { name: 'unresolved-apple', type: 'string', value: 'action', group: APPLE, description: 'Apple plays still missing an artist: stop (default: import nothing), skip (leave them out, saved to a file in the logs directory) or allow (publish them without an artist)' },
    { name: 'allow-unresolved-apple', type: 'boolean', group: APPLE, description: 'Same as --unresolved-apple allow' },
    { name: 'canonical-artists', type: 'boolean', group: ARTISTS, description: 'Rewrite artists to their MusicBrainz names (the artist\'s own spelling, e.g. "Чайковский" for "Tchaikovsky") and add artist MBIDs, for the import and the comparison with existing records; with combined, sources are matched by these names; with deduplicate, copies that differ only in how the artist is written count as duplicates (records are not renamed). Exact single-artist matches only; results are cached' },
    { name: 'artist-overrides', type: 'string', value: 'file', group: ARTISTS, description: 'JSON object of spellings MusicBrainz gets wrong, for tidy and --canonical-artists: {"name": "keep" | {"mbid": "…"} | {"name": "…", "mbid": "…"}}' },
    { name: 'allow-musicbrainz-gaps', type: 'boolean', group: ARTISTS, description: 'Publish even if MusicBrainz could not be asked about some names, keeping them as they are (otherwise a real import stops before publishing)' },
    { name: 'match-primary-artist', type: 'boolean', group: ARTISTS, description: 'With deduplicate and combined, treat "A feat. B" and "A" as the same artist, as the check against existing records already does' },
    { name: 'clear-cache', type: 'boolean', group: DELETE, description: 'Forget the cached records for an account (choose with --handle)' },
    { name: 'clear-all-caches', type: 'boolean', group: DELETE, description: 'Forget every cached record' },
    { name: 'clear-credentials', type: 'boolean', group: DELETE, description: 'Delete an app password saved by an older version' },
    { name: 'stop-at-margin', type: 'boolean', group: IMPORT, description: 'Stop and save progress, instead of pausing, when the next batch would use the reserved share of the PDS write quota or the PDS is refusing writes. For unattended runs, leave this off' },
    { name: 'danger-zone', type: 'boolean', group: DELETE, description: 'Drop the safety margin on rate limits; may rate-limit everyone on your PDS' },
    { name: 'dev', type: 'boolean', description: 'Debug output, written to a log file too' },
    // Old spellings and settings that no longer do anything.
    deprecated('batch-size', 'b'),
    deprecated('batch-delay', 'd'),
    { name: 'aggressive', type: 'boolean', hidden: true, description: '' },
    { name: 'sync', short: 's', type: 'boolean', hidden: true, description: '' },
    { name: 'spotify', type: 'boolean', hidden: true, description: '' },
    { name: 'combined', type: 'boolean', hidden: true, description: '' },
    { name: 'remove-duplicates', type: 'boolean', hidden: true, description: '' },
    {
      name: 'pds', type: 'string', hidden: true, description: '',
      removed: 'Choosing a PDS is no longer needed: Malachite writes to the PDS of the account you sign in with.',
    },
  ],
  signIn: true,
  examples: [
    { note: 'Sign in once (opens your browser)', command: 'malachite --login --handle you.bsky.social' },
    { note: 'Import a Last.fm export', command: 'malachite -i lastfm-export.csv' },
    { note: 'Fetch from Last.fm instead of a file', command: 'malachite --lastfm-user alice --lastfm-api-key <key>' },
    { note: 'Fetch from ListenBrainz with your user token', command: 'LISTENBRAINZ_TOKEN=<token> malachite -m listenbrainz' },
    { note: 'Import a Spotify export', command: 'malachite -m spotify -i spotify-export/' },
    { note: 'Merge sources', command: 'malachite -m combined -i lastfm.csv --spotify-input spotify/' },
    { note: 'Remove duplicates (shows the plan first)', command: 'malachite -m deduplicate' },
    { note: 'Fix artist names YouTube left as "- Topic"', command: 'malachite -m cleanup' },
    { note: 'Preview metadata fixes for records already in Teal', command: 'malachite -m tidy --dry-run' },
    { note: 'Preview moving Spotify plays to their start times (needs the export)', command: 'malachite -m tidy --spotify-export spotify-export/ --dry-run' },
    { note: 'Apply a tidy plan saved by an earlier run, without planning again', command: 'malachite -m tidy --apply-plan <tidy-plan.jsonl>' },
    { note: 'Also catch duplicates whose artist is spelled differently', command: 'malachite -m deduplicate --canonical-artists --dry-run' },
  ],
  notes: [
    `Modes: ${MODES.map((m) => `${m.value} (${m.hint.charAt(0).toLowerCase()}${m.hint.slice(1)})`).join('; ')}.`,
    'Rate limits are worked out from your PDS as the import runs. Ctrl+C stops after the batch in flight; run the same command again to carry on.',
    'Run malachite with no arguments in a terminal to be asked for everything.',
    'malachite tui does the same on the whole screen: PgUp and PgDn scroll what has been printed, and the last 10,000 lines are printed to the terminal at the end. Where malachite would use plain text, so does malachite tui.',
  ],
};

const UNRESOLVED_APPLE_ACTIONS = ['stop', 'skip', 'allow'] as const;

/** `--unresolved-apple`, with `--allow-unresolved-apple` as an alias for `allow`. */
export function unresolvedAppleAction(
  value: string | undefined,
  allowAlias: boolean | undefined
): UnresolvedAppleAction {
  const action = value?.trim().toLowerCase();
  if (action && !(UNRESOLVED_APPLE_ACTIONS as readonly string[]).includes(action)) {
    throw new CliUsageError(`Invalid --unresolved-apple "${value}". Use one of: ${UNRESOLVED_APPLE_ACTIONS.join(', ')}`);
  }
  if (allowAlias && action && action !== 'allow') {
    throw new CliUsageError(`--allow-unresolved-apple conflicts with --unresolved-apple ${action}; pass only one.`);
  }
  return (action as UnresolvedAppleAction | undefined) ?? (allowAlias ? 'allow' : 'stop');
}

/** The parsed flags in the shape the rest of Malachite reads. */
export function toArgs(values: CliValues): CommandLineArgs {
  const str = (name: string) => (typeof values[name] === 'string' ? (values[name] as string) : undefined);
  const bool = (name: string) => values[name] === true;
  const window = str('dedup-window');
  if (window !== undefined && !(Number(window) > 0)) throw new CliUsageError('--dedup-window must be a number of seconds.');
  for (const name of ['batch-size', 'batch-delay', 'aggressive']) {
    if (values[name] !== undefined) log.warn(`--${name} no longer does anything: batching and pacing follow your PDS's rate limits.`);
  }
  const mode =
    str('mode') ??
    (str('apply-plan') ? 'tidy' : bool('remove-duplicates') ? 'deduplicate' : bool('combined') ? 'combined' : bool('sync') ? 'sync' : bool('spotify') ? 'spotify' : undefined);
  if (mode && !MODES.some((m) => m.value === mode.toLowerCase())) {
    throw new CliUsageError(`Unknown mode "${mode}". Choose one of: ${MODES.map((m) => m.value).join(', ')}.`);
  }
  if (str('apply-plan') && mode && mode.toLowerCase() !== 'tidy') {
    throw new CliUsageError('--apply-plan only works with -m tidy.');
  }
  if (str('spotify-export') && mode?.toLowerCase() !== 'tidy') {
    throw new CliUsageError('--spotify-export only works with -m tidy.');
  }
  const batch = str('musicbrainz-batch-size');
  if (batch !== undefined && !(Number.isInteger(Number(batch)) && Number(batch) > 0)) {
    throw new CliUsageError('--musicbrainz-batch-size must be a whole number of tracks.');
  }
  const recordingLookup = str('recording-lookup')?.toLowerCase();
  if (recordingLookup !== undefined && recordingLookup !== 'musicbrainz' && recordingLookup !== 'listenbrainz') {
    throw new CliUsageError(`Invalid --recording-lookup "${str('recording-lookup')}". Use musicbrainz or listenbrainz.`);
  }
  const unresolvedApple = unresolvedAppleAction(str('unresolved-apple'), bool('allow-unresolved-apple'));
  return {
    'no-tui': bool('no-tui'),
    handle: str('handle'),
    input: str('input'),
    'spotify-input': str('spotify-input'),
    'apple-input': str('apple-input'),
    'apple-daily-tracks': str('apple-daily-tracks'),
    'apple-library': str('apple-library'),
    'apple-raw-plays': bool('apple-raw-plays'),
    enrich: bool('enrich'),
    'apple-storefront': str('apple-storefront'),
    'musicbrainz-batch-size': batch === undefined ? undefined : Number(batch),
    'recording-lookup': recordingLookup,
    'listenbrainz-token': str('listenbrainz-token') ?? process.env.LISTENBRAINZ_TOKEN,
    'apple-artist-overrides': str('apple-artist-overrides'),
    'canonical-artists': bool('canonical-artists'),
    'artist-overrides': str('artist-overrides'),
    'allow-musicbrainz-gaps': bool('allow-musicbrainz-gaps'),
    'match-primary-artist': bool('match-primary-artist'),
    'apply-plan': str('apply-plan'),
    'tidy-fields': str('tidy-fields'),
    'spotify-export': str('spotify-export'),
    'tidy-artist-mbids': bool('tidy-artist-mbids'),
    'fill-artists': bool('fill-artists'),
    'unresolved-apple': unresolvedApple,
    'allow-unresolved-apple': unresolvedApple === 'allow',
    'youtube-input': str('youtube-input'),
    'songs-only': bool('songs-only'),
    'listenbrainz-input': str('listenbrainz-input'),
    'lastfm-user': str('lastfm-user'),
    'lastfm-api-key': str('lastfm-api-key') ?? process.env.LASTFM_API_KEY,
    mode: mode?.toLowerCase(),
    reverse: bool('reverse'),
    yes: bool('yes'),
    'dry-run': bool('dry-run'),
    'danger-zone': bool('danger-zone'),
    'stop-at-margin': bool('stop-at-margin'),
    fresh: bool('fresh'),
    'clear-cache': bool('clear-cache'),
    'clear-all-caches': bool('clear-all-caches'),
    'clear-credentials': bool('clear-credentials'),
    verbose: bool('verbose'),
    quiet: bool('quiet'),
    dev: bool('dev'),
    'non-interactive': bool('non-interactive'),
    'dedup-window': window === undefined ? undefined : Number(window),
    rocksky: bool('rocksky'),
  };
}

/** Flags a restart leaves out: one-off actions, starting over, and secrets Rex would store in plain text. */
const NOT_RESUMED = new Set<string>([
  'fresh', 'clear-cache', 'clear-all-caches', 'clear-credentials', 'lastfm-api-key', 'listenbrainz-token',
  // A subcommand rather than a flag, so it goes back before the flags.
  'tui',
  // Derived from --unresolved-apple, which is passed on.
  'allow-unresolved-apple',
]);

/**
 * The command that does this run again after the terminal restarts (OSC 7577,
 * which Rex reads), or null when it can't be done safely. Only what was
 * already confirmed skips its question: --yes is added once the person said yes.
 */
export function resumeCommand(
  args: CommandLineArgs,
  self: readonly string[] = selfCommand(),
  env: NodeJS.ProcessEnv = process.env,
): string[] | null {
  if (self.length === 0 || args['clear-cache'] || args['clear-all-caches'] || args['clear-credentials']) return null;
  // A key typed in or passed as a flag would have to be stored; one from the
  // environment comes back with the shell.
  if (args['lastfm-api-key'] && !env.LASTFM_API_KEY) return null;
  if (args['listenbrainz-token'] && !env.LISTENBRAINZ_TOKEN) return null;
  const flags: string[] = [];
  for (const [name, value] of Object.entries(args)) {
    if (NOT_RESUMED.has(name) || value === undefined || value === false) continue;
    if (name === 'unresolved-apple' && value === 'stop') continue; // the default, filled in by toArgs
    // With --lastfm-user, --input is the temporary file of this run's fetch: a
    // restart fetches again instead.
    if (name === 'input' && args['lastfm-user']) continue;
    // Likewise for a ListenBrainz fetch: its snapshot may be stale after a kill,
    // so a restart fetches again with the token from the environment.
    if (name === 'input' && args['listenbrainz-token'] && isListenBrainzSnapshot(String(value))) continue;
    flags.push(`--${name}`);
    if (value !== true) flags.push(String(value));
  }
  return [...self, ...(args.tui ? ['tui'] : []), ...flags];
}

/**
 * This program by absolute path, as it was started (a link such as an npm
 * bin keeps its name): the script itself when it can run, else node and the script.
 */
function selfCommand(): string[] {
  const script = process.argv[1] && path.resolve(process.argv[1]);
  if (!script) return [];
  // Windows has no execute bit (X_OK means F_OK there) and can't run a .js file.
  if (process.platform === 'win32') return [process.execPath, script];
  try {
    fs.accessSync(script, fs.constants.X_OK);
    return [script];
  } catch {
    return [process.execPath, script];
  }
}

function reportResumeCommand(args: CommandLineArgs): void {
  const argv = resumeCommand(args);
  if (argv) reportResume(argv);
}

/**
 * The person said yes: a restart goes ahead without asking again. Only for
 * import and tidy, whose plan a restart can safely work out again; commands
 * that delete records (deduplicate, polish, cleanup) and the Danger Zone ask
 * again after a restart, since the plan may differ from the one reviewed.
 */
function confirmedForResume(args: CommandLineArgs): void {
  if (args['danger-zone']) return;
  reportResumeCommand({ ...args, yes: true });
}

/** Whether the flags say what to do, rather than only how. */
function hasTask(args: CommandLineArgs): boolean {
  return Boolean(
    args.mode || args.input || args['spotify-input'] || args['apple-input'] || args['youtube-input'] ||
      args['listenbrainz-input'] || args['lastfm-user'] || args['clear-cache'] || args['clear-all-caches'] ||
      args['clear-credentials'],
  );
}

/**
 * Ask how to get Last.fm data: fetch it directly from the Last.fm API
 * (sets `lastfm-user`/`lastfm-api-key`, resolved to a temp CSV once the
 * import actually starts) or point at an already-exported CSV file.
 * When `optional` is true, a third choice skips Last.fm entirely.
 */
async function promptLastFmSource(args: CommandLineArgs, optional: boolean): Promise<void> {
  const choice = await select('Where should the Last.fm scrobbles come from?', [
    { value: 'api', label: 'Fetch them from Last.fm', hint: 'No export needed: your username and a free API key' },
    { value: 'csv', label: 'A CSV file', hint: 'An export from lastfmstats.com or similar' },
    ...(optional ? [{ value: 'skip', label: 'Skip Last.fm' }] : []),
  ]);
  if (choice === 'api') {
    const required = (what: string) => (answer: string) => (answer.trim() ? null : `Enter ${what}`);
    args['lastfm-user'] = (await input('Last.fm username:', { validate: required('your username') })).trim();
    args['lastfm-api-key'] = (
      await input('Last.fm API key (free: last.fm/api/account/create):', { mask: true, validate: required('the API key') })
    ).trim();
  } else if (choice === 'csv') {
    args.input = await promptPath('Last.fm CSV file:', 'csv');
  }
}

type MenuChoice = ImportMode | 'tidy' | 'clear-cache' | 'clear-credentials' | 'login' | 'logout' | 'accounts';

/**
 * Cleanup rewrites records in place, so "Publish to Teal" would be the wrong
 * question: ask what should happen to the plan instead.
 */
async function chooseCleanupOutcome(): Promise<boolean> {
  const outcome = await select<'preview' | 'rewrite'>('What should happen next?', [
    { value: 'preview', label: 'Preview the cleanup', hint: 'Show which records would be rewritten; nothing is written' },
    { value: 'rewrite', label: 'Rewrite the records', hint: 'Saves a backup of the originals first, then asks again' },
  ]);
  return outcome === 'preview';
}

/** What a person at the terminal is asked when malachite runs without arguments. */
export async function runInteractiveMode(): Promise<CommandLineArgs | null> {
  const choice = await select<MenuChoice>('Malachite: what would you like to do?', [
    ...MODES,
    { value: 'clear-cache', group: 'Maintenance', label: 'Clear cache', hint: 'Forget cached Teal records' },
    { value: 'clear-credentials', group: 'Maintenance', label: 'Delete old saved app password', hint: 'Saved by versions before browser sign-in' },
    { value: 'login', group: 'Account', label: 'Sign in', hint: 'Opens your browser' },
    { value: 'accounts', group: 'Account', label: 'List signed-in accounts' },
    { value: 'logout', group: 'Account', label: 'Sign out' },
  ]);
  if (choice === 'login' || choice === 'logout' || choice === 'accounts') {
    await runAccountCommand(oauth, spec.name, { [choice]: true });
    return null;
  }
  if (choice === 'clear-cache' || choice === 'clear-credentials') return { [choice]: true };
  if (choice === 'tidy') {
    return { mode: choice, 'dry-run': (await chooseOutcome('Teal', { file: false })) === 'preview' };
  }

  const mode: ImportMode = choice;
  const args: CommandLineArgs = { mode };
  const needs = malachiteModeNeeds(mode);
  if (mode === 'combined') {
    await promptLastFmSource(args, true);
    args['spotify-input'] = (await promptPath('Spotify export (Enter to skip):', 'json', { optional: true })) || undefined;
    args['apple-input'] = (await promptPath('Apple Music Play Activity CSV (Enter to skip):', 'csv', { optional: true })) || undefined;
  } else if (needs.lastfm) {
    await promptLastFmSource(args, false);
  } else if (mode === 'spotify') {
    args.input = await promptPath('Spotify export, a file or folder:', 'json');
  } else if (mode === 'apple') {
    args.input = await promptPath('Apple Music Play Activity CSV:', 'csv');
  } else if (mode === 'youtube') {
    args.input = await promptPath('YouTube Music JSON export, a file or folder:', 'json');
  } else if (mode === 'listenbrainz') {
    args.input = await promptPath('ListenBrainz export (.zip, folder, or .json/.jsonl):', 'listenbrainz');
  }
  if (mode === 'apple' || args['apple-input']) {
    args['apple-daily-tracks'] =
      (await promptPath('"Play History Daily Tracks" CSV, which fills in missing artists (Enter to skip):', 'csv', { optional: true })) || undefined;
    args['apple-library'] =
      (await promptPath('"Library.xml" or "Apple Music Library Tracks.json(.zip)", which fills in artists, lengths and albums (Enter to skip):', 'apple-library', { optional: true })) || undefined;
  }
  if (mode === 'combined') {
    args['youtube-input'] = (await promptPath('YouTube Music export (Enter to skip):', 'json', { optional: true })) || undefined;
    args['listenbrainz-input'] = (await promptPath('ListenBrainz export (Enter to skip):', 'listenbrainz', { optional: true })) || undefined;
  }
  if (mode === 'youtube' || mode === 'combined') {
    args['songs-only'] = await confirm(
      'Only import songs from YouTube\'s auto-generated "- Topic" channels? (drops podcasts and videos, and music artists uploaded themselves)',
      false,
    );
  }

  if (mode === 'cleanup') {
    args['dry-run'] = await chooseCleanupOutcome();
  } else if (mode !== 'deduplicate') {
    args['dry-run'] = (await chooseOutcome('Teal', { file: false })) === 'preview';
  }
  if (needs.files) args.reverse = await confirm('Import the newest records first?', false);
  if (mode !== 'cleanup') {
    args.rocksky = await confirm(
      mode === 'deduplicate' ? 'Also remove duplicate Rocksky scrobbles?' : 'Also cross-post to Rocksky (app.rocksky.scrobble)?',
      false,
    );
  }
  // Choosing "Publish" stands in for confirming an import. Modes that delete
  // records still ask once the plan has been shown.
  if (needs.files) args.yes = true;
  return args;
}

/**
 * Write tidy changes to Teal, paced to the write budget, and report how it
 * went. A fresh tidy and --apply-plan both end here.
 */
async function writeTidyChanges(client: Client, changes: TidyChange[]): Promise<void> {
  // An UPDATE costs 2 points: Bluesky's PDS allows 5,000 an hour and
  // 35,000 a day. Tidy paces at 80% of the daily budget (~14,000 updates a
  // day), leaving the rest for other writes such as live scrobbles.
  const days = (changes.length * 2) / (35_000 * 0.8);
  if (days > 1) {
    log.info(`Paced to the daily write budget this takes about ${days.toFixed(1)} days (~14,000 updates a day); leave it running.`);
  }
  const result = await applyTidyPlan(client, { changes }, {
    onProgress: (done, total) => {
      log.progress(`Updated ${done.toLocaleString()} / ${total.toLocaleString()}…`);
      reportWorking(`Tidy: ${done.toLocaleString()} / ${total.toLocaleString()} updated`, percentOf(done, total));
    },
    ...terminalWaitCallbacks(),
    limiter: createWriteLimiter(client.assertDid),
    signal: cancelSignal(),
  });
  if (result.cancelled) {
    const left = changes.length - result.updated - result.failed;
    log.warn(`Tidy stopped by user: ${result.updated.toLocaleString()} updated, ${left.toLocaleString()} left. Run the same command again to continue.`);
    reportCancelled(`Tidy stopped: ${result.updated.toLocaleString()} updated, ${left.toLocaleString()} left`);
  } else {
    log.success(`Updated ${result.updated.toLocaleString()} record(s) in Teal.`);
    reportOutcome(`Tidy: ${result.updated.toLocaleString()} record(s) updated` +
      (result.failed > 0 ? `, ${result.failed.toLocaleString()} failed` : ''));
  }
  if (result.failed > 0) {
    log.warn(`${result.failed.toLocaleString()} update(s) failed (changed since the plan, or rejected); run the same command again to retry them.`);
  }
}

/** An Apple Music play that would be published without an artist. */
function isUnattributedApplePlay(record: PlayRecord): boolean {
  return !record.artists?.length && record.musicServiceUri.toLowerCase().includes('music.apple.com');
}

/** Save skipped Apple plays as JSON Lines in the logs directory; returns the path. */
function writeUnresolvedApplePlays(records: PlayRecord[]): string {
  const dir = getMalachiteLogsDir();
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `unresolved-apple-${new Date().toISOString().replace(/[:.]/g, '-')}.jsonl`);
  const lines = records.map(record => JSON.stringify({
    playedTime: record.playedTime,
    trackName: record.trackName,
    releaseName: record.releaseName,
    duration: record.duration,
    isrc: record.isrc,
    originUri: record.originUri,
  }));
  fs.writeFileSync(file, lines.join('\n') + '\n');
  return file;
}

/** One reporter per run, shared by every MusicBrainz client it creates. */
const musicBrainzReporter = createMusicBrainzReporter();

/**
 * Storefronts for Apple catalogue lookups: --apple-storefront, else the
 * countries in --apple-daily-tracks (most-played first), else the core's US.
 */
function appleStorefronts(args: CommandLineArgs): string[] | undefined {
  const flag = args['apple-storefront'];
  let storefronts: string[] | undefined;
  let source = '';
  if (flag) {
    storefronts = flag.split(',').map(code => code.trim().toUpperCase()).filter(Boolean);
    source = '--apple-storefront';
  } else if (args['apple-daily-tracks']) {
    try {
      storefronts = detectAppleStorefronts(args['apple-daily-tracks']);
      source = 'Apple Music - Play History Daily Tracks';
    } catch (err) {
      log.warn(`Could not read storefronts from ${args['apple-daily-tracks']}: ${(err as Error).message}`);
    }
  }
  if (storefronts?.length) {
    log.info(`Apple catalogue storefronts: ${storefronts.join(', ')} (from ${source}); a play's own storefront is tried first`);
    return storefronts;
  }
  log.info('Apple catalogue storefront: US (pass --apple-storefront to choose)');
  return undefined;
}

/** The artist resolver for --canonical-artists, backed by the disk cache. */
function createArtistResolver(args: CommandLineArgs): MusicBrainzArtistResolver {
  const overridesFile = args['artist-overrides'];
  const overrides = overridesFile ? readArtistOverrides(overridesFile) : undefined;
  if (overrides && overridesFile) log.info(`Artist overrides: ${formatLocaleNumber(overrides.size)} spelling(s) from ${fileLink(overridesFile)}`);
  return new MusicBrainzArtistResolver({
    userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
    cache: createMusicBrainzArtistCache(getMalachiteCacheDir()),
    ...(overrides ? { overrides } : {}),
    onAttemptFailed: musicBrainzReporter.onAttemptFailed,
    signal: cancelSignal(),
  });
}

/**
 * The recording lookup for tidy and --enrich: MusicBrainz, or with
 * --recording-lookup listenbrainz the ListenBrainz mapper, which hands what it
 * can't take (plays with no artist) to MusicBrainz.
 */
function createRecordingClient(args: CommandLineArgs): RecordingLookupClient {
  const userAgent = `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`;
  const musicBrainz = new MusicBrainzClient({
    userAgent,
    matchCache: createMusicBrainzCache(getMalachiteCacheDir()),
    recordingBatchSize: args['musicbrainz-batch-size'],
    onAttemptFailed: musicBrainzReporter.onAttemptFailed,
  });
  if ((args['recording-lookup'] ?? 'musicbrainz') === 'musicbrainz') return musicBrainz;
  const token = args['listenbrainz-token'];
  if (!token) {
    throw new CliUsageError(
      '--recording-lookup listenbrainz needs a ListenBrainz user token: pass --listenbrainz-token ' +
      'or set LISTENBRAINZ_TOKEN (free, see https://listenbrainz.org/settings/).'
    );
  }
  return new ListenBrainzRecordingClient({
    token,
    userAgent,
    matchCache: createListenBrainzLookupCache(getMalachiteCacheDir()),
    fallback: musicBrainz,
    onAttemptFailed: musicBrainzReporter.onAttemptFailed,
  });
}

/** Artist names MusicBrainz couldn't be asked about this run. */
let musicBrainzUnansweredNames = 0;

/** `--fill-artists`: MusicBrainz lookups for records with no artist, as `--enrich` does on import. */
async function fillMissingArtists(
  values: PlayRecord[],
  args: CommandLineArgs,
  recordingClient: RecordingLookupClient,
  reporter: ReturnType<typeof createMusicBrainzReporter>,
): Promise<{ records: PlayRecord[]; unavailable: number }> {
  const gaps = values.filter(value => !value.artists?.length).length;
  if (gaps === 0) {
    log.info('Every record already has an artist — nothing to look up.');
    return { records: values, unavailable: 0 };
  }
  log.section('Filling Missing Artists');
  log.info(
    `Looking up ${formatLocaleNumber(gaps)} record(s) with no artist. ` +
    `MusicBrainz allows one request per second, so this will take a while.`
  );
  // Only the artists come back from the lookup: release, recording, ISRC and
  // duration stay with the tidy steps, which check the release title first.
  const result = await fillMissingArtistsWith(values, async (records) => {
    // Ctrl+C stops the pass; the plan then covers what was looked up so far.
    const failuresBefore = recordingClient.unavailableCount;
    const enriched = await enrichWithMusicBrainz(records, {
      userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
      recordingClient,
      signal: cancelSignal(),
      // Records still without an artist are left as they are, not dropped.
      allowUnresolvedApple: true,
      onAttemptFailed: reporter.onAttemptFailed,
      onMusicBrainzEvent: reporter.onEvent,
      onAppleCatalogProgress: reporter.onAppleCatalog,
      appleCatalogCache: createAppleCatalogCache(getMalachiteCacheDir()),
      appleCatalogStorefronts: appleStorefronts(args),
    });
    return { records: enriched.records, unavailable: recordingClient.unavailableCount - failuresBefore };
  });
  log.success(`Filled in artists for ${formatLocaleNumber(result.filled)} record(s)`);
  return { records: result.records, unavailable: result.unavailable };
}

/**
 * Rewrite artists to their MusicBrainz names, logging each lookup step.
 * `compareOnly`: the names are only used for comparison, not published.
 */
async function canonicalizeWithLog(
  records: PlayRecord[],
  resolver: MusicBrainzArtistResolver,
  compareOnly = false
): Promise<PlayRecord[]> {
  const result = await canonicalizeArtists(records, resolver, musicBrainzReporter.onEvent);
  log.success(
    `Canonical artist names: ${formatLocaleNumber(result.resolved)} of ${formatLocaleNumber(result.spellings)} ` +
    `spelling(s) resolved, ${formatLocaleNumber(result.changed)} record(s) ` +
    (compareOnly ? 'compared under their MusicBrainz name' : 'rewritten')
  );
  if (result.unavailable > 0) {
    musicBrainzUnansweredNames += result.unavailable;
    log.warn(
      `${formatLocaleNumber(result.unavailable)} lookup(s) failed because MusicBrainz could not be reached; ` +
      `those names are left as they are. Running again later will retry them.`
    );
  }
  return result.records;
}

async function main({ values }: { values: CliValues }, fullScreen: boolean): Promise<void> {
  if (await runAccountCommand(oauth, spec.name, values)) return;
  let lastfmTempFile: string | null = null;
  let listenbrainzTempFile: string | null = null;
  try {
    registerKillswitch();
    let args: CommandLineArgs = { ...toArgs(values), tui: fullScreen };
    await startTui(fullScreen ? { fullScreen, title: 'Malachite' } : {});

    if (!hasTask(args)) {
      if (isNonInteractive()) {
        throw new CliUsageError('Nothing to do: pass -i <export> (with -m <mode>), -m deduplicate, or --login.');
      }
      const chosen = await runInteractiveMode();
      if (!chosen) return;
      // Flags such as -v still apply to what was chosen.
      args = { ...args, ...chosen };
    }
    reportResumeCommand(args);

    const cfg = config as Config;
    let client: Client | null = null;

    if (args.dev) {
      log.setLevel(LogLevel.DEBUG);
      log.enableFileLogging(getMalachiteLogsDir(), 'malachite');
      const logFile = log.getLogFile();
      log.info(logFile ? `Development mode: debug output, also written to ${fileLink(logFile)}` : 'Development mode: debug output (the log file could not be created)');
      log.blank();
    }

    if (args['clear-all-caches']) {
      log.section('Clear All Caches');
      clearAllCaches();
      log.success('All caches cleared successfully');
      return;
    }

    if (args['clear-credentials']) {
      log.section('Delete Old Saved App Password');
      if (hasStoredCredentials()) {
        const info = getCredentialsInfo();
        if (info) {
          log.info(`Saved credentials for: ${info.handle}`);
          log.info(`Created: ${new Date(info.createdAt).toLocaleString()}`);
          log.info(`Last used: ${new Date(info.lastUsedAt).toLocaleString()}`);
        }
        clearCredentials();
        log.success('Deleted the saved app password. You can also revoke it in your account settings.');
      } else {
        log.info('No saved app password found');
      }
      return;
    }

    if (args['clear-cache']) {
      log.section('Clear Cache');
      // The cache is keyed by DID; no sign-in is needed to find it.
      let did: string | undefined;
      if (args.handle) {
        did = (await resolveIdentity(args.handle)).did;
      } else {
        const accounts = await listAccounts();
        if (accounts.length !== 1) {
          throw new CliUsageError('--clear-cache needs --handle to choose whose cache to clear.');
        }
        did = accounts[0]!.did;
      }
      clearCache(did);
      log.success(`Cache cleared for ${args.handle ?? did} (${did})`);
      return;
    }

    const mode = validateMode(args.mode || 'lastfm');
    const dryRun = args['dry-run'] ?? false;

    log.debug(`Mode: ${mode}`);
    log.debug(`Dry run: ${dryRun}`);
    log.debug(`Log level: ${args.verbose ? 'DEBUG' : args.quiet ? 'WARN' : 'INFO'}`);

    // Fetch directly from the Last.fm API instead of reading --input, if requested.
    if (!args.input && args['lastfm-user'] && (mode === 'lastfm' || mode === 'sync' || mode === 'combined')) {
      if (!args['lastfm-api-key']) {
        throw new Error('--lastfm-user requires --lastfm-api-key (or the LASTFM_API_KEY env var). Get a free key at https://www.last.fm/api/account/create');
      }
      log.section('Fetching from Last.fm');
      log.progress(`Fetching scrobbles for ${args['lastfm-user']}…`);
      lastfmTempFile = await fetchLastFmToTempFile(args['lastfm-user'], args['lastfm-api-key'], {
        onProgress: (p) => {
          log.progress(`  Page ${p.page}/${p.totalPages} — ${formatLocaleNumber(p.fetched)} scrobble(s) so far…`);
          reportWorking(`Last.fm: page ${p.page} / ${p.totalPages}`, percentOf(p.page, p.totalPages));
        },
      });
      args.input = lastfmTempFile;
      log.success('Fetched scrobbles from Last.fm');
    }

    // Fetch directly from ListenBrainz with the user token, if no export was given.
    // The token is the same one --recording-lookup listenbrainz uses.
    if (!args.input && mode === 'listenbrainz' && args['listenbrainz-token']) {
      log.section('Fetching from ListenBrainz');
      log.progress('Fetching listens with your ListenBrainz token…');
      listenbrainzTempFile = await fetchListenBrainzToFile(args['listenbrainz-token'], {
        onProgress: (p) => {
          log.progress(`  Page ${p.page} — ${formatLocaleNumber(p.fetched)} listen(s) so far…`);
          reportWorking(`ListenBrainz: page ${p.page}`);
        },
        onDropped: (count) => {
          log.warn(`${formatLocaleNumber(count)} listen(s) from ListenBrainz were left out: they had no usable timestamp, track or artist name, so they cannot be imported.`);
        },
      });
      args.input = listenbrainzTempFile;
      log.success('Fetched listens from ListenBrainz');
    }

    if (mode === 'combined') {
      if (!args.input && !args['spotify-input'] && !args['apple-input'] && !args['youtube-input'] && !args['listenbrainz-input']) {
        throw new Error('Combined mode requires at least one input file (--input, --spotify-input, --apple-input, --youtube-input, --listenbrainz-input)');
      }
    } else if (mode === 'listenbrainz' && !args.input) {
      throw new Error('-m listenbrainz needs --input <file>, or a token (--listenbrainz-token or LISTENBRAINZ_TOKEN) to fetch listens.');
    } else if (mode !== 'deduplicate' && mode !== 'polish' && mode !== 'cleanup' && mode !== 'tidy' && !args.input) {
      throw new Error('Missing required argument: --input <path>');
    }

    if (mode === 'deduplicate') {
      client = await authenticate(args.handle);
      if (args.rocksky) await ensureRockskyAccess(client, dryRun);
      log.section('Remove Duplicate Records');
      const windowLabel = args['dedup-window']
        ? `${args['dedup-window']}s (custom)`
        : `${(DEFAULT_DEDUP_WINDOW_MS / 1000).toFixed(0)}s (default)`;
      log.info(`Scanning for duplicates within a ±${windowLabel} window...`);
      log.blank();

      // 1. Build a read-only plan first — never touch the live repo until the
      //    user has reviewed the preview (mirrors `polish`).
      const dedupResolver = args['canonical-artists'] ? createArtistResolver(args) : undefined;
      const windowOpts = args['dedup-window'] ? { windowMs: args['dedup-window'] * 1000 } : {};
      const plan = await analyzeDuplicates(client, cfg, {
        ...windowOpts,
        // TODO: probably the right default (see DedupPlanOptions.matchPrimaryArtist).
        matchPrimaryArtist: args['match-primary-artist'] ?? false,
        ...(dedupResolver
          ? {
              canonicalize: async (values: PlayRecord[]) => {
                log.section('Canonical Artist Names');
                log.info('Artist names are compared by their MusicBrainz names; records are not changed.');
                const canonical = await canonicalizeWithLog(values, dedupResolver, true);
                log.blank();
                return canonical;
              },
            }
          : {}),
      });
      displayDedupPlan(plan);
      if (dedupResolver) {
        const bySpelling = plan.groups.filter(group =>
          new Set([group.keep, ...group.remove].map(r => r.value.artists?.[0]?.artistName ?? '')).size > 1);
        if (bySpelling.length > 0) {
          log.info(
            `${formatLocaleNumber(bySpelling.length)} of these group(s) differ in how the artist is written ` +
            `and were only found through --canonical-artists.`
          );
          log.blank();
        }
      }

      // Rocksky scrobbles get their own plan: a teal play and its rocksky
      // cross-post are the same listen in two collections, not duplicates.
      let rockskyPlan: Awaited<ReturnType<typeof analyzeRockskyDuplicates>> | null = null;
      if (args.rocksky) {
        log.section('Rocksky Duplicates');
        rockskyPlan = await analyzeRockskyDuplicates(client, windowOpts);
        displayDedupPlan(rockskyPlan);
      }
      const rockskyDuplicates = rockskyPlan?.totalDuplicates ?? 0;

      if (plan.totalDuplicates === 0 && rockskyDuplicates === 0) {
        log.success('No duplicates found — your records are clean.');
        reportOutcome('No duplicates found');
        return;
      }
      const dedupPlanFile = writeDedupPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per group: the copy kept, the copies removed): ${fileLink(dedupPlanFile)}`);
      log.blank();

      if (dryRun) {
        log.info('DRY RUN: No records were actually removed.');
        log.info('Remove --dry-run flag to actually delete duplicates.');
        return;
      }

      // 2. Confirm before any deletion.
      if (!args.yes) {
        log.warn(`This will permanently delete ${plan.totalDuplicates.toLocaleString()} duplicate record(s) from Teal.`);
        if (rockskyDuplicates > 0) {
          log.warn(`It will also delete ${rockskyDuplicates.toLocaleString()} duplicate Rocksky scrobble(s).`);
        }
        log.info(`The richer copy of each group (MusicBrainz IDs, ISRC, duration) is kept; the rest are removed.`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Deduplicate mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        if (!(await confirm('Are you sure you want to continue?', false))) {
          log.info('Duplicate removal cancelled by user.');
          await exit(0);
        }
      }

      // 3. Execute the reviewed plan.
      if (plan.totalDuplicates > 0) {
        const removed = await removeDuplicateRecords(client, plan, (n) => { log.progress(`Removed ${n.toLocaleString()} / ${plan.totalDuplicates.toLocaleString()}…`); reportWorking(`Removing duplicates: ${n.toLocaleString()} / ${plan.totalDuplicates.toLocaleString()}`, percentOf(n, plan.totalDuplicates)); }, killswitchSignal(), { ...terminalWaitCallbacks(), limiter: createWriteLimiter(client.assertDid) });
        if (isImportCancelled()) {
          log.warn(`Duplicate removal stopped by user: ${removed.toLocaleString()} of ${plan.totalDuplicates.toLocaleString()} removed.`);
          reportCancelled(`Stopped: ${removed.toLocaleString()} of ${plan.totalDuplicates.toLocaleString()} duplicates removed`);
          return;
        }
        log.success(`Removed ${removed.toLocaleString()} duplicate records from Teal.`);
        reportOutcome(`Removed ${removed.toLocaleString()} duplicate record(s)`);
      }
      if (rockskyPlan && rockskyDuplicates > 0) {
        const removed = await removeDuplicateRecords(client, rockskyPlan, (n) => { log.progress(`Removed ${n.toLocaleString()} / ${rockskyDuplicates.toLocaleString()}…`); reportWorking(`Removing Rocksky duplicates: ${n.toLocaleString()} / ${rockskyDuplicates.toLocaleString()}`, percentOf(n, rockskyDuplicates)); }, killswitchSignal(), { ...terminalWaitCallbacks(), limiter: createWriteLimiter(client.assertDid) });
        if (isImportCancelled()) {
          log.warn(`Rocksky duplicate removal stopped by user: ${removed.toLocaleString()} of ${rockskyDuplicates.toLocaleString()} removed.`);
          reportCancelled(`Stopped: ${removed.toLocaleString()} of ${rockskyDuplicates.toLocaleString()} Rocksky duplicates removed`);
          return;
        }
        log.success(`Removed ${removed.toLocaleString()} duplicate Rocksky scrobbles.`);
      }
      return;
    }

    if (mode === 'tidy' && args['apply-plan']) {
      client = await authenticate(args.handle);
      log.section('Apply Saved Tidy Plan');
      if (args['tidy-fields'] || args['fill-artists'] || args['tidy-artist-mbids'] || args['spotify-export']) {
        log.warn('Planning options (--tidy-fields, --fill-artists, --tidy-artist-mbids, --spotify-export) are ignored with --apply-plan: the plan is already made.');
      }
      const changes = await readTidyPlanFile(args['apply-plan'], client.assertDid);
      if (changes.length === 0) {
        log.success('The plan has no changes.');
        reportOutcome('Nothing to tidy');
        return;
      }
      log.info(`Read ${changes.length.toLocaleString()} change(s) from ${fileLink(args['apply-plan'])}`);
      log.info('Reading the repository to skip changes already applied or changed since the plan...');
      // A fresh CAR read, not the cache: the CIDs must be the repository's now.
      const current = new Map(
        (await fetchAllRecords(client, cfg))
          .filter(record => record.uri.includes(`/${RECORD_TYPE}/`))
          .map(record => [record.uri, { cid: record.cid, value: record.value }] as const),
      );
      const split = splitPendingTidyChanges(changes, current);
      log.info(`${split.pending.length.toLocaleString()} to apply, ${split.applied.toLocaleString()} already applied, ${split.changed.toLocaleString()} changed since the plan and ${split.missing.toLocaleString()} deleted (the last two are left alone).`);
      if (split.pending.length === 0) {
        log.success('Nothing left to apply.');
        reportOutcome('Saved tidy plan: nothing left to apply');
        return;
      }
      if (dryRun) {
        log.info('DRY RUN: nothing was written to Teal.');
        reportOutcome(`Saved tidy plan: ${split.pending.length.toLocaleString()} record(s) would change`);
        return;
      }
      if (!args.yes) {
        log.warn(`This will update ${split.pending.length.toLocaleString()} record(s) in Teal in place (same rkeys).`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Tidy mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        if (!(await confirm('Are you sure you want to continue?', false))) {
          log.info('Tidy cancelled by user.');
          reportCancelled('Tidy cancelled');
          await exit(0);
        }
        confirmedForResume(args);
      }
      await writeTidyChanges(client, split.pending);
      return;
    }

    if (mode === 'tidy') {
      // --spotify-export on its own runs only play-start: the other fields make
      // MusicBrainz lookups across the whole library, which the export doesn't need.
      const fields = args['spotify-export'] && !args['tidy-fields']
        ? new Set<TidyField>(['play-start'])
        : parseTidyFields(args['tidy-fields']);
      if (fields.has('play-start') && !args['spotify-export']) {
        throw new CliUsageError('--tidy-fields play-start needs --spotify-export <file>: ms_played is only in the Spotify export.');
      }
      // Read before signing in, so a bad path fails at once.
      const playStarts = args['spotify-export'] ? parseSpotifyJson(args['spotify-export']) : undefined;
      // Checked before signing in, so a missing ListenBrainz token fails at once.
      const recordingClient = createRecordingClient(args);
      client = await authenticate(args.handle);

      log.section('Tidy Existing Records');
      log.info(`Planning: ${[...fields].join(', ')}`);
      if (args['fill-artists'] && !fields.has('artists')) {
        log.warn('--fill-artists does nothing unless artists is in --tidy-fields.');
      }
      if (args['spotify-export'] && !fields.has('play-start')) {
        log.warn('--spotify-export does nothing unless play-start is in --tidy-fields.');
      }
      // Legacy fm.teal.alpha records are polish's job; tidy only fixes current ones.
      const existing = (await fetchAllRecords(client, cfg))
        .filter(record => record.uri.includes(`/${RECORD_TYPE}/`));
      const plan = await buildTidyPlan(existing, {
        fields,
        playStarts,
        artistMbidOnly: args['tidy-artist-mbids'] ?? false,
        artistFiller: args['fill-artists']
          ? (values) => fillMissingArtists(values, args, recordingClient, musicBrainzReporter)
          : undefined,
        artistResolver: createArtistResolver(args),
        recordingClient,
        releaseResolver: new MusicBrainzReleaseResolver({
          userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
          cache: createReleaseTitleCache(getMalachiteCacheDir()),
          onAttemptFailed: musicBrainzReporter.onAttemptFailed,
          signal: cancelSignal(),
        }),
        recordingReleases: new MusicBrainzRecordingReleases({
          userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
          cache: createRecordingReleasesCache(getMalachiteCacheDir()),
          onAttemptFailed: musicBrainzReporter.onAttemptFailed,
          signal: cancelSignal(),
        }),
        signal: cancelSignal(),
        onEvent: musicBrainzReporter.onEvent,
      });
      displayTidyPlan(plan, dryRun);
      if (plan.changes.length === 0) {
        log.success('Nothing to tidy — your records are already clean.');
        reportOutcome('Nothing to tidy');
        return;
      }
      const planFile = writeTidyPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per record, before/after): ${fileLink(planFile)}`);

      if (dryRun) {
        log.info('DRY RUN: nothing was written to Teal.');
        log.info('Remove --dry-run to apply the plan.');
        reportOutcome(`Tidy preview: ${plan.changes.length.toLocaleString()} record(s) would change`);
        return;
      }

      if (!args.yes) {
        log.warn(`This will update ${plan.changes.length.toLocaleString()} record(s) in Teal in place (same rkeys).`);
        log.info(`Review the plan first: ${fileLink(planFile)}`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Tidy mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        if (!(await confirm('Are you sure you want to continue?', false))) {
          log.info('Tidy cancelled by user.');
          log.info(`To apply this plan later without planning again: ${spec.name} -m tidy --apply-plan "${planFile}"`);
          reportCancelled('Tidy cancelled');
          await exit(0);
        }
        confirmedForResume(args);
      }

      await writeTidyChanges(client, plan.changes);
      return;
    }

    if (mode === 'polish') {
      client = await authenticate(args.handle);
      if (args.rocksky) await ensureRockskyAccess(client, dryRun);

      // With --rocksky, polish also cross-posts teal plays rocksky is missing.
      // It runs last so that it reads the migrated collection.
      const polishClient = client;
      const crossPostTealPlays = async () => {
        if (!args.rocksky) return;
        const teal = await fetchAllRecords(polishClient, cfg);
        await crossPostToRocksky(polishClient, teal.map((rec) => rec.value), {
          dryRun,
          yes: args.yes ?? false,
          dangerZone: args['danger-zone'] ?? false,
        });
      };

      log.section('Polish Legacy Scrobbles');
      log.info(`Migrates legacy ${LEGACY_RECORD_TYPE} records into ${RECORD_TYPE}.`);
      log.info('(No, this is not a Polish-language version of Malachite — it polishes your scrobble history.)');
      log.blank();

      const plan = await analyzeLegacyRecords(client);
      displayPolishPlan(plan, dryRun);

      if (plan.legacyTotal === 0) {
        log.success(args.rocksky ? 'No legacy records to migrate.' : 'No legacy records to migrate — nothing to do!');
        reportOutcome('No legacy records to migrate');
        await crossPostTealPlays();
        return;
      }

      const polishPlanFile = writePolishPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per legacy record: backfill or delete): ${fileLink(polishPlanFile)}`);
      log.blank();

      if (dryRun) {
        log.info('Remove --dry-run to run the migration for real.');
        await crossPostTealPlays();
        return;
      }

      if (!args.yes) {
        log.warn(`This will backfill ${plan.toBackfill.length.toLocaleString()} record(s) into ${RECORD_TYPE}`);
        log.warn(`and permanently delete ${plan.legacyTotal.toLocaleString()} legacy ${LEGACY_RECORD_TYPE} record(s).`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Polish mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        if (!(await confirm('Are you sure you want to continue?', false))) {
          log.info('Migration cancelled by user.');
          await exit(0);
        }
        log.blank();
      }

      await migrateLegacyRecords(client, plan, false);
      if (isImportCancelled()) {
        log.warn('Migration stopped by user. Run polish again to continue.');
        reportCancelled('Polish stopped');
        return;
      }
      log.success('Migration complete!');
      reportOutcome('Polish complete');

      try {
        await client.call(com.atproto.repo.createRecord.main as any, {
          repo: client.assertDid,
          collection: 'click.croft.toolkit.use',
          record: {
            $type: 'click.croft.toolkit.use',
            tool: {
              $type: 'click.croft.tools.malachite',
              recordsImported: plan.legacyTotal,
              mode: 'polish',
            },
            createdAt: new Date().toISOString()
          }
        });
      } catch (err) {
        log.warn(`Failed to log toolkit usage: ${(err as Error).message}`);
      }
      await crossPostTealPlays();
      return;
    }

    if (mode === 'cleanup') {
      client = await authenticate(args.handle);

      log.section('Clean Up Imported Artist Names');
      log.info(`Rewrites ${RECORD_TYPE} records whose artist still carries YouTube's "- Topic" channel suffix.`);
      log.info('Each record keeps its key, so the fix never re-dates or duplicates a play.');
      log.blank();

      const plan = await analyzeArtistNames(client);
      displayCleanupPlan(plan, dryRun);

      if (plan.changes.length === 0) {
        log.success('Nothing to clean up — no artist names carry a YouTube channel suffix.');
        reportOutcome('Nothing to clean up');
        return;
      }

      if (dryRun) {
        log.info('Nothing was written. Run again to apply this plan: drop --dry-run, or choose "Rewrite the records" from the menu.');
        return;
      }

      if (!args.yes) {
        log.warn(`This will rewrite ${plan.changes.length.toLocaleString()} record(s) in place.`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Cleanup mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        if (!(await confirm('Are you sure you want to continue?', false))) {
          log.info('Cleanup cancelled by user.');
          await exit(0);
        }
        log.blank();
      }

      // Refuse to rewrite without a copy of the originals.
      let backupPath: string;
      try {
        backupPath = writeCleanupBackup(plan);
      } catch (err) {
        throw new Error(`Could not save a backup before rewriting: ${(err as Error).message}`);
      }
      log.info(`Originals of ${plan.changes.length.toLocaleString()} record(s) saved to ${fileLink(backupPath)}`);
      log.blank();

      const result = await applyArtistCleanup(client, plan, {
        onProgress: (done, total) => {
          log.progress(`  Cleaned ${done.toLocaleString()} / ${total.toLocaleString()}…`);
          reportWorking(`Cleaning artist names: ${done.toLocaleString()} / ${total.toLocaleString()}`, percentOf(done, total));
        },
        ...terminalWaitCallbacks(),
        signal: killswitchSignal(),
      });

      if (isImportCancelled()) {
        log.warn(`Cleanup stopped by user: ${result.updated.toLocaleString()} of ${plan.changes.length.toLocaleString()} artist name(s) cleaned. Run -m cleanup again to continue.`);
        reportCancelled(`Stopped: ${result.updated.toLocaleString()} of ${plan.changes.length.toLocaleString()} artist names cleaned`);
        return;
      }
      log.success(`Cleaned ${result.updated.toLocaleString()} artist name(s).`);
      reportOutcome(`Cleaned ${result.updated.toLocaleString()} artist name(s)`);
      if (result.failed > 0) {
        log.warn(`${result.failed.toLocaleString()} record(s) failed — run -m cleanup again to retry them.`);
      }
      log.info('If a fix made a play match one imported from another source, run -m deduplicate to fold them together.');
      return;
    }

    client = await authenticate(args.handle);
    log.debug('Authentication successful');
    if (args.rocksky) await ensureRockskyAccess(client, dryRun);

    log.section('Loading Records');
    let records: PlayRecord[];
    // Set by a Spotify import, which checks the existing records for plays
    // still at their end time before publishing (see below).
    let spotifyExportRows: SpotifyRecord[] | undefined;
    let rawRecordCount: number;
    const isDebug = log.getLevel() <= LogLevel.DEBUG;
    const artistResolver = args['canonical-artists'] ? createArtistResolver(args) : undefined;

    if (mode === 'combined') {
      log.info('Merging multiple exports...');
      records = await parseCombinedExports({
        lastfm: args.input,
        spotify: args['spotify-input'],
        apple: args['apple-input'],
        appleDailyTracks: args['apple-daily-tracks'],
        appleLibrary: args['apple-library'],
        appleRawPlays: args['apple-raw-plays'],
        youtube: args['youtube-input'],
        listenbrainz: args['listenbrainz-input'],
        // TODO: probably the right default (see mergePlayRecords' matchPrimaryArtist).
        matchPrimaryArtist: args['match-primary-artist'],
      }, cfg, isDebug, { songsOnly: args['songs-only'] }, artistResolver
        ? async (sourceRecords) => {
            log.section('Canonical Artist Names (before merging)');
            const canonical = await canonicalizeWithLog(sourceRecords, artistResolver);
            log.blank();
            return canonical;
          }
        : undefined);
      rawRecordCount = records.length;
    } else if (mode === 'spotify') {
      log.info('Importing from Spotify export...');
      const spotifyRecords = parseSpotifyJson(args.input!);
      spotifyExportRows = spotifyRecords;
      rawRecordCount = spotifyRecords.length;
      records = spotifyRecords.map(record => convertSpotifyToPlayRecord(record, cfg, isDebug)).filter((r): r is PlayRecord => r !== null);
    } else if (mode === 'apple') {
      log.info('Importing from Apple Music export...');
      const parsedAppleRecords = parseAppleMusicCsv(args.input!, { rawPlays: args['apple-raw-plays'] });
      rawRecordCount = parsedAppleRecords.length;
      const appleArtists = args['apple-daily-tracks']
        ? parseAppleMusicDailyTracksCsv(args['apple-daily-tracks'])
        : undefined;
      const appleRecords = args['apple-library']
        ? applyAppleLibrary(parsedAppleRecords, args['apple-library'], appleArtists)
        : parsedAppleRecords;
      records = convertAppleMusicRecords(appleRecords, appleArtists);
    } else if (mode === 'youtube') {
      log.info('Importing from YouTube Music export...');
      const youtubeRecords = parseYouTubeMusicJson(args.input!, { songsOnly: args['songs-only'] });
      rawRecordCount = youtubeRecords.length;
      records = youtubeRecords.map(record => convertYouTubeMusicToPlayRecord(record, cfg, isDebug)).filter((r): r is PlayRecord => r !== null);
    } else if (mode === 'listenbrainz') {
      if (!args.input) {
        throw new Error('-m listenbrainz needs --input <file>, or a token (--listenbrainz-token or LISTENBRAINZ_TOKEN) to fetch listens.');
      }
      log.info('Importing from ListenBrainz export...');
      const listenbrainzRecords = parseListenBrainzJson(args.input);
      rawRecordCount = listenbrainzRecords.length;
      records = listenbrainzRecords.map(record => convertListenBrainzToPlayRecord(record, cfg, isDebug)).filter((r): r is PlayRecord => r !== null);
    } else {
      log.info('Importing from Last.fm CSV export...');
      const csvRecords = parseLastFmCsv(args.input!);
      rawRecordCount = csvRecords.length;
      records = csvRecords.map(record => convertToPlayRecord(record, cfg, isDebug));
    }

    log.success(`Loaded ${formatLocaleNumber(rawRecordCount)} records`);

    if (args['apple-artist-overrides']) {
      const overrides = readAppleArtistOverrides(args['apple-artist-overrides']);
      const applied = applyAppleArtistOverrides(records, overrides);
      records = applied.records;
      log.info(
        `Artists from ${args['apple-artist-overrides']}: ${formatLocaleNumber(applied.filled)} play(s) filled ` +
        `by ${formatLocaleNumber(overrides.length - applied.unused.length)} of ${formatLocaleNumber(overrides.length)} entr(ies)`
      );
      for (const unused of applied.unused) {
        log.warn(`  no unattributed play matched: "${unused.title}"${unused.album ? ` (${unused.album})` : ''}`);
      }
    }

    // Remove exact duplicates from the input before any network enrichment.
    const dedupResult = deduplicateInputRecords(records);
    records = dedupResult.unique;
    if (dedupResult.duplicates > 0) {
      log.warn(`Removed ${formatLocaleNumber(dedupResult.duplicates)} duplicate(s) from input data`);
      log.info(`Unique records: ${formatLocaleNumber(records.length)}`);
    } else {
      log.info(`No duplicates found in input data`);
    }
    log.blank();

    // Input plays teal already has. They aren't imported again, but with
    // --rocksky they may still be missing from rocksky.
    let alreadyInTeal: PlayRecord[] = [];
    const crossPostOptions = { dryRun, yes: args.yes ?? false, dangerZone: args['danger-zone'] ?? false };

    // Kept for a second pass after --enrich: records with no artist can't match
    // an existing copy (every dedup tier keys on the artist) until it is filled.
    let existingForRecheck: Awaited<ReturnType<typeof fetchExistingRecords>> | undefined;

    if (client) {
      const originalRecords = [...records];

      let carSyncOk = true;
      let existingMap: Awaited<ReturnType<typeof fetchExistingRecords>>;
      try {
        existingMap = await fetchExistingRecords(client, cfg, args.fresh ?? false);
      } catch (carErr) {
        carSyncOk = false;
        const msg = (carErr as Error)?.message ?? String(carErr);
        log.warn(`⚠️  CAR sync check unavailable: ${msg}`);
        log.warn(`   Falling back to full applyWrites — existing records will be rejected by the PDS, new ones will land correctly.`);
        log.blank();
        existingMap = new Map();
      }

      // Canonicalise the import and the existing records together, so both
      // sides of the comparison use the same spelling of each artist. The
      // existing copies are only rewritten in memory.
      if (artistResolver) {
        log.section('Canonical Artist Names');
        const existingEntries = [...existingMap.values()];
        const canonical = await canonicalizeWithLog(
          [...records, ...existingEntries.map(entry => entry.value)],
          artistResolver
        );
        records = canonical.slice(0, records.length);
        existingMap = new Map(existingEntries.map((entry, i) => {
          const value = canonical[records.length + i]!;
          return [createRecordKey(value), { ...entry, value }];
        }));
        const canonicalDedup = deduplicateInputRecords(records);
        records = canonicalDedup.unique;
        if (canonicalDedup.duplicates > 0) {
          log.warn(`Removed ${formatLocaleNumber(canonicalDedup.duplicates)} duplicate(s) that only differed in artist spelling`);
        }
        log.blank();
      }

      if (spotifyExportRows) {
        if (!carSyncOk) {
          log.warn('⚠️  Could not read existing records, so Spotify plays still at their end time cannot be checked.');
        } else {
          const atEnd = spotifyPlaysStillAtEnd([...existingMap.values()], spotifyExportRows);
          if (atEnd > 0) {
            throw new Error(
              `${atEnd.toLocaleString()} Spotify play(s) in Teal are still stored at their end time, so importing again would publish them a second time. ` +
              `Move them to their start first: malachite -m tidy --tidy-fields play-start --spotify-export <export>`,
            );
          }
        }
      }

      records = filterNewRecords(records, existingMap);
      const newToTeal = new Set(records);
      alreadyInTeal = originalRecords.filter((record) => !newToTeal.has(record));
      if (carSyncOk) existingForRecheck = existingMap;

      if (records.length === 0 && carSyncOk) {
        log.success('All records already exist in Teal. Nothing to import!');
        reportOutcome('Nothing to import: all records already exist');
        if (args.rocksky) await crossPostToRocksky(client, alreadyInTeal, crossPostOptions);
        await exit(0);
      }

      if (carSyncOk) {
        if (mode === 'sync' || mode === 'combined') {
          displaySyncStats(originalRecords, existingMap, records);
        } else {
          const skipped = originalRecords.length - records.length;
          if (skipped > 0) {
            log.info(`Found ${skipped.toLocaleString()} record(s) already in Teal (skipping)`);
            log.info(`New records to import: ${records.length.toLocaleString()}`);
          } else {
            log.info(`All ${records.length.toLocaleString()} records are new`);
          }
          log.blank();
        }
      } else {
        log.info(`${records.length.toLocaleString()} record(s) queued (deduplication skipped — CAR unavailable)`);
        log.blank();
      }
    }

    // Only genuinely new artist gaps reach MusicBrainz. If CAR lookup failed,
    // this preserves the previous fallback and enriches the locally-deduped input.
    if (args.enrich) {
      const gaps = records.filter(r => !r.artists?.length).length;
      if (gaps === 0) {
        log.info('Every new record already has an artist — nothing to look up.');
      } else {
        log.section('MusicBrainz');
        log.info(
          `Looking up ${formatLocaleNumber(gaps)} new record(s) with no artist. ` +
          `MusicBrainz allows one request per second, so this will take a while.`
        );
        const beforeEnrich = records;
        const result = await enrichWithMusicBrainz(records, {
          userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
          matchCache: createMusicBrainzCache(getMalachiteCacheDir()),
          recordingBatchSize: args['musicbrainz-batch-size'],
          recordingClient: createRecordingClient(args),
          // skip also needs the core to return, rather than throw on, the
          // plays it couldn't attribute; they are taken out just below.
          allowUnresolvedApple: (args['unresolved-apple'] ?? 'stop') !== 'stop',
          onAttemptFailed: musicBrainzReporter.onAttemptFailed,
          onMusicBrainzEvent: musicBrainzReporter.onEvent,
          onAppleCatalogProgress: musicBrainzReporter.onAppleCatalog,
          appleCatalogCache: createAppleCatalogCache(getMalachiteCacheDir()),
          appleCatalogStorefronts: appleStorefronts(args),
        }).catch((err: unknown) => {
          if (err instanceof UnresolvedAppleArtistsError) {
            err.message +=
              ' Pass --unresolved-apple skip to leave those plays out (they are saved to a file for review), ' +
              'or --unresolved-apple allow to publish them without an artist.';
          }
          throw err;
        });
        records = result.records;
        log.success(`Filled in ${formatLocaleNumber(result.enriched)} artist name(s)`);
        if (result.musicBrainzUnavailable > 0) {
          log.warn(
            `${formatLocaleNumber(result.musicBrainzUnavailable)} MusicBrainz lookup(s) failed because ` +
            `the service could not be reached. Running again later will retry them.`
          );
        }

        const filledAt = records.flatMap((record, i) =>
          record.artists?.length && !beforeEnrich[i]?.artists?.length ? [i] : []);
        if (artistResolver && filledAt.length > 0) {
          const canonical = await canonicalizeWithLog(filledAt.map(i => records[i]!), artistResolver);
          records = [...records];
          filledAt.forEach((recordIndex, j) => { records[recordIndex] = canonical[j]!; });
        }

        // Only records that just gained an artist are re-checked: the rest were
        // already compared, and re-running them would reset the one-to-one
        // cross-source claims made in the first pass.
        if (existingForRecheck) {
          const filled = filledAt.map(i => records[i]!);
          const stillNew = new Set(filterNewRecordsCore(filled, existingForRecheck, {
            windowMs: DEFAULT_DEDUP_WINDOW_MS,
          }));
          const alreadyInTeal = filled.length - stillNew.size;
          if (alreadyInTeal > 0) {
            const filledSet = new Set(filled);
            records = records.filter(record => !filledSet.has(record) || stillNew.has(record));
            log.info(
              `Skipped ${formatLocaleNumber(alreadyInTeal)} record(s) already in Teal ` +
              `once their artist was known`
            );
          }
        }

        // Malachite's default is to abort rather than publish unattributed plays.
        // With --unresolved-apple allow the core stops throwing, so report exactly
        // what is about to go out so it is visible in the transcript afterwards.
        // (skip removes them below, before anything is published.)
        if (result.unresolvedApple > 0 && args['unresolved-apple'] === 'allow') {
          const unresolvedTitles = [
            ...new Set(records.filter(r => !r.artists?.length).map(r => r.trackName)),
          ];
          log.warn(
            `${formatLocaleNumber(result.unresolvedApple)} play(s) still have no artist ` +
            `across ${formatLocaleNumber(unresolvedTitles.length)} title(s) — publishing them unattributed.`
          );
          for (const title of unresolvedTitles.slice(0, 5)) {
            log.warn(`  • ${title}`);
          }
          if (unresolvedTitles.length > 5) {
            log.warn(`  …and ${formatLocaleNumber(unresolvedTitles.length - 5)} more`);
          }
          log.blank();
        }

        // Filling an artist can cause two formerly-incomplete rows to converge
        // on the same final key, so remove those locally before publication.
        const enrichedDedup = deduplicateInputRecords(records);
        records = enrichedDedup.unique;
        if (enrichedDedup.duplicates > 0) {
          log.warn(`Removed ${formatLocaleNumber(enrichedDedup.duplicates)} duplicate(s) after MusicBrainz enrichment`);
        }
      }
    }

    // --unresolved-apple skip: leave out Apple plays that still have no artist
    // (with or without --enrich), and keep them in a file for a manual look.
    if (args['unresolved-apple'] === 'skip') {
      const unresolved = records.filter(isUnattributedApplePlay);
      if (unresolved.length > 0) {
        records = records.filter(record => !isUnattributedApplePlay(record));
        const file = writeUnresolvedApplePlays(unresolved);
        const titles = [...new Set(unresolved.map(record => record.trackName))];
        log.warn(
          `Skipping ${formatLocaleNumber(unresolved.length)} Apple Music play(s) with no artist ` +
          `across ${formatLocaleNumber(titles.length)} title(s) (--unresolved-apple skip); they are not published.`
        );
        for (const title of titles.slice(0, 5)) log.warn(`  • ${title}`);
        if (titles.length > 5) log.warn(`  …and ${formatLocaleNumber(titles.length - 5)} more`);
        log.info(`Saved for review: ${fileLink(file)}`);
        log.blank();
      }
    }

    const totalRecords = records.length;

    if (mode !== 'combined') {
      log.debug(`Sorting records (reverse: ${args.reverse})...`);
      records = sortRecords(records, args.reverse ?? false);
    }

    if (args['batch-size'] || args['batch-delay'] || args.aggressive) {
      log.warn('--batch-size, --batch-delay, and --aggressive are deprecated and have no effect.');
      log.warn('Batching and pacing now adapt automatically to the PDS\'s live rate limits.');
    }
    if (args['danger-zone']) {
      log.warn('☢️  DANGER ZONE enabled: Malachite will use all observed quota with no headroom.');
      log.warn('☢️  This can rate-limit every user on the PDS. Use only on a PDS you control.');
      if (!args.yes) {
        if (isNonInteractive()) {
          throw new Error('Danger Zone requires explicit confirmation. Pass -y/--yes to proceed.');
        }
        const answer = await prompt('Type DANGER to continue: ');
        if (answer !== 'DANGER') {
          log.info('Danger Zone cancelled.');
          await exit(0);
        }
      }
    }
    // Passed through to publishRecordsWithApplyWrites for its (ignored) legacy
    // signature — actual batch size and delay are calculated live per-batch.
    const batchSize = 0;
    const batchDelay = 0;

    // A real import would publish those names unchecked, and later imports
    // never revisit published records, so stop unless asked not to.
    if (musicBrainzUnansweredNames > 0 && !args['allow-musicbrainz-gaps']) {
      const message =
        `MusicBrainz could not be reached for ${formatLocaleNumber(musicBrainzUnansweredNames)} artist lookup(s), ` +
        `so some names were not checked.`;
      if (!dryRun) {
        throw new Error(
          `${message} Nothing was published. Run the same command again later (answers so far are cached), ` +
          `or pass --allow-musicbrainz-gaps to publish those names as they are.`
        );
      }
      log.warn(`${message} A real import would stop here; run again once MusicBrainz answers.`);
      log.blank();
    }

    log.section('Import Configuration');
    log.info(`Total records: ${totalRecords.toLocaleString()}`);
    log.blank();

    let importState: ImportState | null = null;
    const primaryInput = args.input || args['spotify-input'] || args['apple-input'] || args['youtube-input'] || args['listenbrainz-input'];
    if (!dryRun && primaryInput) {
      const reverse = args.reverse ?? false;
      if (args.fresh) {
        clearImportState(primaryInput, mode);
        log.info('Starting fresh import (previous state cleared)');
      } else {
        // State is only a progress record; resume itself is the existing-records
        // filter. A state whose total or direction no longer matches is ignored.
        importState = loadImportState(primaryInput, mode, { totalRecords, reverse });
        if (importState && !importState.completed) {
          displayResumeInfo(importState);
          if (!args.yes) {
            if (isNonInteractive()) {
              throw new Error('Resuming a previous import requires confirmation. Pass -y/--yes to auto-resume, or --fresh to start over.');
            }
            if (!(await confirm('Resume from previous import?', true))) {
              importState = null;
              clearImportState(primaryInput, mode);
              log.info('Starting fresh import');
              log.blank();
            }
          } else {
            log.info('Auto-resuming previous import (--yes flag)');
            log.blank();
          }
        } else if (importState?.completed) {
          log.info('Previous import was completed - starting fresh');
          importState = null;
          clearImportState(primaryInput, mode);
        }
      }
      if (!importState) {
        importState = createImportState(primaryInput, mode, totalRecords, reverse);
        log.debug('Created new import state');
      }
    }

    if (!dryRun && !args.yes) {
      const modeLabel = mode === 'combined' ? 'merged' : mode === 'sync' ? 'new' : '';
      const skippedInfo = mode === 'sync' ? ` (${rawRecordCount - totalRecords} skipped)` : '';
      log.raw(`Ready to publish ${totalRecords.toLocaleString()} ${modeLabel} records${skippedInfo}`);
      if (isNonInteractive()) {
        throw new Error('Publishing requires confirmation. Pass -y/--yes to proceed, or run interactively.');
      }
      if (!(await confirm('Continue?', false))) {
        log.info('Cancelled by user.');
        await exit(0);
      }
      confirmedForResume(args);
      log.blank();
    }

    // The cached snapshot predates these writes. Drop it before the first one
    // lands, so an interrupted run is re-checked against the real repo next
    // time instead of re-posting everything it published (#98).
    if (!dryRun && client?.assertDid) clearCache(client.assertDid);

    log.section('Publishing Records');
    const result: PublishResult = await publishRecordsWithApplyWrites(
      client,
      records,
      batchSize,
      batchDelay,
      cfg,
      dryRun,
      mode === 'sync' || mode === 'combined',
      importState,
      args['danger-zone'] ?? false,
      args['unresolved-apple'] === 'allow',
      // Offer an exit when the estimate says the import will span days (#94).
      // Interactive runs already confirmed publishing, but this confirmation
      // carries new information: the duration estimate. Non-interactive runs
      // require --yes to get here, so they auto-proceed.
      async () => {
        if (isNonInteractive()) return true;
        return confirm('This import is estimated to take over a day. Continue? (y/N) ', false);
      },
      args['stop-at-margin'] ?? false
    );

    log.blank();
    if (result.cancelled) {
      log.warn(`Stopped: ${result.successCount.toLocaleString()} processed`);
      reportCancelled(`Import stopped: ${result.successCount.toLocaleString()} processed`);
      if (importState) log.info('Progress saved. Run the same command again to resume where you left off.');
    } else if (dryRun) {
      const modeLabel = mode === 'combined' ? 'COMBINED' : mode === 'sync' ? 'SYNC' : '';
      log.success(`Dry run complete${modeLabel ? ` (${modeLabel})` : ''}`);
      reportOutcome(`Dry run complete: ${totalRecords.toLocaleString()} record(s)`);
    } else {
      const modeLabel = mode === 'combined' ? 'Combined' : mode === 'sync' ? 'Sync' : 'Import';
      log.success(`${modeLabel} complete!`);
      log.info(`Processed: ${result.successCount.toLocaleString()} (${result.errorCount.toLocaleString()} failed)`);
      reportOutcome(`${modeLabel} complete: ${result.successCount.toLocaleString()} published` +
        (result.errorCount > 0 ? `, ${result.errorCount.toLocaleString()} failed` : ''));
      if (mode === 'sync' || mode === 'combined') {
        const skipped = rawRecordCount - totalRecords;
        if (skipped > 0) {
          log.info(`Skipped: ${skipped.toLocaleString()} duplicates`);
        }
      }

      if (!client) {
        log.info('No authenticated client — skipping publish');
        return;
      }

      try {
        await client.call(com.atproto.repo.createRecord.main as any, {
          repo: client.assertDid,
          collection: 'click.croft.toolkit.use',
          record: {
            $type: 'click.croft.toolkit.use',
            tool: {
              $type: 'click.croft.tools.malachite',
              recordsImported: result.successCount,
              mode: mode,
            },
            createdAt: new Date().toISOString()
          }
        });
      } catch (err) {
        log.warn(`Failed to log toolkit usage: ${(err as Error).message}`);
      }
    }

    // Teal first, then rocksky, so a stop during the teal import stops both.
    if (args.rocksky && client && !result.cancelled) {
      await crossPostToRocksky(client, [...records, ...alreadyInTeal], crossPostOptions);
    }
    // Only after an import has run, not after errors or quick commands.
    await stopTui();
    log.raw('\x1b[2mEnjoying Malachite? Support development: Ko-fi https://ko-fi.com/ewancroft · GitHub Sponsors https://github.com/sponsors/ewanc26 · Liberapay https://liberapay.com/ewanc26/\x1b[0m');
  } catch (error) {
    const err = error as Error;
    if (err.message === 'Operation cancelled by user' || isImportCancelled()) {
      log.blank();
      log.warn('Operation cancelled by user');
      reportCancelled();
      await exit(0);
    }
    throw error;
  } finally {
    await stopTui();
    if (lastfmTempFile) {
      try { fs.unlinkSync(lastfmTempFile); } catch { /* best-effort cleanup */ }
    }
    if (listenbrainzTempFile) {
      try { fs.unlinkSync(listenbrainzTempFile); } catch { /* best-effort cleanup */ }
    }
  }
}

export function runCLI(argv: string[] = process.argv.slice(2)): Promise<void> {
  // -h chose the account before it meant --help, as in every other CLI.
  const h = argv.indexOf('-h');
  const value = h >= 0 ? argv[h + 1] : undefined;
  if (value && !value.startsWith('-')) {
    console.error(`malachite: -h now means --help. Choose the account with --handle ${value}.`);
    process.exitCode = 2;
    return Promise.resolve();
  }
  // `tui` asks for the full screen; everything after it is read as usual.
  const rest = argv[0] === '--' ? argv.slice(1) : argv; // pnpm passes one on
  const fullScreen = rest[0] === 'tui';
  return runCli({ ...spec, version: VERSION }, (cli) => main(cli, fullScreen), fullScreen ? rest.slice(1) : argv);
}
