#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { Client } from '@atproto/lex'
import { com } from '@bsky/sdk/lexicons'
import type { PlayRecord, Config, CommandLineArgs, PublishResult, UnresolvedAppleAction } from '../types.js';
import { login } from './auth.js';
import {
  loginWithOAuth,
  restoreOAuthSession,
  listOAuthSessions,
  listOAuthSessionsWithHandles,
  deleteOAuthSession,
  getOAuthHandle,
} from './oauth-login.js';
import { parseLastFmCsv, convertToPlayRecord, fetchLastFmToTempFile } from '../lib/csv.js';
import * as fs from 'fs';
import * as path from 'path';
import { parseSpotifyJson, convertSpotifyToPlayRecord } from '../lib/spotify.js';
import {
  parseAppleMusicCsv,
  parseAppleMusicDailyTracksCsv,
  detectAppleStorefronts,
  convertAppleMusicRecords,
  applyAppleLibrary,
} from '../lib/apple-music.js';
import { parseYouTubeMusicJson, convertYouTubeMusicToPlayRecord } from '../lib/youtube-music.js';
import { parseListenBrainzJson, convertListenBrainzToPlayRecord } from '../lib/listenbrainz.js';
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
  ListenBrainzRecordingClient,
  type RecordingLookupClient,
} from '@ewanc26/croft-click-core';
import { publishRecordsWithApplyWrites } from './publisher.js';
import { prompt, confirm, menu, promptPath, isNonInteractive } from '../utils/input.js';
import { sortRecords } from '../utils/helpers.js';
import config, { VERSION, RECORD_TYPE, LEGACY_RECORD_TYPE } from '../config.js';
import { DEFAULT_DEDUP_WINDOW_MS } from '@ewanc26/croft-click-core';
import { terminalWaitCallbacks } from '../utils/wait-display.js';
import { getTui, startTui, stopTui, exit } from '../utils/tui.js';
import { fetchExistingRecords, fetchAllRecords, filterNewRecords, displaySyncStats, deduplicateInputRecords, analyzeDuplicates, displayDedupPlan, writeDedupPlan, removeDuplicateRecords, createRecordKey } from './sync.js';
import { analyzeLegacyRecords, displayPolishPlan, migrateLegacyRecords, writePolishPlan } from './polish.js';
import { applyTidyPlan, buildTidyPlan, displayTidyPlan, parseTidyFields, writeTidyPlan } from './tidy.js';
import { ensureRockskyAccess, crossPostToRocksky, analyzeRockskyDuplicates } from './rocksky.js';
import { Logger, LogLevel, setGlobalLogger, log } from '../utils/logger.js';
import { registerKillswitch, killswitchSignal, isImportCancelled, cancelSignal } from '../utils/killswitch.js';
import { clearCache, clearAllCaches } from '../utils/teal-cache.js';
import { createAppleCatalogCache, createListenBrainzLookupCache, createMusicBrainzCache, createMusicBrainzArtistCache } from '../utils/musicbrainz-cache.js';
import { createMusicBrainzReporter } from '../utils/musicbrainz-progress.js';
import { 
  loadCredentials, 
  hasStoredCredentials, 
  clearCredentials,
  getStoredHandle,
  getCredentialsInfo 
} from '../utils/credentials.js';
import {
  loadImportState,
  createImportState,
  displayResumeInfo,
  clearImportState,
  ImportState,
} from '../utils/import-state.js';
import { formatLocaleNumber, getMalachiteCacheDir, getMalachiteLogsDir } from '../utils/platform.js';

/**
 * Show help message
 */
