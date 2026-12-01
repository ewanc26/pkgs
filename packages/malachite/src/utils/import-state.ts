import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileImportStore } from '@ewanc26/croft-click-core/node';
import type { ImportStateStore } from '@ewanc26/croft-click-core/import-state';
import type { PlayRecord } from '../types.js';
import { log } from './logger.js';
import { getMalachiteStateDir } from './platform.js';

/**
 * Import state for resume functionality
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
  lastSuccessfulIndex: number;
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
 * Load import state from disk
 */
export function loadImportState(inputFile: string, mode: string): ImportState | null {
  const state = importStore().load(importKey(inputFile, mode));
  if (!state) return null;

  // Check if input file has changed
  if (state.inputFileHash !== calculateFileHash(inputFile)) {
    log.warn('Input file has changed since last import - starting fresh');
    return null;
  }

  return state;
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
  totalRecords: number
): ImportState {
  return {
    version: '1.0',
    startedAt: new Date().toISOString(),
    lastUpdatedAt: new Date().toISOString(),
    inputFile,
    inputFileHash: calculateFileHash(inputFile),
    totalRecords,
    processedRecords: 0,
    successfulRecords: 0,
    failedRecords: 0,
    lastSuccessfulIndex: -1,
    mode,
    completed: false,
  };
}

/**
 * Update import state after batch
 */
export function updateImportState(
  state: ImportState,
  batchIndex: number,
  successCount: number,
  errorCount: number
): void {
  state.processedRecords += successCount + errorCount;
  state.successfulRecords += successCount;
  state.failedRecords += errorCount;
  
  if (successCount > 0) {
    state.lastSuccessfulIndex = batchIndex;
  }
  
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
 * Display resume information
 */
export function displayResumeInfo(state: ImportState): void {
  const elapsed = Date.now() - new Date(state.startedAt).getTime();
  const elapsedHours = Math.floor(elapsed / (1000 * 60 * 60));
  const elapsedMinutes = Math.floor((elapsed % (1000 * 60 * 60)) / (1000 * 60));
  
  const remaining = state.totalRecords - state.processedRecords;
  const progress = ((state.processedRecords / state.totalRecords) * 100).toFixed(1);
  
  log.section('Resuming Previous Import');
  log.info(`Started: ${new Date(state.startedAt).toLocaleString()}`);
  log.info(`Progress: ${state.processedRecords.toLocaleString()}/${state.totalRecords.toLocaleString()} (${progress}%)`);
  log.info(`Successful: ${state.successfulRecords.toLocaleString()}`);
  
  if (state.failedRecords > 0) {
    log.warn(`Failed: ${state.failedRecords.toLocaleString()}`);
  }
  
  log.info(`Remaining: ${remaining.toLocaleString()} records`);
  
  if (elapsedHours > 0) {
    log.info(`Time elapsed: ${elapsedHours}h ${elapsedMinutes}m`);
  } else if (elapsedMinutes > 0) {
    log.info(`Time elapsed: ${elapsedMinutes}m`);
  }
  
  log.blank();
}

/**
 * Filter records to skip already processed ones
 */
export function filterUnprocessedRecords(
  records: PlayRecord[],
  state: ImportState
): PlayRecord[] {
  if (state.lastSuccessfulIndex < 0) {
    return records;
  }
  
  // Skip records up to and including the last successful index
  const startIndex = state.lastSuccessfulIndex + 1;
  
  if (startIndex >= records.length) {
    return [];
  }
  
  return records.slice(startIndex);
}

/**
 * Get the starting index for resume
 */
export function getResumeStartIndex(state: ImportState): number {
  return state.lastSuccessfulIndex + 1;
}
