import type { Client } from '@atproto/lex';
import * as fs from 'fs';
import * as path from 'path';
import { RECORD_TYPE } from '../config.js';
import * as ui from '../utils/ui.js';
import { log } from '../utils/logger.js';
import {
  analyzeArtistNames as coreAnalyze,
  applyArtistCleanup as coreApply,
  buildCleanupBackup,
  type CleanupOptions,
  type CleanupPlan,
  type CleanupResult,
} from '@ewanc26/croft-click-core';

export type { CleanupBackup, CleanupPlan, CleanupResult } from '@ewanc26/croft-click-core';
export { buildArtistCleanupPlan } from '@ewanc26/croft-click-core';

/**
 * Artist-name cleanup subtool.
 *
 * Repairs records imported before YouTube's "<Artist> - Topic" channel names
 * were stripped (issue #205). The fetch / plan / write logic lives in
 * @ewanc26/croft-click-core and is shared with the web frontend; this module
 * adds the CLI display layer.
 */

/**
 * Fetch the repo via CAR and build a cleanup plan. Read-only — performs no
 * writes.
 */
export async function analyzeArtistNames(client: Client): Promise<CleanupPlan> {
  log.section('Analyzing Imported Records');
  const start = Date.now();

  ui.startSpinner('📦 Fetching repo via CAR export...');
  let plan: CleanupPlan;
  try {
    plan = await coreAnalyze(client);
  } catch (err) {
    ui.failSpinner('Failed to fetch repo via CAR export');
    throw err;
  }

  ui.succeedSpinner(
    `Scanned ${plan.scanned.toLocaleString()} ${RECORD_TYPE} records in ${((Date.now() - start) / 1000).toFixed(1)}s`
  );
  return plan;
}

/**
 * Display a human-readable summary of a cleanup plan.
 */
export function displayCleanupPlan(plan: CleanupPlan, dryRun = false): void {
  log.section(dryRun ? 'Cleanup Preview (DRY RUN)' : 'Cleanup Plan');
  log.info(`Production records scanned: ${plan.scanned.toLocaleString()}`);
  log.info(`Artist names still carrying a YouTube channel suffix: ${plan.changes.length.toLocaleString()}`);
  log.blank();

  if (plan.changes.length === 0) return;

  const exampleCount = Math.min(5, plan.changes.length);
  log.info('Examples:');
  for (let i = 0; i < exampleCount; i++) {
    const change = plan.changes[i]!;
    log.info(`  ${i + 1}. ${change.before}  →  ${change.after}  (${change.value.trackName})`);
  }
  if (plan.changes.length > exampleCount) {
    log.info(`     ... and ${(plan.changes.length - exampleCount).toLocaleString()} more`);
  }
  log.blank();
}

/**
 * Save the records a cleanup run is about to rewrite, before anything is
 * written, so the originals can be restored by hand.
 *
 * Returns the file written. The caller must not proceed without it.
 */
export function writeCleanupBackup(plan: CleanupPlan, dir: string = process.cwd()): string {
  const backup = buildCleanupBackup(plan);
  const file = path.join(dir, `malachite-cleanup-backup-${backup.createdAt.replace(/[:.]/g, '-')}.json`);
  // Owner-only: the file contains the listening history being repaired.
  fs.writeFileSync(file, JSON.stringify(backup, null, 2) + '\n', { mode: 0o600 });
  return file;
}

/** Re-export the shared executor so the CLI and web write through one path. */
export async function applyArtistCleanup(
  client: Client,
  plan: CleanupPlan,
  opts?: CleanupOptions
): Promise<CleanupResult> {
  return coreApply(client, plan, opts);
}
