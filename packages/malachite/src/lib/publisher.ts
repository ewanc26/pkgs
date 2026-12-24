import type { Client } from '@atproto/lex'
import { deterministicRkeys } from '@ewanc26/tid';
import { formatDuration, formatDate } from '../utils/helpers.js';
import { isImportCancelled } from '../utils/killswitch.js';
import { createWriteLimiter } from '../utils/rate-limit-store.js';
import { terminalWaitCallbacks } from '../utils/wait-display.js';
import { DynamicBatchCalculator, ProactiveRatePacer, retryWithBackoff, isRetryableError, isRateLimitError, errorHeaders, applyWritesWithHeaders, normalizeMusicBrainzId, sanitizePlayRecordMusicBrainzIds, estimateImportDuration, formatImportEstimate, isSessionError, waitForSessionRetry, SESSION_LOST_MESSAGE, SESSION_RETRY, type ImportEstimate } from '@ewanc26/croft-click-core';
import { formatLocaleNumber } from '../utils/platform.js';
import type { PlayRecord, Config, PublishResult } from '../types.js';
import { log } from '../utils/logger.js';
import { getTui } from '../utils/tui.js';
import { percentOf, reportWorking } from '@ewanc26/tui/status';
import { POINTS_PER_RECORD, MAX_BATCH_SIZE as MAX_PDS_BATCH_SIZE } from '../config.js';
import {
  ImportState,
  updateImportState,
  completeImport,
} from '../utils/import-state.js';

/** Consecutive 429 responses tolerated before the import stops (#192). */
const MAX_CONSECUTIVE_RATE_LIMITS = 20;

/**
 * A `create` whose rkey already exists in the repo. The PDS signals this as a
 * 409 or with an "already exists" message; the exact shape is not verified
 * against a live PDS.
 */
function isAlreadyExistsError(err: any): boolean {
  return err?.status === 409 || /already exists/i.test(String(err?.message ?? ''));
}

/**
 * Publish records using PROACTIVE rate limiting - never hits rate limits
 * 
 * NEW STRATEGY (Proactive):
 * - Calculate optimal delays to maintain sustainable rate
 * - Spread requests evenly over time
 * - Never approach headroom threshold
 * - Adapt delays based on quota health
 * 
 * SLIDING WINDOW INSIGHT:
 * ATProto rate limits use sliding windows where points used at time T
 * become available at time T + window_duration. By pacing our requests
 * appropriately, we create a steady state where old points become available
 * as we need new ones - maintaining constant throughput without ever
 * hitting limits.
 * 
 * EXAMPLE:
 * Server: 5000 points/hour
 * Target rate: 80% of max = 0.37 rec/s
 * Batch 50 records → wait 135s → steady state at 4000 points
 * Never hits 750-point headroom threshold!
 */
/**
 * Last-chance guard before a record reaches the PDS: enforce the shared Apple
 * artist invariant, then re-run every MusicBrainz ID through
 * `normalizeMusicBrainzId` and drop anything that still doesn't resolve to a
 * valid `mbid:<uuid>` URI. Keeping the CLI diagnostics here preserves useful
 * warnings while sharing the same publication contract as the web publisher.
 */
function sanitizeMbidFields(
  record: PlayRecord,
  opts: { allowUnresolvedApple?: boolean } = {}
): PlayRecord {
  const sanitized = sanitizePlayRecordMusicBrainzIds(record, opts);

  const recordingMbId = normalizeMusicBrainzId(record.recordingMbId);
  if (record.recordingMbId && !recordingMbId) {
    log.warn(`⚠️  Dropping invalid recordingMbId "${record.recordingMbId}" from "${record.trackName}"`);
  }
  if (recordingMbId) sanitized.recordingMbId = recordingMbId;
  else delete sanitized.recordingMbId;

  const releaseMbId = normalizeMusicBrainzId(record.releaseMbId);
  if (record.releaseMbId && !releaseMbId) {
    log.warn(`⚠️  Dropping invalid releaseMbId "${record.releaseMbId}" from "${record.trackName}"`);
  }
  if (releaseMbId) sanitized.releaseMbId = releaseMbId;
  else delete sanitized.releaseMbId;

  if (record.artists) {
    sanitized.artists = record.artists.map((artist) => {
      const artistMbId = normalizeMusicBrainzId(artist.artistMbId);
      if (artist.artistMbId && !artistMbId) {
        log.warn(`⚠️  Dropping invalid artistMbId "${artist.artistMbId}" for "${artist.artistName}"`);
      }
      const sanitizedArtist = { ...artist };
      if (artistMbId) sanitizedArtist.artistMbId = artistMbId;
      else delete sanitizedArtist.artistMbId;
      return sanitizedArtist;
    });
  }

  return sanitized;
}

