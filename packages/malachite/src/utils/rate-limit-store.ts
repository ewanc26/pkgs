/**
 * File-backed persistence for the shared RateLimiter, so a restarted import
 * keeps its learned quota and any active 429 block.
 */

import fs from 'fs';
import path from 'path';
import { RateLimiter, STANDARD_DAILY_WRITE_BUDGET, type RateLimitStore } from '@ewanc26/croft-click-core';
import { getMalachiteStateDir } from './platform.js';
import { log } from './logger.js';

/** Versioned filename: an older snapshot shape must never be read as this one. Before the state was kept per account, it was this one file. */
const STATE_FILE = 'rate-limit-v2.json';

/**
 * The state file for one account: the PDS counts writes per DID, so each
 * account keeps its own quota, 429 block and daily ledger.
 */
export function rateLimitStateFile(did: string, dir: string = getMalachiteStateDir()): string {
  return path.join(dir, `rate-limit-v2.${did.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
}

/**
 * `fallback` is read when `file` doesn't exist yet: the single state file
 * written before the state was kept per account.
 */
export function fileRateLimitStore(file: string, fallback?: string): RateLimitStore {
  return {
    load() {
      for (const candidate of fallback ? [file, fallback] : [file]) {
        try {
          return JSON.parse(fs.readFileSync(candidate, 'utf8'));
        } catch {
          // Missing or unreadable: try the next one.
        }
      }
      return null;
    },
    save(snapshot) {
      try {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(snapshot), 'utf8');
      } catch (err) {
        log.debug(`[RateLimiter] could not persist state: ${(err as Error).message}`);
      }
    },
  };
}

/**
 * The limiter every writing command uses (import, tidy, polish, dedup): its
 * learned quota, any 429 block and the points spent in the last 24 hours are
 * kept on disk per account, so commands and restarts writing to one account
 * share one daily budget, 15% of which is left for other apps writing to the
 * repo. The danger zone spends it all.
 */
export function createWriteLimiter(did: string, opts: { dangerZone?: boolean } = {}): RateLimiter {
  return new RateLimiter({
    headroom: opts.dangerZone ? 0 : 0.15,
    store: fileRateLimitStore(rateLimitStateFile(did), path.join(getMalachiteStateDir(), STATE_FILE)),
    dailyBudget: opts.dangerZone ? { ...STANDARD_DAILY_WRITE_BUDGET, reserve: 0 } : STANDARD_DAILY_WRITE_BUDGET,
  });
}
