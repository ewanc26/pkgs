/**
 * Web-specific caching for the malachite import wizard.
 * Uses sessionStorage for records cache (per-tab, survives page reload),
 * localStorage for import progress (survives closing the tab),
 * and localStorage for credentials (persists across sessions).
 *
 * All operations are wrapped in try-catch so cache failures never block
 * the import flow — everything falls back to re-fetching gracefully.
 */

import type { ImportMode } from '#lib/types.js';

// ─── Import state (localStorage) ───────────────────────────────────────────
// Kept in localStorage, not sessionStorage, so an import survives closing the
// tab (#123). It is keyed to one import by a fingerprint of its files and options.

const KEY_IMPORT_STATE = 'malachite:import-state';

export interface SavedImportState {
  mode: ImportMode;
  recordsProcessed: number;
  totalRecords: number;
  timestamp: number;
  /** Identifies the files and options the progress belongs to. See importFingerprint. */
  fingerprint: string;
}

export function saveImportState(state: SavedImportState): void {
  try {
    localStorage.setItem(KEY_IMPORT_STATE, JSON.stringify(state));
  } catch {
    // localStorage full or unavailable — silently ignore.
  }
}

export function loadImportState(): SavedImportState | null {
  try {
    const raw = localStorage.getItem(KEY_IMPORT_STATE);
    if (!raw) return null;
    return JSON.parse(raw) as SavedImportState;
  } catch {
    return null;
  }
}

export function clearImportState(): void {
  try { localStorage.removeItem(KEY_IMPORT_STATE); } catch { /* ignore */ }
}

/**
 * Identifies one import: its mode, the options that change which records are
 * imported and in what order, and the files. A resume only applies when the
 * fingerprint matches, so a different export never skips records.
 */