export async function publishRecordsWithApplyWrites(
  client: Client | null,
  records: PlayRecord[],
  _initialBatchSize: number, // Ignored - kept for backwards compatibility
  _batchDelay: number, // Ignored - kept for backwards compatibility
  config: Config,
  dryRun = false,
  syncMode = false,
  importState: ImportState | null = null,
  dangerZone = false,
  allowUnresolvedApple = false,
  /**
   * Consulted (once) when the import is estimated to take longer than a day:
   * return false to abort. Interactive callers wire this to a confirm prompt;
   * non-interactive or pre-confirmed runs pass nothing (or `--yes`) and the
   * estimate is surfaced as a warning only (#94).
   */
  confirmLongImport?: () => Promise<boolean>,
  /**
   * Opt-in: stop, saving progress, instead of pausing when the next batch would
   * use the reserved share of the quota or the PDS is refusing writes (#332).
   */
  stopAtMargin = false
): Promise<PublishResult> {
  const { RECORD_TYPE } = config;
  const totalRecords = records.length;
  const sanitizeOpts = { allowUnresolvedApple };

  // Preflight the entire import before dry-run output or the first write. This
  // prevents a late unresolved Apple row from being discovered only after
  // earlier batches have already landed.
  records.forEach((record) => { sanitizeMbidFields(record, sanitizeOpts); });

  if (dryRun) {
    return handleDryRun(records, config, syncMode);
  }

  if (!client) {
    throw new Error('Client is required for publishing');
  }

  // Initialize systems
  const rl = createWriteLimiter(client.assertDid, { dangerZone });
  const waits = terminalWaitCallbacks();
  const calculator = new DynamicBatchCalculator(); // For performance metrics
  const pacer = new ProactiveRatePacer(); // NEW: Proactive pacing

  /**
   * Announce a long import once and offer an exit before committing to it
   * (#94). `alreadyPublished` is zero on the saved-capacity pre-flight path
   * and the probe batch's size on the learned-capacity path. Returns false
   * when the caller must abort.
   */
  let longImportAnnounced = false;
  const announceLongImport = async (
    estimate: ImportEstimate,
    alreadyPublished: number
  ): Promise<boolean> => {
    if (longImportAnnounced) return true;
    longImportAnnounced = true;
    if (!estimate.isLongImport) return true;

    log.warn(`⏳  Heads up: this import is estimated to take ${formatImportEstimate(estimate)}.`);
    log.warn(`   The hourly write limit comes from your PDS's headers, but daily write budgets`);
    log.warn(`   aren't advertised, so the real duration can land anywhere in that range.`);
    log.warn(`   If the PDS returns a rate limit (429), the import waits for the time it reports (if it reports none, a minute at first, growing to 15 minutes if it keeps refusing), then retries.`);
    log.warn(`   After 20 rate-limit responses in a row, the next one stops the import; re-running resumes from saved progress.`);
    log.warn(`   The PDS's write quota is shared by every app writing to this account, so other apps may hit the limit too.`);
    log.info(`   Ctrl+C stops gracefully at any time; resuming skips already-published records.`);

    if (!confirmLongImport) return true;
    const proceed = await confirmLongImport();
    if (!proceed) {
      log.warn(
        alreadyPublished > 0
          ? `Long import cancelled — ${formatLocaleNumber(alreadyPublished)} probe record(s) were published and will be skipped on resume.`
          : 'Long import cancelled — nothing has been published yet.'
      );
    }
    return proceed;
  };

  log.section(dangerZone ? 'Danger Zone Import' : 'Proactive Rate-Limited Import');
  if (dangerZone) {
    log.warn('☢️  DANGER ZONE: quota headroom is disabled. This may rate-limit the entire PDS.');
    log.warn('☢️  The PDS still enforces its own limit; this only removes Malachite\'s safety buffer.');
  } else {
    log.info(`🎯 Proactive pacing strategy: Never hit rate limits`);
  }
  log.info(`📊 Batch size: Optimized for sustainable throughput`);
  log.info(`⏱️  Delay: Calculated to maintain steady rate below limit`);
  log.info(`🔄 Sliding window: Points recover as we use them`);
  log.blank();
  
  // Check if we already know server capacity
  const serverCapacity = rl.getServerCapacity();
  let currentBatchSize: number;
  let currentDelay: number;
  
  if (serverCapacity) {
    // We have server info - calculate optimal batch size
    const actualRemaining = rl.getActualRemaining();
    currentBatchSize = pacer.calculateOptimalBatchSize(
      serverCapacity.limit,
      serverCapacity.windowSeconds,
      actualRemaining,
      MAX_PDS_BATCH_SIZE
    );
    
    // Initial delay will be calculated after first batch
    currentDelay = 500;
    
    const quotaPercent = ((actualRemaining / serverCapacity.limit) * 100).toFixed(1);
    log.info(`ℹ️  Using saved server info: ${serverCapacity.limit} points/${serverCapacity.windowSeconds}s`);
    log.info(`ℹ️  Current quota: ${actualRemaining}/${serverCapacity.limit} (${quotaPercent}%)`);
    log.info(`ℹ️  Starting with optimal batch: ${currentBatchSize} records`);
    
    // Show estimated time to completion
    const eta = pacer.estimateTimeToCompletion(
      totalRecords,
      serverCapacity.limit,
      serverCapacity.windowSeconds,
      actualRemaining
    );
    log.info(`⏱️  Estimated time: ~${formatDuration(eta * 1000)} at sustainable rate`);

    // Pre-flight duration range for saved-capacity imports: the advertised
    // window is not the whole story for a long import, so show the honest
    // span and offer an exit before the first write (#94). Nothing has been
    // published at this point.
    const preflightEstimate = estimateImportDuration(totalRecords, serverCapacity.limit, serverCapacity.windowSeconds);
    if (!(await announceLongImport(preflightEstimate, 0))) {
      return handleCancellation(0, 0, totalRecords);
    }
  } else {
    // OPTIMIZED: Smart probe - 50 records (150 points) is safe for all standard rate limits
    // Previous: 10 records was too conservative, causing slow first imports
    // Minimum server: 1000 points/hour → 150 points is only 15% → Very safe
    currentBatchSize = 50;
    currentDelay = 500;
    log.info(`🔍 Smart probe: ${currentBatchSize} records (150 points)`);
    log.info(`ℹ️  Safe for all standard rate limits (min 1000 points/hour)`);
    log.info(`ℹ️  Will optimize after learning server capacity`);
  }
  
  log.blank();
  log.info(`Publishing ${formatLocaleNumber(totalRecords)} records...`);
  log.warn('Press Ctrl+C to stop gracefully after current batch');
  log.blank();

  let successCount = 0;
  let errorCount = 0;
  const startTime = Date.now();

  // Resume is handled before publishing: the existing-records filter only queues
  // records missing from Teal, and rkeys are deterministic, so a restart safely
  // re-sends nothing. We never slice by a saved index (that double-skipped when
  // the filtered list shrank, #283).
  if (importState && importState.processedRecords > 0) {
    log.info(
      `Resuming: ${importState.processedRecords.toLocaleString()} record(s) were published earlier in this import; ` +
      `the remaining ${formatLocaleNumber(totalRecords)} missing record(s) will be checked and published.`
    );
    log.blank();
  }

  // Rkeys are fixed by input order, so a re-sent batch after a restart carries
  // the same rkeys as the attempt that may already be on the PDS (#190).
  const rkeys = deterministicRkeys(records.map((record) => record.playedTime));

  let i = 0;
  let batchCounter = 0;
  let consecutiveRateLimits = 0;
  let sessionRetries = 0;
  const showProgress = () => getTui()?.progress({ label: 'Importing', done: i, total: totalRecords });
  showProgress();
  
  while (i < totalRecords) {
    // Check killswitch
    if (isImportCancelled()) {
      return handleCancellation(successCount, errorCount, totalRecords);
    }

    // Sit out any 429 first, so the batch is sized for the quota that follows.
    if (stopAtMargin && rl.isBlocked()) {
      return stopAtMarginResult(successCount, errorCount, totalRecords);
    }
    await rl.waitOutBlock(isImportCancelled, waits.onWait, waits.retryNow);
    if (isImportCancelled()) {
      return handleCancellation(successCount, errorCount, totalRecords);
    }

    // Get current server capacity and quota
    const capacity = rl.getServerCapacity();
    const actualRemaining = rl.getActualRemaining();
    
    if (!capacity) {
      // Still learning - use probe batch
      log.debug('[Publisher] No capacity info yet, using probe batch');
    } else {
      // Calculate optimal batch size using ACTUAL remaining (not safe quota)
      // The pacer will handle low quota by using recovery mode
      const optimalSize = pacer.calculateOptimalBatchSize(
        capacity.limit,
        capacity.windowSeconds,
        actualRemaining,
        MAX_PDS_BATCH_SIZE,
        POINTS_PER_RECORD,
        totalRecords - i
      );
      
      // Apply adaptive scaling from performance metrics
      const adaptiveScale = calculator.calculateAdaptiveScale();
      const scaledSize = Math.floor(optimalSize * adaptiveScale.scale);
      const finalSize = Math.max(1, Math.min(scaledSize, MAX_PDS_BATCH_SIZE));
      
      // Update batch size if changed significantly
      if (Math.abs(finalSize - currentBatchSize) > 5) {
        log.info(`📊 Batch size: ${currentBatchSize} → ${finalSize} records`);
        if (adaptiveScale.scale !== 1.0) {
          log.info(`   └─ Adaptive: ×${adaptiveScale.scale.toFixed(2)} (${adaptiveScale.reason})`);
        }
        currentBatchSize = finalSize;
      }
    }

    const batch = records.slice(i, Math.min(i + currentBatchSize, totalRecords));
    batchCounter++;
    const progress = ((i / totalRecords) * 100).toFixed(1);

    log.progress(
      `[${progress}%] Batch ${batchCounter} (${i + 1}-${Math.min(i + currentBatchSize, totalRecords)}) [${currentBatchSize} records]`
    );
    reportWorking(`Publishing: ${i.toLocaleString()} / ${totalRecords.toLocaleString()}`, percentOf(i, totalRecords));

    const batchStartTime = Date.now();

    // Build writes array
    const writes = batch.map((record, offset) => {
      const sanitizedRecord = sanitizeMbidFields(record, sanitizeOpts);
      return {
        $type: 'com.atproto.repo.applyWrites#create',
        collection: RECORD_TYPE,
        rkey: rkeys[i + offset],
        value: sanitizedRecord,
      };
    });

    // Reserve quota
    const batchPoints = batch.length * POINTS_PER_RECORD;
    if (stopAtMargin && rl.wouldWaitForQuota(batchPoints)) {
      return stopAtMarginResult(successCount, errorCount, totalRecords);
    }
    await rl.waitForPermit(batchPoints, isImportCancelled, waits.onWait, waits.retryNow);
    if (isImportCancelled()) {
      return handleCancellation(successCount, errorCount, totalRecords);
    }

    try {
      // Send batch with retry logic for transient failures
      const response = await retryWithBackoff(
        async () => {
          return await applyWritesWithHeaders(client, { repo: client.assertDid!, writes });
        },
        {
          maxAttempts: 3,
          initialDelayMs: 1000,
          backoffMultiplier: 2,
          retryableErrors: [
            'fetch failed',
            'ECONNRESET',
            'ETIMEDOUT',
            'ENOTFOUND',
            'ECONNREFUSED',
            'network',
            'socket hang up',
            'timeout',
            '503',
            '502',
            '504',
          ],
          onRetry: (attempt: number, maxAttempts: number, delay: number, error: Error) => {
            log.warn(`⚠️  Batch ${batchCounter} failed (attempt ${attempt}/${maxAttempts}): ${error.message}`);
            log.info(`⏳ Retrying in ${(delay / 1000).toFixed(1)}s...`);
          },
        }
      );

      // Success!
      consecutiveRateLimits = 0;
      sessionRetries = 0;
      const batchSuccessCount = response.results?.length || batch.length;
      successCount += batchSuccessCount;
      const batchDuration = Date.now() - batchStartTime;
      
      // Record success metrics
      calculator.recordSuccess(batch.length, batchDuration);

      // Save state
      if (importState) {
        updateImportState(importState, batchSuccessCount, 0);
      }

      // Update rate limiter from response headers
      try {
        rl.noteSuccess();
        const respHeaders = response.headers;
        
        if (respHeaders && Object.keys(respHeaders).length > 0) {
          const hasRateLimitHeaders = Object.keys(respHeaders).some(k => k.includes('ratelimit'));
          
          if (hasRateLimitHeaders) {
            rl.updateFromHeaders(respHeaders, batch.length);
            
            // After first response, recalculate optimal settings. Writing the
            // learned state inside updateFromHeaders marks server info as
            // known, so this fires whenever capacity exists now (learned by
            // this response on a first-ever probe, or restored from the
            // saved state file).
            if (batchCounter === 1 && rl.hasServerInfo()) {
            const newCap = rl.getServerCapacity();
            if (newCap) {
            const actualQuota = rl.getActualRemaining();
            const newBatchSize = pacer.calculateOptimalBatchSize(
            newCap.limit,
            newCap.windowSeconds,
            actualQuota,
            MAX_PDS_BATCH_SIZE,
            POINTS_PER_RECORD,
            totalRecords - successCount
            );
            
            const quotaPercent = ((actualQuota / newCap.limit) * 100).toFixed(1);
            log.info(`🎓 Learned server capacity! Optimizing for sustainable throughput`);
            log.info(`   Server: ${newCap.limit} points/${newCap.windowSeconds}s`);
            log.info(`   Current quota: ${actualQuota}/${newCap.limit} (${quotaPercent}%)`);
            log.info(`   Optimal batch: ${newBatchSize} records`);
            
            currentBatchSize = newBatchSize;
            
            // Show estimated completion time
            const eta = pacer.estimateTimeToCompletion(
            totalRecords - successCount,
            newCap.limit,
              newCap.windowSeconds,
              actualQuota,
              POINTS_PER_RECORD
              );
                log.info(`   ETA: ~${formatDuration(eta * 1000)}`);

                // Fresh-capacity duration range + long-import confirmation
                // (#94). The probe batch has just been published, so a
                // decline counts it and a resumed run skips it.
                const learnedEstimate = estimateImportDuration(
                  totalRecords - successCount,
                  newCap.limit,
                  newCap.windowSeconds,
                  POINTS_PER_RECORD,
                  actualQuota
                );
                if (!(await announceLongImport(learnedEstimate, successCount))) {
                  return handleCancellation(successCount, errorCount, totalRecords);
                }
                }
              }
          }
        }
      } catch (e) {
        log.error(`Error updating from headers: ${e}`);
      }

      i += batch.length;
      showProgress();
      
      // PROACTIVE PACING: Calculate optimal delay for next batch
      const cap = rl.getServerCapacity();
      if (cap && i < totalRecords) {
        const actualQuota = rl.getActualRemaining();
        const pacing = pacer.calculateDelay(
          batch.length,
          cap.limit,
          cap.windowSeconds,
          actualQuota,
          POINTS_PER_RECORD,
          totalRecords - i
        );
        
        // Update delay if changed significantly
        if (Math.abs(pacing.delayMs - currentDelay) > 200) {
          log.info(`⏱️  Pacing: ${currentDelay}ms → ${pacing.delayMs}ms (${pacing.reason})`);
          currentDelay = pacing.delayMs;
        }
      }

    } catch (error) {
      const err = error as any;
      const batchDuration = Date.now() - batchStartTime;
      
      const rateLimitError = isRateLimitError(err) && !isSessionError(err);

      if (rateLimitError) {
        // Not a performance failure, and the reservation was never spent.
        rl.refund(batchPoints);
        rl.handleRateLimitHit(errorHeaders(err));
        batchCounter--; // the retry is the same batch, not a new one
        consecutiveRateLimits++;
        if (consecutiveRateLimits > MAX_CONSECUTIVE_RATE_LIMITS) {
          // Progress is saved after every successful batch, so a later run resumes here.
          throw new Error(
            `Gave up after ${MAX_CONSECUTIVE_RATE_LIMITS} consecutive rate-limit responses from the PDS. ` +
            `Progress is saved; re-run the import later to resume.`
          );
        }
        continue; // the top of the loop sits out the block, then retries

      } else if (isSessionError(err)) {
        rl.refund(batchPoints);
        if (sessionRetries < SESSION_RETRY.delaysMs.length) {
          log.warn(`The PDS refused the sign-in; retrying batch ${batchCounter} after a pause.`);
        }
        if (!(await waitForSessionRetry(sessionRetries++, isImportCancelled))) {
          throw new Error(SESSION_LOST_MESSAGE, { cause: err });
        }
        batchCounter--;
        continue;

      } else if (isAlreadyExistsError(err)) {
        // A batch re-sent after a restart: its records were committed before the
        // interruption. The rkeys are deterministic, so these are the same records (#191).
        calculator.recordSuccess(batch.length, batchDuration);
        sessionRetries = 0;
        successCount += batch.length;
        log.info(`↪️  Batch ${batchCounter}: ${batch.length} records already on the PDS, skipping`);
        if (importState) {
          updateImportState(importState, batch.length, 0);
        }
        i += batch.length;
        showProgress();

      } else {
        calculator.recordFailure(batch.length, batchDuration);
        // Non-retryable error (already retried by retryWithBackoff) — the
        // batch never actually cost quota, so return the reservation rather
        // than letting failed batches drain the local ledger and cause
        // waitForPermit to block on phantom rate limiting later.
        rl.refund(batchPoints);
        errorCount += batch.length;
        
        // Determine if this was a retryable error that exhausted retries
        const wasRetryable = isRetryableError(err, ['fetch failed']);
        
        if (wasRetryable) {
          log.error(`❌ Batch ${batchCounter} failed after 3 retry attempts: ${err.message}`);
        } else {
          log.error(`❌ Batch ${batchCounter} failed (non-retryable): ${err.message}`);
        }
        
        // Show sample of failed records
        const sampleSize = Math.min(3, batch.length);
        batch.slice(0, sampleSize).forEach((record) => {
          log.debug(`   Failed: ${record.trackName} by ${record.artists?.[0]?.artistName}`);
        });
        if (batch.length > sampleSize) {
          log.debug(`   ... and ${batch.length - sampleSize} more records failed`);
        }

        // Record the failure for visibility, but do NOT advance the resume
        // point past it. The next run's existing-records filter will re-queue
        // these records because they were never written to the PDS (#283).
        if (importState) {
          updateImportState(importState, 0, batch.length);
        }
        
        i += batch.length;
      }
    }

    // Progress logging
    const elapsed = formatDuration(Date.now() - startTime);
    const recordsPerSecond = successCount / ((Date.now() - startTime) / 1000);
    const remainingRecords = totalRecords - i;
    const timeLeft = formatTimeLeft(remainingRecords, recordsPerSecond);
    
    log.debug(
      `Stats - ${elapsed} | ${recordsPerSecond.toFixed(2)} rec/s | ${successCount}/${totalRecords} | ${timeLeft}`
    );

    // Info-level heartbeat so long imports stay visible without debug logging
    // (#94): every 25 batches, mid-import only.
    if (batchCounter % 25 === 0 && i < totalRecords) {
      const pctDone = ((i / totalRecords) * 100).toFixed(1);
      log.info(`⏱️  ${formatLocaleNumber(successCount)}/${formatLocaleNumber(totalRecords)} records (${pctDone}%) — ${recordsPerSecond.toFixed(2)} rec/s — ${timeLeft}`);
    }
    log.blank();

    // Check killswitch again
    if (isImportCancelled()) {
      return handleCancellation(successCount, errorCount, totalRecords);
    }

    // Wait before next batch (proactive pacing)
    if (i < totalRecords) {
      // Pacing delays can run to minutes, so stay responsive to Ctrl+C.
      const resumeAt = Date.now() + currentDelay;
      while (Date.now() < resumeAt && !isImportCancelled()) {
        await new Promise((resolve) => setTimeout(resolve, Math.min(200, resumeAt - Date.now())));
      }
    }
  }

  getTui()?.progress(null);

  // Complete only when everything in this run succeeded. Failed batches are
  // left uncompleted so the next run re-queues the missing records and retries
  // them (#283).
  if (importState && errorCount === 0) {
    completeImport(importState);
  }

  // Show final performance summary
  log.blank();
  log.section('Performance Summary');
  log.info(calculator.getPerformanceSummary());
  const totalDuration = (Date.now() - startTime) / 1000;
  const avgRate = successCount / totalDuration;
  log.info(`Overall: ${formatLocaleNumber(successCount)} records in ${formatDuration(totalDuration * 1000)} (~${avgRate.toFixed(1)} rec/s)`);

  return { successCount, errorCount, cancelled: false };
}