export function showHelp(): void {
  console.log(`
${'\x1b[1m'}Malachite v${VERSION}${'\x1b[0m'}

${'\x1b[1m'}USAGE:${'\x1b[0m'}
  pnpm start                     Run in interactive mode (prompts for all inputs)
  pnpm start [options]           Run with command-line arguments
  malachite [options]            Same as above when installed globally

${'\x1b[1m'}AUTHENTICATION:${'\x1b[0m'}
  --oauth-login                  Sign in via OAuth (opens browser) — recommended
  --logout                       Remove a stored OAuth session (use --handle <did> to target one)
  --list-sessions                List stored OAuth sessions
  -h, --handle <handle>          ATProto handle or DID for app-password auth
  -p, --password <password>      ATProto app password
  --pds <url>                    PDS base URL to bypass identity resolution (optional)

${'\x1b[1m'}INPUT:${'\x1b[0m'}
  -i, --input <path>             Path to Last.fm CSV export
  --spotify-input <path>         Path to Spotify JSON export
  --apple-input <path>           Path to Apple Music CSV export ("Apple Music Play Activity.csv")
  --apple-daily-tracks <path>    Path to "Apple Music - Play History Daily Tracks.csv".
                                 Current Apple exports dropped the artist column;
                                 this fills artists back in. Without it, plays
                                 still import, just without an artist name.
  --apple-library <path>         Optional companion to --apple-input: your
                                 iTunes/Music "Library.xml", or "Apple Music
                                 Library Tracks.json" (.json or .json.zip) from
                                 the Apple data export. Fills in track length,
                                 album and artist for Apple plays the Play Activity
                                 export left them out of. Ambiguous titles are
                                 skipped; track length picks between same titles.
  --apple-raw-plays              Import every Apple playback segment as its own
                                 play. By default, pause/resume segments of one
                                 listen are merged and listens shorter than half
                                 the track (or 4 minutes) are dropped, like Last.fm.
  --enrich                       Look missing artist names up on MusicBrainz.
                                 Rate-limited to one lookup per second, so a
                                 large import can take hours. Records that can't
                                 be matched are left untouched, never dropped.
  --apple-artist-overrides <file>
                                 JSON list of artists to use for Apple Music
                                 plays nothing else attributes, e.g.
                                 [{"title": "Вальс", "album": "…", "artist": "…"}]
                                 ("album" optional). Only plays without an
                                 artist are filled.
  --unresolved-apple <action>    What to do with Apple Music plays that still
                                 have no artist (after --enrich, if given):
                                   stop   abort the whole import and publish
                                          nothing (default): unattributed plays
                                          are hard to spot and fix once they're
                                          in your scrobbles
                                   skip   leave them out, save them to a file in
                                          the logs directory, publish the rest
                                   allow  publish them without an artist
  --allow-unresolved-apple       Same as --unresolved-apple allow.
  --canonical-artists            Rewrite artist names to their MusicBrainz names
                                 (the artist's own spelling, e.g. "Чайковский" for
                                 "Tchaikovsky") and add artist MBIDs, for both the
                                 import and the comparison with existing records.
                                 In combined mode, sources are matched by these
                                 names before merging. With -m deduplicate,
                                 copies that differ only in how the artist is
                                 written count as duplicates (records are not
                                 renamed).
                                 Only exact name/alias matches with a single
                                 artist are used. One lookup per distinct name;
                                 the first run is slow, results are cached.
                                 If MusicBrainz can't answer for some names, a
                                 real import stops before publishing (a dry run
                                 just reports it); run again later.
  --allow-musicbrainz-gaps       Publish anyway, keeping those names as they are.
  --artist-overrides <file>      JSON object of artist spellings MusicBrainz
                                 gets wrong, for tidy and --canonical-artists:
                                 {"оркестр": "keep", "Some Artist": {"mbid": "…"},
                                  "Kenshi Yonezu": {"name": "…", "mbid": "…"}}
                                 "keep" leaves the spelling as is; "mbid" pins
                                 the artist; "name" replaces the spelling.
  --apple-storefront <codes>     Apple storefronts to search with --enrich, e.g.
                                 "ru,am" (comma-separated, in order). A play's own
                                 storefront is tried first. Default: the countries
                                 in --apple-daily-tracks, most-played first, else US.
  --match-primary-artist         With -m deduplicate and combined imports, treat
                                 "A feat. B" and "A" as the same artist, as the
                                 check against existing records already does.
  --youtube-input <path>         Path to YouTube Music JSON export
  --listenbrainz-input <path>    Path to ListenBrainz export (.zip, export
                                 directory, or .json/.jsonl file)
  --lastfm-user <username>       Fetch scrobbles directly from the Last.fm API
                                 instead of --input (requires --lastfm-api-key)
  --lastfm-api-key <key>         Personal Last.fm API key — free, see
                                 https://www.last.fm/api/account/create
                                 (or set the LASTFM_API_KEY env var)

${'\x1b[1m'}MODE:${'\x1b[0m'}
  -m, --mode <mode>              Import mode (default: lastfm)
                                 lastfm          Import Last.fm export only
                                 spotify         Import Spotify export only
                                 apple           Import Apple Music export only
                                 youtube         Import YouTube Music export only
                                 listenbrainz    Import ListenBrainz export only
                                 combined        Merge any provided exports
                                 sync            Skip existing records (sync mode)
                                 deduplicate     Remove duplicate records
                                 polish          Migrate legacy fm.teal.alpha scrobbles
                                                 to fm.teal.feed.play (a migration
                                                 subtool — not a Polish-language
                                                 version of Malachite, sorry)
                                 tidy            Apply metadata fixes to records
                                                 already in Teal: MusicBrainz artist
                                                 names, " - Single"/" - EP" album
                                                 suffixes, missing recording and
                                                 release MBIDs (album art). Writes
                                                 the full plan to the logs directory;
                                                 use --dry-run to preview only.
  --tidy-fields <list>           Fixes tidy plans, comma-separated
                                 (default: artists,albums,mbids)
  --tidy-artist-mbids            Also update records whose only change would be
                                 an added artist MBID (off by default: a write
                                 per record for a field sites rarely show)
  --musicbrainz-batch-size <n>   Tracks per batched MusicBrainz recording search
                                 for tidy and --enrich (default 5, max 25).
                                 Bigger is faster unless many of your tracks
                                 have lots of versions on MusicBrainz.
  --recording-lookup <service>   Where tidy and --enrich look up recordings:
                                 musicbrainz (default) or listenbrainz, the
                                 ListenBrainz MBID mapper: 50 tracks per request
                                 and no MusicBrainz search outages. Its answers
                                 are kept only for the same title and artist.
                                 Plays with no artist still go to MusicBrainz.
  --listenbrainz-token <token>   ListenBrainz user token, needed for
                                 --recording-lookup listenbrainz (or set the
                                 LISTENBRAINZ_TOKEN env var); it's free, see
                                 https://listenbrainz.org/settings/

${'\x1b[1m'}BATCH CONFIGURATION:${'\x1b[0m'}
  -b, --batch-size <number>      ${'\x1b[2m'}Deprecated, no effect — batching is automatic and adapts to live rate limits${'\x1b[0m'}
  -d, --batch-delay <ms>         ${'\x1b[2m'}Deprecated, no effect — pacing is automatic and adapts to live rate limits${'\x1b[0m'}

${'\x1b[1m'}IMPORT OPTIONS:${'\x1b[0m'}
  -r, --reverse                  Process newest records first (default: oldest first)
  -y, --yes                      Skip confirmation prompts
  --dry-run                      Preview without importing
  --aggressive                   ${'\x1b[2m'}Deprecated, no effect — rate limiting is automatic${'\x1b[0m'}
  --danger-zone                  ${'\x1b[31m'}Disable quota headroom; may rate-limit the entire PDS${'\x1b[0m'}
  --fresh                        Start fresh (ignore cache & previous import state)
  --rocksky                      Also write plays as Rocksky scrobbles (app.rocksky.scrobble).
                                 With -m polish, cross-posts teal plays Rocksky is missing;
                                 with -m deduplicate, also removes duplicate Rocksky scrobbles
  --clear-cache                  Clear cached records for current user
  --clear-all-caches             Clear all cached records
  --clear-credentials            Clear saved app-password credentials

${'\x1b[1m'}OUTPUT:${'\x1b[0m'}
  -v, --verbose                  Enable verbose logging (debug level)
  -q, --quiet                    Suppress non-essential output
  --dev                          Development mode (verbose + file logging + smaller batches)
  --non-interactive              Fail fast instead of prompting (auto-detected in CI / no TTY)
  --no-tui                       Plain text output instead of the terminal interface
  --help                         Show this help message

${'\x1b[1m'}EXAMPLES:${'\x1b[0m'}
  ${'\x1b[2m'}# Sign in with OAuth (recommended)${'\x1b[0m'}
  malachite --oauth-login

  ${'\x1b[2m'}# Import Last.fm export (uses stored OAuth session automatically)${'\x1b[0m'}
  pnpm start -i lastfm-export.csv

  ${'\x1b[2m'}# Import with app-password${'\x1b[0m'}
  pnpm start -i lastfm-export.csv -h user.bsky.social -p app-password

  ${'\x1b[2m'}# Fetch scrobbles directly from Last.fm — no CSV export needed${'\x1b[0m'}
  pnpm start --lastfm-user alice --lastfm-api-key xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

  ${'\x1b[2m'}# Import Spotify export${'\x1b[0m'}
  pnpm start -i spotify-export/ -m spotify

  ${'\x1b[2m'}# Combined import (merge both sources)${'\x1b[0m'}
  pnpm start -i lastfm.csv --spotify-input spotify/ -m combined

  ${'\x1b[2m'}# Sync mode (only import new records)${'\x1b[0m'}
  pnpm start -i lastfm.csv -m sync

  ${'\x1b[2m'}# Dry run with verbose logging${'\x1b[0m'}
  pnpm start -i lastfm.csv --dry-run -v

   ${'\x1b[2m'}# Remove duplicate records${'\x1b[0m'}
   pnpm start -m deduplicate
   ${'\x1b[2m'}# Remove duplicates, treating plays within 30s as one listen${'\x1b[0m'}
   pnpm start -m deduplicate --dedup-window 30
   ${'\x1b[2m'}# Also catch duplicates whose artist is spelled differently${'\x1b[0m'}
   pnpm start -m deduplicate --canonical-artists --dry-run
   ${'\x1b[2m'}# …and copies credited with and without featured artists${'\x1b[0m'}
   pnpm start -m deduplicate --canonical-artists --match-primary-artist --dry-run


  ${'\x1b[2m'}# List stored OAuth sessions${'\x1b[0m'}
  malachite --list-sessions

  ${'\x1b[2m'}# Sign out${'\x1b[0m'}
  malachite --logout

  ${'\x1b[2m'}# Clear all caches${'\x1b[0m'}
  pnpm start --clear-all-caches

${'\x1b[1m'}NOTES:${'\x1b[0m'}
  • OAuth sessions are stored at ~/.ewanc26/malachite/oauth.json and refresh automatically
  • Batch size and pacing adapt automatically to the PDS's live rate limits
  • Press Ctrl+C during import to stop gracefully after current batch

${'\x1b[1m'}MORE INFO:${'\x1b[0m'}
  Repository: https://github.com/ewanc26/pkgs/tree/main/packages/malachite
  Issues: https://github.com/ewanc26/pkgs/tree/main/packages/malachite/issues

${'\x1b[1m'}SUPPORT:${'\x1b[0m'}
  Ko-fi: https://ko-fi.com/ewancroft
  GitHub Sponsors: https://github.com/sponsors/ewanc26
  Liberapay: https://liberapay.com/ewanc26/
`);
}

