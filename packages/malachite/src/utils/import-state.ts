import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileImportStore } from '@ewanc26/croft-click-core/node';
import type { ImportStateStore } from '@ewanc26/croft-click-core/import-state';
import { log } from './logger.js';
import { getMalachiteStateDir } from './platform.js';

/**
 * Import state for resume functionality.
 *
 * Resume is handled by the existing-records filter (it only queues records that
 * are missing from Teal) plus deterministic rkeys, so the state is a progress
 * record rather than a position to slice from. Old v1 state files stored a raw
 * `lastSuccessfulIndex` which was misapplied to the filtered list; they are
 * ignored safely (see `isImportStateCompatible`).
 */
export interface ImportState {
  version: string;
  startedAt: string;
  lastUpdatedAt: string;
  inputFile: string;
  inputFileHash: string;
  totalRecords: number;
  processedRecords: number;
  successfulRecords: number;
  failedRecords: number;
  /** Kept for backwards-compatible reads of old state files; never used to resume. */
  lastSuccessfulIndex?: number;
  /** Sort direction; a change makes a saved position meaningless. */
  reverse: boolean;
  mode: 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync';
  completed: boolean;
}

/** The store key for an import: a short hash of the input file and mode. */
function importKey(inputFile: string, mode: string): string {
  return crypto.createHash('md5').update(inputFile + mode).digest('hex').substring(0, 8);
}

/** Saved imports live in `<state dir>/state/import-<key>.json`. */
function importStore(): ImportStateStore<ImportState> {
  return fileImportStore<ImportState>({
    dir: path.join(getMalachiteStateDir(), 'state'),
    fileName: (key) => `import-${key}.json`,
    onError: () => log.error('Failed to save state file - progress may be lost on restart'),
  });
}

/**
 * Calculate hash of input file for change detection
 */
export function calculateFileHash(filePath: string): string {
  if (!fs.existsSync(filePath)) {
    return '';
  }
  
  const stats = fs.statSync(filePath);
  if (stats.isDirectory()) {
    // For directories (like Spotify exports), hash the directory name and modification time
    return crypto
      .createHash('md5')
      .update(filePath + stats.mtime.toISOString())
      .digest('hex');
  }
  
  // For files, hash the content: a re-fetched export with identical rows must
  // match, and any changed row must not (size and mtime do neither reliably).
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * Load import state from disk.
 *
 * Old (v1/index-based) state and state whose total or sort direction no longer
 * matches are ignored so a stale position can never be applied to a different
 * list. The file is left in place; a fresh import overwrites it.
 */
export function loadImportState(
  inputFile: string,
  mode: string,
  options: { totalRecords: number; reverse: boolean }
): ImportState | null {
  const state = importStore().load(importKey(inputFile, mode));
  if (!state) return null;

  if (!isImportStateCompatible(state, inputFile, options)) {
    log.warn('Previous import state is incompatible with this run (file, total, direction, or format changed) - starting fresh');
    return null;
  }

  return state;
}

/**
 * Whether a saved state can safely describe this run. Exported so the resume
 * logic can be unit-tested without touching the filesystem.
 */
export function isImportStateCompatible(
  state: ImportState,
  inputFile: string,
  options: { totalRecords: number; reverse: boolean }
): boolean {
  if (state.version !== '2') return false;
  if (typeof state.reverse !== 'boolean') return false;
  if (state.inputFileHash !== calculateFileHash(inputFile)) return false;
  if (state.totalRecords !== options.totalRecords) return false;
  if (state.reverse !== options.reverse) return false;
  return true;
}

/**
 * Save import state to disk
 */
export function saveImportState(state: ImportState): void {
  state.lastUpdatedAt = new Date().toISOString();
  importStore().save(importKey(state.inputFile, state.mode), state);
}

/**
 * Create initial import state
 */
export function createImportState(
  inputFile: string,
  mode: 'lastfm' | 'spotify' | 'apple' | 'youtube' | 'listenbrainz' | 'combined' | 'sync',
  totalRecords: number,
  reverse: boolean
): ImportState {
  return {
    version: '2',
    startedAt: new Date().toISOString(),
    lastUpdatedAt: new Date().toISOString(),
    inputFile,
    inputFileHash: calculateFileHash(inputFile),
    totalRecords,
    processedRecords: 0,
    successfulRecords: 0,
    failedRecords: 0,
    reverse,
    mode,
    completed: false,
  };
}

/**
 * Record the outcome of a batch.
 *
 * The resume point is never advanced past failed records: failed batches are
 * not "processed" for resume purposes, so a later run (which re-queues missing
 * records via the existing-records filter) will retry them.
 */
export function updateImportState(
  state: ImportState,
  successCount: number,
  errorCount: number
): void {
  // Only successful records advance progress. Failures stay "unprocessed" so the
  // next run retries them instead of stepping over them.
  state.processedRecords += successCount;
  state.successfulRecords += successCount;
  state.failedRecords += errorCount;
  saveImportState(state);
}

/**
 * Mark import as completed
 */
export function completeImport(state: ImportState): void {
  state.completed = true;
  saveImportState(state);
}

/**
 * Clear import state (for fresh start)
 */
export function clearImportState(inputFile: string, mode: string): void {
  importStore().clear(importKey(inputFile, mode));
}

/**
 * Display resume information.
 *
 * The counts are a progress record; the actual resume is the existing-records
 * filter, which re-queues anything still missing from Teal.
 */
export function displayResumeInfo(state: ImportState): void {
  const elapsed = Date.now() - new Date(state.startedAt).getTime();
  const elapsedHours = Math.floor(elapsed / (1000 * 60 * 60));
  const elapsedMinutes = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
  
  const remaining = Math.max(0, state.totalRecords - state.processedRecords);
  const progress = ((state.processedRecords / state.totalRecords) * 100).toFixed(1);
  
  log.section('Resuming Previous Import');
  log.info(`Started: ${new Date(state.startedAt).toLocaleString()}`);
  log.info(`Progress: ${state.processedRecords.toLocaleString()}/${state.totalRecords.toLocaleString()} (${progress}%)`);
  log.info(`Successful: ${state.successfulRecords.toLocaleString()}`);
  
  if (state.failedRecords > 0) {
    log.warn(`Failed: ${state.failedRecords.toLocaleString()}`);
  }
  
  log.info(`Remaining: ${remaining.toLocaleString()} records (missing records will be re-checked against Teal)`);
  
  if (elapsedHours > 0) {
    log.info(`Time elapsed: ${elapsedHours}h ${elapsedMinutes}m`);
  } else if (elapsedMinutes > 0) {
    log.info(`Time elapsed: ${elapsedMinutes}m`);
  }
  
  log.blank();
}