/** Time left at the observed throughput, which may be far below one record a second. */
export function formatTimeLeft(remainingRecords: number, recordsPerSecond: number): string {
  if (!(recordsPerSecond > 0)) return 'time left unknown';
  return `~${formatDuration((remainingRecords / recordsPerSecond) * 1000)} remaining`;
}

/**
 * Handle dry run mode
 */
function handleDryRun(
  records: PlayRecord[],
  _config: Config,
  syncMode: boolean
): PublishResult {
  const totalRecords = records.length;

  log.section(`DRY RUN MODE ${syncMode ? '(SYNC)' : ''}`);
  if (syncMode) {
    log.info('Sync mode: Only new records will be published');
  }
  log.info(`Total: ${formatLocaleNumber(totalRecords)} records`);
  log.info(`Strategy: Proactive pacing (maintains sustainable rate)`);
  log.info(`Batch size: Optimized from server capacity after first request`);
  log.info(`Delay: Calculated to never hit rate limits`);
  log.blank();

  // Show preview
  const previewCount = Math.min(5, totalRecords);
  log.info(`Preview (first ${previewCount} records):`);
  log.blank();

  for (let i = 0; i < previewCount; i++) {
    const record = records[i];
    const artistName = record.artists?.[0]?.artistName || 'Unknown Artist';
    
    log.raw(`${i + 1}. ${artistName} - ${record.trackName}`);
    if (record.releaseName) {
      log.raw(`   Album: ${record.releaseName}`);
    }
    log.raw(`   Played: ${formatDate(record.playedTime, true)}`);
    log.raw(`   Source: ${record.musicServiceUri}`);
    log.raw(`   URL: ${record.originUri ?? '(none)'}`);
    
    const mbids: string[] = [];
    if (record.artists?.[0]?.artistMbId) mbids.push(`Artist: ${record.artists?.[0].artistMbId}`);
    if (record.recordingMbId) mbids.push(`Track: ${record.recordingMbId}`);
    if (record.releaseMbId) mbids.push(`Album: ${record.releaseMbId}`);
    
    if (mbids.length > 0) {
      log.raw(`   MusicBrainz IDs: ${mbids.join(', ')}`);
    }
    
    log.raw(`   Record Type: ${record.$type}`);
    log.raw(`   Client: ${record.submissionClientAgent}`);
    log.blank();
  }

  if (totalRecords > previewCount) {
    log.info(`... and ${formatLocaleNumber(totalRecords - previewCount)} more records`);
    log.blank();
  }

  log.section('DRY RUN COMPLETE');
  log.info('No records were published.');
  log.info('Remove --dry-run to publish for real.');
  log.info('');
  log.info('💡 TIP: First batch will probe server capacity, then optimize automatically');

  return { successCount: totalRecords, errorCount: 0, cancelled: false };
}

/**
 * Stop before the rate limit is reached (`stopAtMargin`). Progress is saved, so
 * a re-run resumes from here.
 */
function stopAtMarginResult(
  successCount: number,
  errorCount: number,
  totalRecords: number
): PublishResult {
  getTui()?.progress(null);
  log.blank();
  log.warn('Stopped before using the reserved share of the write quota, so the account keeps it.');
  log.info(`Processed: ${successCount.toLocaleString()}/${totalRecords.toLocaleString()} records`);
  return { successCount, errorCount, cancelled: true };
}

/**
 * Handle cancellation
 */
function handleCancellation(
  successCount: number,
  errorCount: number,
  totalRecords: number
): PublishResult {
  getTui()?.progress(null);
  log.blank();
  log.warn('Import cancelled by user');
  log.info(`Processed: ${successCount.toLocaleString()}/${totalRecords.toLocaleString()} records`);
  log.info(`Remaining: ${(totalRecords - successCount).toLocaleString()} records`);
  return { successCount, errorCount, cancelled: true };
}