/**
 * Parse command line arguments
 */
const UNRESOLVED_APPLE_ACTIONS = ['stop', 'skip', 'allow'] as const;

/** `--unresolved-apple`, with `--allow-unresolved-apple` as an alias for `allow`. */
export function unresolvedAppleAction(
  value: string | undefined,
  allowAlias: boolean | undefined
): UnresolvedAppleAction {
  const action = value?.trim().toLowerCase();
  if (action && !(UNRESOLVED_APPLE_ACTIONS as readonly string[]).includes(action)) {
    throw new Error(`Invalid --unresolved-apple "${value}". Use one of: ${UNRESOLVED_APPLE_ACTIONS.join(', ')}`);
  }
  if (allowAlias && action && action !== 'allow') {
    throw new Error(`--allow-unresolved-apple conflicts with --unresolved-apple ${action}; pass only one.`);
  }
  return (action as UnresolvedAppleAction | undefined) ?? (allowAlias ? 'allow' : 'stop');
}

export function parseCommandLineArgs(): CommandLineArgs {
  const options = {
    help: { type: 'boolean', default: false },
    'no-tui': { type: 'boolean' },
    handle: { type: 'string', short: 'h' },
    password: { type: 'string', short: 'p' },
    input: { type: 'string', short: 'i' },
    pds: { type: 'string' },
    'spotify-input': { type: 'string' },
    'apple-input': { type: 'string' },
    'apple-daily-tracks': { type: 'string' },
    'apple-library': { type: 'string' },
    'apple-raw-plays': { type: 'boolean' },
    'enrich': { type: 'boolean' },
    'allow-unresolved-apple': { type: 'boolean' },
    'unresolved-apple': { type: 'string' },
    'apple-artist-overrides': { type: 'string' },
    'canonical-artists': { type: 'boolean' },
    'artist-overrides': { type: 'string' },
    'allow-musicbrainz-gaps': { type: 'boolean' },
    'youtube-input': { type: 'string' },
    'listenbrainz-input': { type: 'string' },
    'lastfm-user': { type: 'string' },
    'lastfm-api-key': { type: 'string' },
    mode: { type: 'string', short: 'm' },
    'batch-size': { type: 'string', short: 'b' },
    'batch-delay': { type: 'string', short: 'd' },
    reverse: { type: 'boolean', short: 'r', default: false },
    yes: { type: 'boolean', short: 'y', default: false },
    'dry-run': { type: 'boolean', default: false },
    aggressive: { type: 'boolean', default: false },
    'danger-zone': { type: 'boolean', default: false },
    fresh: { type: 'boolean', default: false },
    'dedup-window': { type: 'string' },
    rocksky: { type: 'boolean', default: false },
    'match-primary-artist': { type: 'boolean' },
    'apple-storefront': { type: 'string' },
    'tidy-fields': { type: 'string' },
    'tidy-artist-mbids': { type: 'boolean' },
    'musicbrainz-batch-size': { type: 'string' },
    'recording-lookup': { type: 'string' },
    'listenbrainz-token': { type: 'string' },
    'clear-cache': { type: 'boolean', default: false },
    'clear-all-caches': { type: 'boolean', default: false },
    'clear-credentials': { type: 'boolean', default: false },
    'oauth-login': { type: 'boolean', default: false },
    'logout': { type: 'boolean', default: false },
    'list-sessions': { type: 'boolean', default: false },
    verbose: { type: 'boolean', short: 'v', default: false },
    quiet: { type: 'boolean', short: 'q', default: false },
    dev: { type: 'boolean', default: false },
    'non-interactive': { type: 'boolean', default: false },
    file: { type: 'string', short: 'f' },
    'spotify-file': { type: 'string' },
    identifier: { type: 'string' },
    'reverse-chronological': { type: 'boolean' },
    sync: { type: 'boolean', short: 's' },
    spotify: { type: 'boolean' },
    combined: { type: 'boolean' },
    'remove-duplicates': { type: 'boolean' },
  } as const;

  try {
    const { values } = parseArgs({ options, allowPositionals: false });
    const normalizedArgs: CommandLineArgs = {
      help: values.help,
      handle: values.handle || values.identifier,
      password: values.password,
      pds: values.pds,
      input: values.input || values.file,
      'spotify-input': values['spotify-input'] || values['spotify-file'],
      'apple-input': values['apple-input'],
      'apple-daily-tracks': values['apple-daily-tracks'],
      'apple-library': values['apple-library'],
      'apple-raw-plays': values['apple-raw-plays'],
      enrich: values.enrich,
      'apple-artist-overrides': values['apple-artist-overrides'],
      'unresolved-apple': unresolvedAppleAction(values['unresolved-apple'], values['allow-unresolved-apple']),
      'allow-unresolved-apple':
        unresolvedAppleAction(values['unresolved-apple'], values['allow-unresolved-apple']) === 'allow',
      'canonical-artists': values['canonical-artists'],
      'artist-overrides': values['artist-overrides'],
      'allow-musicbrainz-gaps': values['allow-musicbrainz-gaps'],
      'youtube-input': values['youtube-input'],
      'listenbrainz-input': values['listenbrainz-input'],
      'lastfm-user': values['lastfm-user'],
      'lastfm-api-key': values['lastfm-api-key'] || process.env.LASTFM_API_KEY,
      'batch-size': values['batch-size'],
      'batch-delay': values['batch-delay'],
      reverse: values.reverse || values['reverse-chronological'],
      yes: values.yes,
       'dry-run': values['dry-run'],
      aggressive: values.aggressive,
      'danger-zone': values['danger-zone'],
      fresh: values.fresh,
      'clear-cache': values['clear-cache'],
      'clear-all-caches': values['clear-all-caches'],
      'clear-credentials': values['clear-credentials'],
      'oauth-login': values['oauth-login'],
      'logout': values['logout'] ? (values.handle ?? '') : undefined,
      'list-sessions': values['list-sessions'],
      verbose: values.verbose,
      quiet: values.quiet,
      dev: values.dev,
       'non-interactive': values['non-interactive'],
       'dedup-window': values['dedup-window'] ? Number(values['dedup-window']) : undefined,
       rocksky: values.rocksky,
       'match-primary-artist': values['match-primary-artist'],
       'apple-storefront': values['apple-storefront'],
       'tidy-fields': values['tidy-fields'],
       'tidy-artist-mbids': values['tidy-artist-mbids'],
       'musicbrainz-batch-size': values['musicbrainz-batch-size'] ? Number(values['musicbrainz-batch-size']) : undefined,
       'recording-lookup': values['recording-lookup'],
       'listenbrainz-token': values['listenbrainz-token'] || process.env.LISTENBRAINZ_TOKEN,
     };

    if (values.mode) {
      normalizedArgs.mode = values.mode;
    } else if (values['remove-duplicates']) {
      normalizedArgs.mode = 'deduplicate';
    } else if (values.combined) {
      normalizedArgs.mode = 'combined';
    } else if (values.sync) {
      normalizedArgs.mode = 'sync';
    } else if (values.spotify) {
      normalizedArgs.mode = 'spotify';
    } else {
      normalizedArgs.mode = 'lastfm';
    }

    return normalizedArgs;
  } catch (error) {
    const err = error as Error;
    console.error('Error parsing arguments:', err.message);
    showHelp();
    process.exit(1);
  }
}

