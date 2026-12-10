/**
 * The malachite file store round-trips the shared RateLimiter's state, so a
 * restarted import keeps its quota and 429 block.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RateLimiter } from '@ewanc26/croft-click-core';
import { fileRateLimitStore, rateLimitStateFile } from '../utils/rate-limit-store.js';

function tempStoreFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-rl-'));
  return path.join(dir, 'rate-limit-v2.json');
}

describe('fileRateLimitStore', () => {
  it('keeps an active 429 block across a restart', () => {
    const file = tempStoreFile();
    new RateLimiter({ store: fileRateLimitStore(file) }).handleRateLimitHit({ 'retry-after': '120' });

    const restarted = new RateLimiter({ store: fileRateLimitStore(file) });
    assert.strictEqual(restarted.isBlocked(), true);
  });

  it('keeps learned quota across a restart', () => {
    const file = tempStoreFile();
    const future = Math.floor(Date.now() / 1000) + 600;
    new RateLimiter({ store: fileRateLimitStore(file) }).updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4200',
      'ratelimit-reset': String(future),
      'ratelimit-policy': '5000;w=3600',
    });

    const restarted = new RateLimiter({ store: fileRateLimitStore(file) });
    assert.deepStrictEqual(restarted.getServerCapacity(), { limit: 5000, windowSeconds: 3600 });
    assert.strictEqual(restarted.getActualRemaining(), 4200);
  });

  it('starts empty when no state file exists', () => {
    const limiter = new RateLimiter({ store: fileRateLimitStore(tempStoreFile()) });
    assert.strictEqual(limiter.hasServerInfo(), false);
    assert.strictEqual(limiter.isBlocked(), false);
  });

  it('keeps each account in its own file, and reads the old shared file once', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'malachite-rl-'));
    const legacy = path.join(dir, 'rate-limit-v2.json');
    const budget = { points: 100, windowSeconds: 3600, reserve: 0 };
    await new RateLimiter({ dailyBudget: budget, store: fileRateLimitStore(legacy) }).waitForPermit(40);

    const a = rateLimitStateFile('did:plc:aaa', dir);
    const b = rateLimitStateFile('did:web:b.example', dir);
    assert.notStrictEqual(a, b);
    assert.strictEqual(path.dirname(b), dir, 'the DID is safe as a file name');

    const first = new RateLimiter({ dailyBudget: budget, store: fileRateLimitStore(a, legacy) });
    assert.strictEqual(first.getDailySpent(), 40, 'the old shared file seeds the account');
    await first.waitForPermit(30);

    const other = new RateLimiter({ dailyBudget: budget, store: fileRateLimitStore(b) });
    assert.strictEqual(other.getDailySpent(), 0, "one account's writes don't count against another");
    assert.strictEqual(new RateLimiter({ dailyBudget: budget, store: fileRateLimitStore(a, legacy) }).getDailySpent(), 70);
  });
});
