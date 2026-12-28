import { Client } from '@atproto/lex'

export type AtpAgent = Client;

export interface LastFmCsvRecord {
  uts: string;
  utc_time: string;
  artist: string;
  artist_mbid?: string;
  album: string;
  album_mbid?: string;
  track: string;
  track_mbid?: string;
}

export interface PlayRecordArtist {
  artistName: string;
  artistMbId?: string;
}

export interface PlayRecord {
  $type: string;
  trackName: string;
  /** Optional, matching the lexicon — see the note in croft-click-core's types. */
  artists?: PlayRecordArtist[];
  playedTime: string;
  submissionClientAgent: string;
  musicServiceUri: string;
  releaseName?: string;
  releaseMbId?: string;
  recordingMbId?: string;
  /** ISRC of the recording, per the lexicon. Set by MusicBrainz enrichment. */
  isrc?: string;
  /** Track length in seconds — set from Apple Music "Media Duration In Milliseconds". */
  duration?: number;
  originUri?: string;
}

export interface CommandLineArgs {
  // Help
  help?: boolean;
  /** Run as `malachite tui`: a restart comes back on the full screen. */
  tui?: boolean;
  /** Read by the interface from the command line itself; kept so a restart has it. */
  'no-tui'?: boolean;
  
  // Authentication
  handle?: string;
  
  // Input
  input?: string;
  'spotify-input'?: string;
  'apple-input'?: string;
  'apple-daily-tracks'?: string;
  'apple-library'?: string;
  /** Keep every Apple Music playback segment instead of one play per listen. */
  'apple-raw-plays'?: boolean;
  enrich?: boolean;
  /**
   * Publish Apple Music plays that still have no artist after enrichment.
   * Off by default: Malachite refuses to publish an incomplete import rather
   * than filling your scrobbles with unattributed plays.
   */
  'allow-unresolved-apple'?: boolean;
  /**
   * Apple Music plays still without an artist: stop the import (default),
   * skip them (saved to the logs directory), or allow them unattributed.
   */
  'unresolved-apple'?: UnresolvedAppleAction;
  /** JSON file of hand-written artists for unattributed Apple Music plays. */
  'apple-artist-overrides'?: string;
  /** JSON file of artist spellings to keep, pin to an MBID or rename (tidy, --canonical-artists). */
  'artist-overrides'?: string;
  /** Rewrite artist names to their MusicBrainz names before comparing and publishing. */
  'canonical-artists'?: boolean;
  /** Publish even when MusicBrainz couldn't be asked about some artist names. */
  'allow-musicbrainz-gaps'?: boolean;
  'youtube-input'?: string;
  /** YouTube-only: drop everything outside Google's auto-generated music channels. */
  'songs-only'?: boolean;
  'listenbrainz-input'?: string;

  // Fetch Last.fm scrobbles directly from the API instead of --input.
  // Requires a personal API key — see https://www.last.fm/api/account/create.
  'lastfm-user'?: string;
  'lastfm-api-key'?: string;
  
  // Mode
  mode?: string;
  
  // Batch configuration
  'batch-size'?: string;
  'batch-delay'?: string;
  
   // Import options
  reverse?: boolean;
  yes?: boolean;
  'dry-run'?: boolean;
  aggressive?: boolean;
  /** Disable Malachite's quota headroom and safety pacing (explicitly unsafe). */
  'danger-zone'?: boolean;
  'stop-at-margin'?: boolean;
  fresh?: boolean;
  'non-interactive'?: boolean;
  // Deduplicate: same-artist+track window in seconds. Same listen if within
  // this many seconds of an existing record (default 60).
  'dedup-window'?: number;
  /** Also write plays as rocksky scrobbles (import, polish), or dedupe them (deduplicate). */
  rocksky?: boolean;
  /**
   * Deduplicate and combined: match "A feat. B" with "A". Opt-in for now;
   * probably the right default (the existing-record check already does it).
   */
  'match-primary-artist'?: boolean;
  /** Apple catalogue storefronts to search with --enrich, comma-separated (e.g. "ru,am"). */
  'apple-storefront'?: string;
  /** Tidy: which fixes to plan, comma-separated (artists, albums, mbids). */
  'tidy-fields'?: string;
  'spotify-export'?: string;
  /** Tidy: a saved plan file to write instead of planning again. */
  'apply-plan'?: string;
  /** Tidy: also update records whose only change is an artist MBID. */
  'tidy-artist-mbids'?: boolean;
  'fill-artists'?: boolean;
  /** Tracks per batched MusicBrainz recording search (default 5). */
  'musicbrainz-batch-size'?: number;
  'recording-lookup'?: string;
  'listenbrainz-token'?: string;
  'clear-cache'?: boolean;
  'clear-all-caches'?: boolean;
  'clear-credentials'?: boolean;

  // OAuth
  'oauth-login'?: boolean;
  'logout'?: string;  // undefined = not requested; '' = logout first session; DID string = logout specific
  'list-sessions'?: boolean;

  // Output
  verbose?: boolean;
  quiet?: boolean;
  dev?: boolean;
  
  // Legacy flags (for backwards compatibility)
  file?: string;
  'spotify-file'?: string;
  identifier?: string;
  'reverse-chronological'?: boolean;
  sync?: boolean;
  spotify?: boolean;
  combined?: boolean;
  'remove-duplicates'?: boolean;
}

export interface PublishResult {
  successCount: number;
  errorCount: number;
  cancelled: boolean;
}

export interface Config {
  MIN_RECORDS_FOR_SCALING: number;
  BASE_BATCH_SIZE: number;
  MAX_BATCH_SIZE: number;
  SCALING_FACTOR: number;
  DEFAULT_BATCH_DELAY: number;

  DEFAULT_BATCH_SIZE: number;   // from rate limiter
  MIN_BATCH_DELAY: number;      // from rate limiter
  RECORDS_PER_DAY_LIMIT: number;
  SAFETY_MARGIN: number;
  AGGRESSIVE_SAFETY_MARGIN: number;

  SLINGSHOT_RESOLVER: string;

  RECORD_TYPE: string;
}

export type UnresolvedAppleAction = 'stop' | 'skip' | 'allow';
