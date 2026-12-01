/**
 * File-backed persistence for the shared RateLimiter, so a restarted import
 * keeps its learned quota and any active 429 block.
 */

import fs from 'fs';
import path from 'path';
import type { RateLimitStore } from '@ewanc26/croft-click-core';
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