export function importFingerprint(
  mode: ImportMode,
  options: { reverseOrder: boolean; songsOnly: boolean },
  files: File[],
): string {
  const parts = [
    mode,
    options.reverseOrder ? 'reverse' : 'forward',
    options.songsOnly ? 'songs' : 'all',
    ...files.map((f) => `${f.name}:${f.size}:${f.lastModified}`),
  ].join('|');
  let hash = 0x811c9dc5;
  for (let i = 0; i < parts.length; i++) {
    hash ^= parts.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${files.length}:${hash.toString(16)}`;
}

// ─── Records cache (sessionStorage, 24h TTL) ──────────────────────────────

const KEY_CACHE_PREFIX = 'malachite:records:';
const RECORDS_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

interface RecordsCacheEntry {
  v: number;
  did: string;
  ts: number;
  entries: Array<[string, { uri: string; cid: string; value: unknown }]>;
}

function recordsCacheKey(did: string): string {
  return KEY_CACHE_PREFIX + did;
}

/**
 * Save a map of existing records to sessionStorage keyed by user DID.
 * Silently fails if storage is full — import continues with a re-fetch.
 */
export function saveRecordsCache(
  did: string,
  recordsMap: Map<string, { uri: string; cid: string; value: unknown }>,
): void {
  try {
    const cache: RecordsCacheEntry = {
      v: 2,
      did,
      ts: Date.now(),
      entries: Array.from(recordsMap.entries()),
    };
    sessionStorage.setItem(recordsCacheKey(did), JSON.stringify(cache));
  } catch {
    /* storage full — ignore */
  }
}

/**
 * Load cached records for the given DID.
 * Returns null if no cache exists, TTL expired, or DID mismatch.
 */
export function loadRecordsCache(
  did: string,
): Map<string, { uri: string; cid: string; value: unknown }> | null {
  try {
    const raw = sessionStorage.getItem(recordsCacheKey(did));
    if (!raw) return null;
    const cache: RecordsCacheEntry = JSON.parse(raw);
    if (cache.v !== 2 || cache.did !== did || Date.now() - cache.ts > RECORDS_CACHE_TTL) {
      sessionStorage.removeItem(recordsCacheKey(did));
      return null;
    }
    return new Map(cache.entries);
  } catch {
    return null;
  }
}

export function clearRecordsCache(did?: string): void {
  try {
    if (did) {
      sessionStorage.removeItem(recordsCacheKey(did));
    }
  } catch { /* ignore */ }
}

// ─── Credential persistence (localStorage, 7-day TTL) ─────────────────────

const KEY_CREDENTIALS = 'malachite:credentials';
const CREDENTIALS_TTL = 7 * 24 * 60 * 60 * 1000; // 7 days

interface SavedCredentials {
  handle: string;
  /** base64-encoded password (not encryption — avoids casual shoulder-surfing) */
  password: string;
  timestamp: number;
}

/**
 * Save app-password credentials to localStorage.
 * Base64 is NOT encryption — it provides transport-level obscurity on top
 * of HTTPS origin isolation.  This mirrors the CLI's encrypted credentials
 * at a pragmatic level for the web (no Web Crypto ceremony needed).
 */
export function saveCredentials(handle: string, password: string): void {
  try {
    const data: SavedCredentials = {
      handle,
      password: btoa(password),
      timestamp: Date.now(),
    };
    localStorage.setItem(KEY_CREDENTIALS, JSON.stringify(data));
  } catch { /* ignore */ }
}

export function loadCredentials(): { handle: string; password: string } | null {
  try {
    const raw = localStorage.getItem(KEY_CREDENTIALS);
    if (!raw) return null;
    const data: SavedCredentials = JSON.parse(raw);
    if (Date.now() - data.timestamp > CREDENTIALS_TTL) {
      localStorage.removeItem(KEY_CREDENTIALS);
      return null;
    }
    return { handle: data.handle, password: atob(data.password) };
  } catch { return null; }
}

export function hasSavedCredentials(): boolean {
  try { return localStorage.getItem(KEY_CREDENTIALS) !== null; }
  catch { return false; }
}

export function getSavedHandle(): string | null {
  try {
    const raw = localStorage.getItem(KEY_CREDENTIALS);
    if (!raw) return null;
    return (JSON.parse(raw) as SavedCredentials).handle;
  } catch { return null; }
}

export function clearSavedCredentials(): void {
  try { localStorage.removeItem(KEY_CREDENTIALS); } catch { /* ignore */ }
}

// ─── Last.fm API credentials (localStorage) ────────────────────────────────
// A personal Last.fm API key, entered by the user, so the "fetch directly"
// option doesn't ask for it on every visit. Never sent anywhere but
// ws.audioscrobbler.com — there is no Malachite server to leak it to.

const KEY_LASTFM_API = 'malachite:lastfm-api';

export interface SavedLastFmApi {
  username: string;
  apiKey: string;
}

export function saveLastFmApi(username: string, apiKey: string): void {
  try {
    localStorage.setItem(KEY_LASTFM_API, JSON.stringify({ username, apiKey }));
  } catch { /* ignore */ }
}

export function loadLastFmApi(): SavedLastFmApi | null {
  try {
    const raw = localStorage.getItem(KEY_LASTFM_API);
    return raw ? (JSON.parse(raw) as SavedLastFmApi) : null;
  } catch { return null; }
}

export function clearLastFmApi(): void {
  try { localStorage.removeItem(KEY_LASTFM_API); } catch { /* ignore */ }
}

// ─── ListenBrainz user token (localStorage) ────────────────────────────────
// The free ListenBrainz user token, kept so "fetch directly" doesn't ask for
// it on every visit. Like the Last.fm key, it is never sent anywhere but
// api.listenbrainz.org, and there is no Malachite server to leak it to.

const KEY_LISTENBRAINZ_TOKEN = 'malachite:listenbrainz-token';

export function saveListenBrainzToken(token: string): void {
  try {
    localStorage.setItem(KEY_LISTENBRAINZ_TOKEN, JSON.stringify({ token }));
  } catch { /* ignore */ }
}

export function loadListenBrainzToken(): string | null {
  try {
    const raw = localStorage.getItem(KEY_LISTENBRAINZ_TOKEN);
    return raw ? ((JSON.parse(raw) as { token?: string }).token ?? null) : null;
  } catch { return null; }
}

export function clearListenBrainzToken(): void {
  try { localStorage.removeItem(KEY_LISTENBRAINZ_TOKEN); } catch { /* ignore */ }
}
