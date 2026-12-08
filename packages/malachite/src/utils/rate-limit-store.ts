/**
 * File-backed persistence for the shared RateLimiter, so a restarted import
 * keeps its learned quota and any active 429 block.
 */

import fs from 'fs';
import path from 'path';
import { RateLimiter, STANDARD_DAILY_WRITE_BUDGET, type RateLimitStore } from '@ewanc26/croft-click-core';
import { getMalachiteStateDir } from './platform.js';
import { log } from './logger.js';

/** Versioned filename: an older snapshot shape must never be read as this one. */
const STATE_FILE = 'rate-limit-v2.json';

export function fileRateLimitStore(file: string = path.join(getMalachiteStateDir(), STATE_FILE)): RateLimitStore {
  return {
    load() {
      try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch {
        return null;
      }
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
 * kept on disk, so commands and restarts share one daily budget, 15% of which
 * is left for other apps writing to the repo. The danger zone spends it all.
 */
export function createWriteLimiter(opts: { dangerZone?: boolean } = {}): RateLimiter {
  return new RateLimiter({
    headroom: opts.dangerZone ? 0 : 0.15,
    store: fileRateLimitStore(),
    dailyBudget: opts.dangerZone ? { ...STANDARD_DAILY_WRITE_BUDGET, reserve: 0 } : STANDARD_DAILY_WRITE_BUDGET,
  });
}
