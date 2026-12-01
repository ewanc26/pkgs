/**
 * A RateLimiter with a store keeps its quota and any 429 block across a restart.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { RateLimiter, type RateLimitSnapshot, type RateLimitStore } from '../rate-limiter.js';

function memoryStore(): RateLimitStore & { snapshot: RateLimitSnapshot | null } {
  const store = {
    snapshot: null as RateLimitSnapshot | null,
    load() {
      return this.snapshot;
    },
    save(s: RateLimitSnapshot) {
      this.snapshot = JSON.parse(JSON.stringify(s));
    },
  };
  return store;
}

describe('RateLimiter store', () => {
  it('restores learned quota after a restart', () => {
    const store = memoryStore();
    const future = Math.floor(Date.now() / 1000) + 600;
    new RateLimiter({ store }).updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4200',
      'ratelimit-reset': String(future),
      'ratelimit-policy': '5000;w=3600',
    });

    const restarted = new RateLimiter({ store });
    assert.deepStrictEqual(restarted.getServerCapacity(), { limit: 5000, windowSeconds: 3600 });
    assert.strictEqual(restarted.getActualRemaining(), 4200);
  });

  it('keeps an active 429 block across a restart', () => {
    const store = memoryStore();
    new RateLimiter({ store }).handleRateLimitHit({ 'retry-after': '120' });

    const restarted = new RateLimiter({ store });
    assert.strictEqual(restarted.isBlocked(), true);
  });

  it('clears the saved block once a success is recorded', () => {
    const store = memoryStore();
    new RateLimiter({ store }).handleRateLimitHit({ 'retry-after': '120' });
    new RateLimiter({ store }).noteSuccess();
    assert.strictEqual(new RateLimiter({ store }).isBlocked(), false);
  });

  it('is purely in-memory when no store is given', () => {
    new RateLimiter().handleRateLimitHit({ 'retry-after': '120' });
    assert.strictEqual(new RateLimiter().isBlocked(), false);
  });
});