/**
 * Validate and normalize mode
 */
function validateMode(mode: string): 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync' | 'deduplicate' | 'polish' | 'tidy' {
  const validModes = ['lastfm', 'spotify', 'apple', 'youtube', 'listenbrainz', 'combined', 'sync', 'deduplicate', 'polish', 'tidy'];
  const normalized = mode.toLowerCase();
  if (!validModes.includes(normalized)) {
    throw new Error(`Invalid mode: ${mode}. Must be one of: ${validModes.join(', ')}`);
  }
  return normalized as 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync' | 'deduplicate' | 'polish' | 'tidy';
}

/**
 * Ask how to get Last.fm data: fetch it directly from the Last.fm API
 * (sets `lastfm-user`/`lastfm-api-key`, resolved to a temp CSV once the
 * import actually starts) or point at an already-exported CSV file.
 * When `optional` is true, a third choice skips Last.fm entirely.
 */
async function promptLastFmSource(args: CommandLineArgs, optional: boolean): Promise<void> {
  const options = [
    { key: '1', label: 'Fetch directly from Last.fm', description: 'No export needed — just your username and a free API key' },
    { key: '2', label: 'Point to a CSV file', description: 'An export from lastfmstats.com or similar' },
    ...(optional ? [{ key: '3', label: 'Skip', description: "Don't include Last.fm data" }] : []),
  ];

  const choice = await menu('Last.fm data source', options);

  if (choice === '1') {
    let username = '';
    while (!username) {
      username = await prompt('Last.fm username: ');
      if (!username) console.log('⚠️  Username is required. Please try again.');
    }
    let apiKey = '';
    while (!apiKey) {
      apiKey = await prompt('Last.fm API key (free — last.fm/api/account/create): ', true);
      if (!apiKey) console.log('⚠️  API key is required. Please try again.');
    }
    args['lastfm-user'] = username;
    args['lastfm-api-key'] = apiKey;
    console.log('✓ Will fetch scrobbles from Last.fm when the import starts');
  } else if (choice === '2') {
    args.input = await promptPath(
      '📄 Path to Last.fm CSV file: ',
      'csv'
    );
    console.log('✓ File validated');
  }
}

/**
 * Interactive mode - prompts user for all required inputs
 */
/** The interactive menu, as choices for the terminal interface. */
const MENU: Array<{ value: string; label: string; group: string; hint?: string; number?: number }> = [
  { value: '1', group: 'Import', label: 'Import Last.fm scrobbles', hint: 'From the API or a CSV export' },
  { value: '2', group: 'Import', label: 'Import Spotify history', hint: 'From a Spotify JSON export' },
  { value: '3', group: 'Import', label: 'Import Apple Music history', hint: 'From an Apple data privacy CSV' },
  { value: '4', group: 'Import', label: 'Import YouTube Music history', hint: 'From Google Takeout JSON' },
  { value: '5', group: 'Import', label: 'Import ListenBrainz history', hint: 'From a ListenBrainz export' },
  { value: '6', group: 'Import', label: 'Combine multiple sources', hint: 'Merge with deduplication' },
  { value: '7', group: 'Import', label: 'Sync new records only', hint: 'Skip records already in Teal' },
  { value: '8', group: 'Maintenance', label: 'Remove duplicate records', hint: 'Shows the plan before deleting' },
  { value: '9', group: 'Maintenance', label: 'Clear cache' },
  { value: '10', group: 'Maintenance', label: 'Clear saved credentials' },
  { value: '11', group: 'Maintenance', label: 'Sign in with OAuth', hint: 'Browser-based login, recommended' },
  { value: '12', group: 'Maintenance', label: 'Sign out (OAuth)' },
  { value: '13', group: 'Maintenance', label: 'Polish legacy scrobbles', hint: 'Migrate fm.teal.alpha (not the language)' },
  { value: '0', number: 0, group: 'Maintenance', label: 'Exit' },
];

