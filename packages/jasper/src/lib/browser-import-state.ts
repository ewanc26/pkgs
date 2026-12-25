/**
 * Browser-compatible import state persistence
 * Uses localStorage to store import progress for resumable sessions
 */

import type { Target } from "../core/types.js";

/**
 * Browser import state (subset of ImportState for localStorage)
 */
export interface BrowserImportState {
  /** The account the progress belongs to. Absent in older saves. */
  did?: string;
  /** File name for display */
  fileName: string;
  /** File size for verification */
  fileSize: number;
  /** File last modified timestamp */
  fileLastModified: number;
  /** Target platform */
  target: Target;
  /** Gallery URI (Grain only) */
  galleryUri: string;
  /** Gallery title (Grain only) */
  galleryTitle: string;
  /** Total posts found */
  totalPosts: number;
  /** ISO timestamps of imported posts */
  importedTimestamps: string[];
  /** ISO timestamps of skipped posts */
  skippedTimestamps: string[];
  /** ISO timestamps of failed posts */
  failedTimestamps: string[];
  /** When this session was created */
  createdAt: string;
  /** When the last import occurred */
  lastImportAt: string | null;
  /** Posts imported today */
  dailyImported: number;
  /** When daily counter resets */
  dailyResetAt: string;
}

/** The run saved last, which is the one offered for resuming. */
const STORAGE_KEY = "jasper_import_state";
/** The last run for each target and account, so that one cannot write over another. */
const STATES_KEY = "jasper_import_states";

function loadStates(): Record<string, BrowserImportState> {
  try {
    return JSON.parse(localStorage.getItem(STATES_KEY) ?? "{}");
  } catch {
    return {};
  }
}

/** The account a save is for. Older saves only show it in their gallery. */
function accountOf(state: BrowserImportState): string | undefined {
  return state.did ?? state.galleryUri?.match(/^at:\/\/([^/]+)\//)?.[1];
}

function keyOf(state: { target?: Target; did?: string }): string {
  return `${state.target ?? "grain"}:${state.did}`;
}

/** Saves older than 30 days are forgotten. */
function isStale(state: BrowserImportState): boolean {
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  return new Date(state.createdAt) < thirtyDaysAgo;
}

/**
 * Save import state to localStorage
 */
export function saveBrowserImportState(state: BrowserImportState): void {
  try {
    const states = loadStates();
    // A save from before runs were kept apart is only in the old place.
    const last = loadBrowserImportState();
    const did = last && accountOf(last);
    if (last && did) states[keyOf({ ...last, did })] ??= last;
    if (state.did) states[keyOf(state)] = state;
    localStorage.setItem(STATES_KEY, JSON.stringify(states));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    console.warn("Failed to save import state:", error);
  }
}

/**
 * Load import state from localStorage
 */
export function loadBrowserImportState(): BrowserImportState | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;

    const state = JSON.parse(stored) as BrowserImportState;

    if (isStale(state)) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }

    return state;
  } catch (error) {
    console.warn("Failed to load import state:", error);
    return null;
  }
}

/** Forget one target and account's saved run, or every one of them. */
export function clearBrowserImportState(only?: { target?: Target; did?: string }): void {
  try {
    if (!only) {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(STATES_KEY);
      return;
    }
    const states = loadStates();
    delete states[keyOf(only)];
    localStorage.setItem(STATES_KEY, JSON.stringify(states));
    const last = loadBrowserImportState();
    // An old save that names no account goes with whoever clears its target.
    if (last && keyOf({ ...last, did: accountOf(last) ?? only.did }) === keyOf(only)) {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch (error) {
    console.warn("Failed to clear import state:", error);
  }
}

/** The saved run for this target and account, if there is one. */
export function loadBrowserImportStateFor(target: Target, did: string): BrowserImportState | null {
  const kept = loadStates()[`${target}:${did}`];
  if (kept && !isStale(kept)) return kept;
  // A save from before runs were kept apart.
  const last = loadBrowserImportState();
  return last && (last.target ?? "grain") === target && stateBelongsTo(last, did) ? last : null;
}

/**
 * Check if the uploaded file matches the saved state
 */
export function fileMatchesState(
  file: File,
  state: BrowserImportState,
): boolean {
  return (
    file.name === state.fileName &&
    file.size === state.fileSize &&
    file.lastModified === state.fileLastModified
  );
}

/**
 * Whether saved progress was made on this account. A save from before the
 * account was recorded counts only if its gallery is the account's own.
 */
export function stateBelongsTo(
  state: { did?: string; galleryUri: string },
  did: string,
): boolean {
  return state.did
    ? state.did === did
    : state.galleryUri.startsWith(`at://${did}/`);
}

/**
 * Create a new browser import state
 */
export function createBrowserImportState(
  file: File,
  galleryUri: string,
  galleryTitle: string,
  totalPosts: number,
  _dailyLimit: number,
  target: Target = "grain",
  did?: string,
): BrowserImportState {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);

  return {
    did,
    fileName: file.name,
    fileSize: file.size,
    fileLastModified: file.lastModified,
    target,
    galleryUri,
    galleryTitle,
    totalPosts,
    importedTimestamps: [],
    skippedTimestamps: [],
    failedTimestamps: [],
    createdAt: now.toISOString(),
    lastImportAt: null,
    dailyImported: 0,
    dailyResetAt: tomorrow.toISOString(),
  };
}

/**
 * Check if daily limit has been reached
 */
export function isBrowserDailyLimitReached(
  state: BrowserImportState,
  dailyLimit: number,
): boolean {
  const now = new Date();
  const resetAt = new Date(state.dailyResetAt);

  if (now >= resetAt) {
    return false; // New day, limit not reached
  }

  return state.dailyImported >= dailyLimit;
}

/**
 * Update state for a new day (reset daily counter)
 */
export function updateBrowserForNewDay(
  state: BrowserImportState,
): BrowserImportState {
  const now = new Date();
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(0, 0, 0, 0);

  return {
    ...state,
    dailyImported: 0,
    dailyResetAt: tomorrow.toISOString(),
  };
}

/**
 * Get remaining posts to import
 */
export function getBrowserRemainingPosts(state: BrowserImportState): number {
  // Failed posts are tried again, so they still remain.
  const done = new Set([...state.importedTimestamps, ...state.skippedTimestamps]);
  for (const failed of state.failedTimestamps) done.delete(failed);
  return state.totalPosts - done.size;
}

/**
 * Format state for display
 */
export function formatBrowserImportStateSummary(
  state: BrowserImportState,
): string {
  const remaining = getBrowserRemainingPosts(state);
  const imported = state.importedTimestamps.length;
  const skipped = state.skippedTimestamps.length;

  return [
    `File: ${state.fileName}`,
    `Target: ${state.target === "spark" ? "Spark" : "Grain"}`,
    state.target === "grain"
      ? state.galleryTitle
        ? `Gallery: ${state.galleryTitle}`
        : "Galleries: one per post"
      : null,
    `Progress: ${imported} imported, ${skipped} skipped`,
    `Remaining: ${remaining} posts`,
    `Today: ${state.dailyImported} imported`,
  ]
    .filter(Boolean)
    .join("\n");
}
