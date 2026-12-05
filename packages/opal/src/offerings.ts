/** What Opal offers, declared once for its terminal wizard, `--help` and opal-web. */
import type { Platform } from './types.js';

export interface PlatformOffering {
  value: Platform;
  label: string;
  /** Which export file to use. */
  hint: string;
}

export const PLATFORMS: readonly PlatformOffering[] = [
  { value: 'twitter', label: 'Twitter / X', hint: 'tweets.js from your archive' },
  { value: 'mastodon', label: 'Mastodon', hint: 'outbox.json from your export' },
  { value: 'threads', label: 'Threads', hint: 'JSON export' },
  { value: 'nostr', label: 'Nostr', hint: 'JSON array of events' },
];