async function chooseModeFromMenu(): Promise<string> {
  const tui = getTui();
  if (tui) return tui.select('Malachite: what would you like to do?', MENU);

  console.log('\n' + '┏' + '━'.repeat(58) + '┓');
  console.log('┃' + ' '.repeat(58) + '┃');
  console.log('┃' + '  Welcome to Malachite - Interactive Mode'.padEnd(58) + '┃');
  console.log('┃' + ' '.repeat(58) + '┃');
  console.log('┗' + '━'.repeat(58) + '┛\n');
  
  console.log('\x1b[1mWhat would you like to do?\x1b[0m\n');
  console.log('\x1b[36m╭─ IMPORT OPERATIONS ─────────────────────────────╮\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m1\x1b[0m │ Import Last.fm scrobbles                   \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mFrom Last.fm CSV export\x1b[0m                   \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m2\x1b[0m │ Import Spotify history                     \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mFrom Spotify JSON export\x1b[0m                  \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m3\x1b[0m │ Import Apple Music history                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mFrom Apple Data Privacy CSV\x1b[0m               \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m4\x1b[0m │ Import YouTube Music history               \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mFrom Google Takeout JSON\x1b[0m                  \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m5\x1b[0m │ Import ListenBrainz history                \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mFrom ListenBrainz JSON export\x1b[0m             \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m6\x1b[0m │ Combine multiple sources                   \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mMerge with deduplication\x1b[0m                  \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m  \x1b[1m7\x1b[0m │ Sync new records only                      \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m    │ \x1b[2mSkip records already in Teal\x1b[0m              \x1b[36m│\x1b[0m');
  console.log('\x1b[36m│\x1b[0m                                                 \x1b[36m│\x1b[0m');
  console.log('\x1b[36m╰─────────────────────────────────────────────────╯\x1b[0m\n');

  console.log('\x1b[33m╭─ MAINTENANCE ───────────────────────────────────╮\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m  \x1b[1m8\x1b[0m │ Remove duplicate records                   \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mClean up duplicates in Teal\x1b[0m               \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m  \x1b[1m9\x1b[0m │ Clear cache                                \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mRemove cached Teal records\x1b[0m                \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m \x1b[1m10\x1b[0m │ Clear saved credentials                    \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mRemove stored app-password login info\x1b[0m     \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m \x1b[1m11\x1b[0m │ Sign in with OAuth                         \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mBrowser-based login — recommended\x1b[0m         \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m \x1b[1m12\x1b[0m │ Sign out (OAuth)                           \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mRemove a stored OAuth session\x1b[0m             \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m                                                 \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m  \x1b[1m13\x1b[0m │ Polish legacy scrobbles                   \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2mMigrate fm.teal.alpha scrobbles\x1b[0m           \x1b[33m│\x1b[0m');
  console.log('\x1b[33m│\x1b[0m    │ \x1b[2m(not the Polish language!)\x1b[0m                \x1b[33m│\x1b[0m');
  console.log('\x1b[33m╰─────────────────────────────────────────────────╯\x1b[0m\n');

  console.log('\x1b[90m  0 │ Exit\x1b[0m\n');

  const choices = Array.from({ length: 14 }, (_, n) => String(n));
  let mode = await prompt('\x1b[1mEnter your choice [0-13]:\x1b[0m ');
  while (mode && !choices.includes(mode.trim())) {
    console.log('Invalid choice. Please enter a number from 0 to 13.');
    mode = await prompt('\x1b[1mEnter your choice [0-13]:\x1b[0m ');
  }
  mode = mode.trim();

  return mode;
}

async function runInteractiveMode(): Promise<CommandLineArgs> {
  const mode = await chooseModeFromMenu();

  if (mode === '0' || !mode) {
    console.log('\nGoodbye!');
    await exit(0);
  }

  const args: CommandLineArgs = {};

  // Map selection to mode
  if (mode === '1') args.mode = 'lastfm';
  else if (mode === '2') args.mode = 'spotify';
  else if (mode === '3') args.mode = 'apple';
  else if (mode === '4') args.mode = 'youtube';
  else if (mode === '5') args.mode = 'listenbrainz';
  else if (mode === '6') args.mode = 'combined';
  else if (mode === '7') args.mode = 'sync';
  else if (mode === '8') args.mode = 'deduplicate';
  else if (mode === '9') {
    args['clear-cache'] = true;
    return args;
  }
  else if (mode === '10') {
    args['clear-credentials'] = true;
    return args;
  }
  else if (mode === '11') {
    args['oauth-login'] = true;
    return args;
  }
  else if (mode === '12') {
    args['logout'] = ''; // empty string = logout first/only session
    return args;
  }
  else if (mode === '13') {
    args.mode = 'polish';
  }

  console.log('');

  // Get authentication (not needed for clear cache)
  if (args.mode === 'deduplicate' || args.mode === 'polish' || args.mode === 'sync' || args.mode === 'combined' || args.mode === 'lastfm' || args.mode === 'spotify' || args.mode === 'apple' || args.mode === 'youtube' || args.mode === 'listenbrainz') {
    // Prefer stored OAuth sessions
    const oauthDids = await listOAuthSessions();
    if (oauthDids.length > 0) {
      console.log('\n🔑 Stored OAuth session(s) found:');
      for (const did of oauthDids) {
        const handle = await getOAuthHandle(did);
        console.log(`   ${handle ?? did}`);
      }
      const useOAuth = await confirm('Use stored OAuth session?', true);
      if (useOAuth) {
        args.handle = oauthDids[0];
        console.log('✓ Will use stored OAuth session');
        console.log('');
        return args;
      }
    }

    // Fall back to app-password credentials
    const savedCreds = hasStoredCredentials();
    let useSavedCreds = false;
    
    if (savedCreds) {
      const storedHandle = getStoredHandle();
      console.log(`\n🔑 Found saved credentials for: ${storedHandle}`);
      useSavedCreds = await confirm('Use saved credentials?', true);
    }
    
    if (useSavedCreds) {
      const creds = loadCredentials();
      if (creds) {
        args.handle = creds.handle;
        args.password = creds.password;
        console.log('✓ Loaded saved credentials');
      } else {
        console.log('⚠️  Failed to load saved credentials. Please enter manually:');
        useSavedCreds = false;
      }
    }
    
    if (!useSavedCreds) {
      let handle = '';
      while (!handle) {
        handle = await prompt('ATProto handle (e.g., alice.bsky.social): ');
        if (!handle) {
          console.log('⚠️  Handle is required. Please try again.');
        }
      }
      args.handle = handle;
      
      let password = '';
      while (!password) {
        password = await prompt('App password: ', true);
        if (!password) {
          console.log('⚠️  Password is required. Please try again.');
        }
      }
      args.password = password;
    }
    
    console.log('');
  }
  
  // Get input files with validation
  if (args.mode !== 'deduplicate' && args.mode !== 'polish') {
    if (args.mode === 'combined') {
      console.log('\n📁 Input Files');
      console.log('─'.repeat(50));
      
      await promptLastFmSource(args, true);

      const spotify = await promptPath('📁 Path to Spotify export (optional, Enter to skip): ', 'json', { optional: true });
      if (spotify) {
        args['spotify-input'] = spotify;
      }

      const apple = await promptPath('📄 Path to Apple Music CSV file (optional, Enter to skip): ', 'csv', { optional: true });
      if (apple) {
        args['apple-input'] = apple;
        const appleDaily = await promptPath('📄 Path to "Apple Music - Play History Daily Tracks.csv" (optional, helps recover missing artists): ', 'csv', { optional: true });
        if (appleDaily) {
          args['apple-daily-tracks'] = appleDaily;
        }
        const appleLibrary = await promptPath('📄 Path to "Library.xml" or "Apple Music Library Tracks.json(.zip)" (optional, fills in missing artists, track lengths and albums): ', 'apple-library', { optional: true });
        if (appleLibrary) {
          args['apple-library'] = appleLibrary;
        }
      }

      const youtube = await promptPath('📁 Path to YouTube Music JSON export (optional, Enter to skip): ', 'json', { optional: true });
      if (youtube) {
        args['youtube-input'] = youtube;
      }

      const listenbrainz = await promptPath('📁 Path to ListenBrainz export .zip, directory, or .json/.jsonl file (optional, Enter to skip): ', 'listenbrainz', { optional: true });
      if (listenbrainz) {
        args['listenbrainz-input'] = listenbrainz;
      }
    } else if (args.mode === 'spotify') {
      console.log('\n📁 Input File');
      console.log('─'.repeat(50));
      
      args.input = await promptPath(
        '📁 Path to Spotify export (file or directory): ',
        'json'
      );
      console.log('✓ File/directory validated');
    } else if (args.mode === 'apple') {
      console.log('\n📁 Input File');
      console.log('─'.repeat(50));
      
      args.input = await promptPath(
        '📄 Path to Apple Music CSV file: ',
        'csv'
      );
      console.log('✓ File validated');

      const appleDaily = await promptPath('📄 Path to "Apple Music - Play History Daily Tracks.csv" (optional, helps recover missing artists): ', 'csv', { optional: true });
      if (appleDaily) {
        args['apple-daily-tracks'] = appleDaily;
      }

      const appleLibrary = await promptPath('📄 Path to "Library.xml" or "Apple Music Library Tracks.json(.zip)" (optional, fills in missing artists, track lengths and albums): ', 'apple-library', { optional: true });
      if (appleLibrary) {
        args['apple-library'] = appleLibrary;
      }
    } else if (args.mode === 'youtube') {
      console.log('\n📁 Input File');
      console.log('─'.repeat(50));
      
      args.input = await promptPath(
        '📁 Path to YouTube Music JSON export (file or directory): ',
        'json'
      );
      console.log('✓ File/directory validated');
    } else if (args.mode === 'listenbrainz') {
      console.log('\n📁 Input File');
      console.log('─'.repeat(50));

      args.input = await promptPath(
        '📁 Path to ListenBrainz export (.zip, directory, or .json/.jsonl file): ',
        'listenbrainz'
      );
      console.log('✓ File validated');
    } else {
      await promptLastFmSource(args, false);
    }
    console.log('');
  }
  
  // Additional options
  console.log('\nAdditional Options (press Enter to skip):');
  console.log('─'.repeat(50));
  
  if (args.mode === 'polish') {
    const dryRun = await confirm('Preview without migrating (dry run)?', false);
    if (dryRun) args['dry-run'] = true;

    const verbose = await confirm('Enable verbose logging?', false);
    if (verbose) args.verbose = true;
  } else if (args.mode !== 'deduplicate') {
    const dryRun = await confirm('Preview without importing (dry run)?', false);
    if (dryRun) args['dry-run'] = true;
    
    const verbose = await confirm('Enable verbose logging?', false);
    if (verbose) args.verbose = true;
    
    const reverse = await confirm('Process newest records first?', false);
    if (reverse) args.reverse = true;
  }

  const rocksky = await confirm(
    args.mode === 'deduplicate'
      ? 'Also remove duplicate Rocksky scrobbles?'
      : 'Also cross-post to Rocksky (app.rocksky.scrobble)?',
    false
  );
  if (rocksky) args.rocksky = true;

  // The prompts above stand in for confirming an import. They never showed what
  // would be deleted, so modes that delete records still ask after the plan.
  if (args.mode !== 'deduplicate' && args.mode !== 'polish') args.yes = true;
  
  return args;
}

/**
 * The full, real implementation of the CLI
 */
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
  if (overrides) log.info(`Artist overrides: ${formatLocaleNumber(overrides.size)} spelling(s) from ${overridesFile}`);
  return new MusicBrainzArtistResolver({
    userAgent: `malachite/v${VERSION} ( https://github.com/ewanc26/pkgs )`,
    cache: createMusicBrainzArtistCache(getMalachiteCacheDir()),
    ...(overrides ? { overrides } : {}),
    onAttemptFailed: musicBrainzReporter.onAttemptFailed,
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
  const service = (args['recording-lookup'] ?? 'musicbrainz').toLowerCase();
  if (service === 'musicbrainz') return musicBrainz;
  if (service !== 'listenbrainz') {
    throw new Error(`Invalid --recording-lookup: ${args['recording-lookup']}. Use musicbrainz or listenbrainz.`);
  }
  const token = args['listenbrainz-token'];
  if (!token) {
    throw new Error(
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

export async function runCLI(): Promise<void> {
  let lastfmTempFile: string | null = null;
  try {
    registerKillswitch();
    let args = parseCommandLineArgs();
    
    // A person at a terminal gets the full interface; help stays plain text.
    if (!args.help) await startTui();

    // Check if running with no arguments (interactive mode)
    // Modifier flags like --dry-run, --verbose, --yes, etc. don't count as "real" arguments
    const modifierFlags = ['dry-run', 'verbose', 'quiet', 'yes', 'reverse', 'aggressive', 'fresh', 'dev', 'non-interactive'];
    const hasSubstantiveArgs = Object.keys(args).some(key => {
      const value = args[key as keyof CommandLineArgs];
      // Skip undefined, false values, and default mode
      if (value === undefined || value === false || (key === 'mode' && value === 'lastfm')) {
        return false;
      }
      // Skip modifier flags
      if (modifierFlags.includes(key)) {
        return false;
      }
      return true;
    });
    
    if (!hasSubstantiveArgs) {
      if (isNonInteractive()) {
        console.error('malachite: no arguments provided and running non-interactively (CI, no TTY, or --non-interactive).');
        console.error('Provide -m/--mode and -i/--input (or --spotify-input etc.), or --oauth-login / --list-sessions.');
        console.error('Run malachite --help for full usage.');
        await exit(1);
      }
      // No substantive arguments provided - run interactive mode
      args = await runInteractiveMode();
    }
    
    const cfg = config as Config;
    let client: Client | null = null;

    // Development mode enables verbose logging and file logging
    const isDev = args.dev ?? false;
    const isVerbose = args.verbose || isDev;
    const isQuiet = args.quiet && !isDev; // dev overrides quiet

    const logger = new Logger(
      isQuiet ? LogLevel.WARN :
      isVerbose ? LogLevel.DEBUG :
      LogLevel.INFO
    );
    setGlobalLogger(logger);

    // Enable file logging in development mode
    if (isDev) {
      logger.enableFileLogging();
      log.info('🔧 Development mode enabled');
      log.info(`   → Verbose logging: ON`);
      log.info(`   → File logging: ${log.getLogFile()}`);
      log.info(`   → Smaller batch sizes for easier debugging`);
      log.blank();
    }

    if (args.help) {
      showHelp();
      return;
    }

    if (args['clear-all-caches']) {
      log.section('Clear All Caches');
      clearAllCaches();
      log.success('All caches cleared successfully');
      return;
    }

    if (args['clear-credentials']) {
      log.section('Clear Saved Credentials');
      if (hasStoredCredentials()) {
        const info = getCredentialsInfo();
        if (info) {
          log.info(`Saved credentials for: ${info.handle}`);
          log.info(`Created: ${new Date(info.createdAt).toLocaleString()}`);
          log.info(`Last used: ${new Date(info.lastUsedAt).toLocaleString()}`);
        }
        clearCredentials();
        log.success('Saved credentials cleared successfully');
      } else {
        log.info('No saved credentials found');
      }
      return;
    }

    if (args['list-sessions']) {
      log.section('OAuth Sessions');
      const sessions = await listOAuthSessionsWithHandles();
      if (sessions.length === 0) {
        log.info('No stored OAuth sessions');
      } else {
        for (const { did, handle } of sessions) {
          log.info(`  ${handle ?? did}${handle ? ` (${did})` : ''}`);
        }
      }
      return;
    }

    if (args['logout'] !== undefined) {
      log.section('OAuth Logout');
      const sessions = await listOAuthSessions();
      if (sessions.length === 0) {
        log.info('No stored OAuth sessions');
        return;
      }
      const target = args['logout'] || sessions[0]!;
      const deleted = await deleteOAuthSession(target);
      if (deleted) {
        log.success(`Removed OAuth session for ${target}`);
      } else {
        log.info(`No session found for ${target}`);
      }
      return;
    }

    if (args['oauth-login']) {
      await loginWithOAuth(args.handle);
      return;
    }

    if (args['clear-cache']) {
      if (!args.handle || !args.password) {
        throw new Error('--clear-cache requires --handle and --password to identify the cache');
      }
      log.section('Clear Cache');
      log.info('Authenticating to identify cache...');
      client = await login(args.handle, args.password, args.pds ?? cfg.SLINGSHOT_RESOLVER);
      const did = client.assertDid;
      if (!did) {
        throw new Error('Failed to get DID from session');
      }
      clearCache(did);
      log.success(`Cache cleared for ${args.handle} (${did})`);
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
        onProgress: (p) => log.progress(`  Page ${p.page}/${p.totalPages} — ${formatLocaleNumber(p.fetched)} scrobble(s) so far…`),
      });
      args.input = lastfmTempFile;
      log.success('Fetched scrobbles from Last.fm');
    }

    if (mode === 'combined') {
      if (!args.input && !args['spotify-input'] && !args['apple-input'] && !args['youtube-input'] && !args['listenbrainz-input']) {
        throw new Error('Combined mode requires at least one input file (--input, --spotify-input, --apple-input, --youtube-input, --listenbrainz-input)');
      }
    } else if (mode !== 'deduplicate' && mode !== 'polish' && mode !== 'tidy' && !args.input) {
      throw new Error('Missing required argument: --input <path>');
    }

    if (mode === 'deduplicate') {
      // OAuth first, then app-password credentials
      const oauthDids = await listOAuthSessions();
      if (oauthDids.length >= 1 && !args.password) {
        const did = args.handle && args.handle.startsWith('did:') ? args.handle : oauthDids[0]!;
        const handle = await getOAuthHandle(did);
        log.info(`Using OAuth session for ${handle ?? did}`);
        const oauthAgent = await restoreOAuthSession(did);
        if (oauthAgent) {
          client = oauthAgent as Client;
        }
      }
      if (!client) {
        if (!args.handle || !args.password) {
          const creds = loadCredentials();
          if (creds) {
            args.handle = creds.handle;
            args.password = creds.password;
            log.info(`Using saved credentials for: ${creds.handle}`);
          } else {
            throw new Error('Deduplicate mode requires authentication. Run --oauth-login or pass --handle and --password.');
          }
        }
        client = await login(args.handle, args.password, args.pds ?? cfg.SLINGSHOT_RESOLVER);
      }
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
        return;
      }
      const dedupPlanFile = writeDedupPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per group: the copy kept, the copies removed): ${dedupPlanFile}`);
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
        const removed = await removeDuplicateRecords(client, plan, (n) => log.progress(`Removed ${n.toLocaleString()} / ${plan.totalDuplicates.toLocaleString()}…`), killswitchSignal(), terminalWaitCallbacks());
        log.success(`Removed ${removed.toLocaleString()} duplicate records from Teal.`);
      }
      if (rockskyPlan && rockskyDuplicates > 0) {
        const removed = await removeDuplicateRecords(client, rockskyPlan, (n) => log.progress(`Removed ${n.toLocaleString()} / ${rockskyDuplicates.toLocaleString()}…`), killswitchSignal(), terminalWaitCallbacks());
        log.success(`Removed ${removed.toLocaleString()} duplicate Rocksky scrobbles.`);
      }
      return;
    }

    if (mode === 'tidy') {
      const fields = parseTidyFields(args['tidy-fields']);
      // Checked before signing in, so a missing ListenBrainz token fails at once.
      const recordingClient = createRecordingClient(args);
      const oauthDids = await listOAuthSessions();
      if (oauthDids.length >= 1 && !args.password) {
        const did = args.handle && args.handle.startsWith('did:') ? args.handle : oauthDids[0]!;
        const handle = await getOAuthHandle(did);
        log.info(`Using OAuth session for ${handle ?? did}`);
        const oauthAgent = await restoreOAuthSession(did);
        if (oauthAgent) {
          client = oauthAgent as Client;
        }
      }
      if (!client) {
        if (!args.handle || !args.password) {
          const creds = loadCredentials();
          if (creds) {
            args.handle = creds.handle;
            args.password = creds.password;
            log.info(`Using saved credentials for: ${creds.handle}`);
          } else {
            throw new Error('Tidy mode requires authentication. Run --oauth-login or pass --handle and --password.');
          }
        }
        client = await login(args.handle, args.password, args.pds ?? cfg.SLINGSHOT_RESOLVER);
      }

      log.section('Tidy Existing Records');
      log.info(`Planning: ${[...fields].join(', ')}`);
      // Legacy fm.teal.alpha records are polish's job; tidy only fixes current ones.
      const existing = (await fetchAllRecords(client, cfg))
        .filter(record => record.uri.includes(`/${RECORD_TYPE}/`));
      const plan = await buildTidyPlan(existing, {
        fields,
        artistMbidOnly: args['tidy-artist-mbids'] ?? false,
        artistResolver: createArtistResolver(args),
        recordingClient,
        onEvent: musicBrainzReporter.onEvent,
      });
      displayTidyPlan(plan, dryRun);
      if (plan.changes.length === 0) {
        log.success('Nothing to tidy — your records are already clean.');
        return;
      }
      const planFile = writeTidyPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per record, before/after): ${planFile}`);

      if (dryRun) {
        log.info('DRY RUN: nothing was written to Teal.');
        log.info('Remove --dry-run to apply the plan.');
        return;
      }

      if (!args.yes) {
        log.warn(`This will update ${plan.changes.length.toLocaleString()} record(s) in Teal in place (same rkeys).`);
        log.info(`Review the plan first: ${planFile}`);
        log.blank();
        if (isNonInteractive()) {
          throw new Error('Tidy mode requires confirmation. Pass -y/--yes to proceed, or run interactively.');
        }
        const answer = await prompt('Are you sure you want to continue? (y/N) ');
        if (answer.toLowerCase() !== 'y') {
          log.info('Tidy cancelled by user.');
          process.exit(0);
        }
      }

      // An UPDATE costs 2 points: Bluesky's PDS allows 5,000 an hour and
      // 35,000 a day. Tidy paces at 80% of the daily budget (~14,000 updates a
      // day), leaving the rest for other writes such as live scrobbles.
      const days = (plan.changes.length * 2) / (35_000 * 0.8);
      if (days > 1) {
        log.info(`Paced to the daily write budget this takes about ${days.toFixed(1)} days (~14,000 updates a day); leave it running.`);
      }
      const result = await applyTidyPlan(client, plan, {
        onProgress: (done, total) => log.progress(`Updated ${done.toLocaleString()} / ${total.toLocaleString()}…`),
        onWait: (until) => log.warn(`Rate limit reached: waiting until ${until.toLocaleString()} for the window to reset…`),
        signal: cancelSignal(),
      });
      if (result.cancelled) {
        const left = plan.changes.length - result.updated - result.failed;
        log.warn(`Tidy stopped by user: ${result.updated.toLocaleString()} updated, ${left.toLocaleString()} left. Run tidy again to continue.`);
      } else {
        log.success(`Updated ${result.updated.toLocaleString()} record(s) in Teal.`);
      }
      if (result.failed > 0) {
        log.warn(`${result.failed.toLocaleString()} update(s) failed (changed since the plan, or rejected); run tidy again to retry them.`);
      }
      return;
    }

    if (mode === 'polish') {
      // Authenticate — OAuth sessions take priority over app-password credentials.
      const oauthDids = await listOAuthSessions();
      if (oauthDids.length >= 1 && !args.password) {
        const did = args.handle && args.handle.startsWith('did:') ? args.handle : oauthDids[0]!;
        const handle = await getOAuthHandle(did);
        log.info(`Using OAuth session for ${handle ?? did}`);
        const oauthAgent = await restoreOAuthSession(did);
        if (oauthAgent) {
          client = oauthAgent as Client;
        }
      }
      if (!client) {
        if (!args.handle || !args.password) {
          const creds = loadCredentials();
          if (creds) {
            args.handle = creds.handle;
            args.password = creds.password;
            log.info(`Using saved credentials for: ${creds.handle}`);
          } else {
            throw new Error('Polish mode requires authentication. Run --oauth-login or pass --handle and --password.');
          }
        }
        client = await login(args.handle, args.password, args.pds ?? cfg.SLINGSHOT_RESOLVER);
      }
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
        await crossPostTealPlays();
        return;
      }
      const polishPlanFile = writePolishPlan(plan, getMalachiteLogsDir());
      log.info(`Full plan (one JSON line per legacy record: backfill or delete): ${polishPlanFile}`);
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
      log.success('Migration complete!');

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

    // Authenticate — OAuth sessions take priority over app-password credentials.
    const oauthDids = await listOAuthSessions();
    if (oauthDids.length >= 1 && !args.password) {
      const did = args.handle && args.handle.startsWith('did:') ? args.handle : oauthDids[0]!;
      const handle = await getOAuthHandle(did);
      log.info(`Using OAuth session for ${handle ?? did}`);
      const oauthAgent = await restoreOAuthSession(did);
      if (oauthAgent) {
          client = oauthAgent as Client;
      } else {
        log.warn('OAuth session could not be restored — falling back to app-password credentials.');
      }
    }
    if (!client) {
      if (!args.handle || !args.password) {
        const creds = loadCredentials();
        if (creds) {
          args.handle = creds.handle;
          args.password = creds.password;
          log.info(`Using saved credentials for: ${creds.handle}`);
        } else {
          throw new Error('No stored OAuth session and no app-password credentials found. Run --oauth-login to authenticate.');
        }
      }
      log.debug('Authenticating...');
      client = await login(args.handle, args.password, args.pds ?? cfg.SLINGSHOT_RESOLVER);
    }
    log.debug('Authentication successful');
    if (args.rocksky) await ensureRockskyAccess(client, dryRun);

    log.section('Loading Records');
    let records: PlayRecord[];
    let rawRecordCount: number;
    const isDebug = isVerbose;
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
      }, cfg, isDebug, artistResolver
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
      const youtubeRecords = parseYouTubeMusicJson(args.input!);
      rawRecordCount = youtubeRecords.length;
      records = youtubeRecords.map(record => convertYouTubeMusicToPlayRecord(record, cfg, isDebug)).filter((r): r is PlayRecord => r !== null);
    } else if (mode === 'listenbrainz') {
      log.info('Importing from ListenBrainz export...');
      const listenbrainzRecords = parseListenBrainzJson(args.input!);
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

      records = filterNewRecords(records, existingMap);
      const newToTeal = new Set(records);
      alreadyInTeal = originalRecords.filter((record) => !newToTeal.has(record));
      if (carSyncOk) existingForRecheck = existingMap;

      if (records.length === 0 && carSyncOk) {
        log.success('All records already exist in Teal. Nothing to import!');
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
        log.info(`Saved for review: ${file}`);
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
      if (args.fresh) {
        clearImportState(primaryInput, mode);
        log.info('Starting fresh import (previous state cleared)');
      } else {
        importState = loadImportState(primaryInput, mode);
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
        importState = createImportState(primaryInput, mode, totalRecords);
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
      }
    );

    log.blank();
    if (result.cancelled) {
      log.warn(`Stopped: ${result.successCount.toLocaleString()} processed`);
      if (importState) log.info('Progress saved. Run the same command again to resume where you left off.');
    } else if (dryRun) {
      const modeLabel = mode === 'combined' ? 'COMBINED' : mode === 'sync' ? 'SYNC' : '';
      log.success(`Dry run complete${modeLabel ? ` (${modeLabel})` : ''}`);
    } else {
      const modeLabel = mode === 'combined' ? 'Combined' : mode === 'sync' ? 'Sync' : 'Import';
      log.success(`${modeLabel} complete!`);
      log.info(`Processed: ${result.successCount.toLocaleString()} (${result.errorCount.toLocaleString()} failed)`);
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
  } catch (error) {
    const err = error as Error;
    if (err.message === 'Operation cancelled by user' || isImportCancelled()) {
      log.blank();
      log.warn('Operation cancelled by user');
      await exit(0);
    }
    log.blank();
    log.fatal('A fatal error occurred:');
    log.error(err.message);
    if (log.getLevel() <= LogLevel.DEBUG) {
      console.error(err.stack);
    }
    await exit(1);
  } finally {
    await stopTui();
    if (lastfmTempFile) {
      try { fs.unlinkSync(lastfmTempFile); } catch { /* best-effort cleanup */ }
    }
    console.log('\x1b[2mEnjoying Malachite? Support development: Ko-fi https://ko-fi.com/ewancroft · GitHub Sponsors https://github.com/sponsors/ewanc26 · Liberapay https://liberapay.com/ewanc26/\x1b[0m\n');
    log.closeLogFile();
  }
}
