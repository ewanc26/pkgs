import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RateLimiter } from '../rate-limiter.js';

const nowSeconds = () => Math.floor(Date.now() / 1000);

describe('RateLimiter 429 handling', () => {
  it('does not treat a stale reset as an open window after a 429', () => {
    const rl = new RateLimiter();
    // Learn a window whose reset time has already passed.
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4000',
      'ratelimit-reset': String(nowSeconds() - 10),
      'ratelimit-policy': '5000;w=3600',
    });
    assert.equal(rl.getActualRemaining(), 5000, 'stale window reads as reset before the 429');

    // A 429 with no usable reset headers must block, not reopen the window.
    rl.handleRateLimitHit();
    assert.equal(rl.getActualRemaining(), 0);
  });


  it('treats a small ratelimit-reset as delta seconds, not an epoch', () => {
    const rl = new RateLimiter();
    // IETF draft: reset is a delta. 300 means "resets in 300s", not 1970.
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4000',
      'ratelimit-reset': '300',
      'ratelimit-policy': '5000;w=3600',
    });
    assert.equal(rl.getActualRemaining(), 4000, 'window still open, remaining readable');
    // A 429 carrying only a Retry-After delta must push the wait out by that delta.
    rl.handleRateLimitHit({ 'retry-after': '37531' });
    assert.equal(rl.getActualRemaining(), 0);
    const cap = rl.getServerCapacity();
    assert.ok(cap);
  });

  it('still accepts an epoch ratelimit-reset', () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4000',
      'ratelimit-reset': String(nowSeconds() + 600),
      'ratelimit-policy': '5000;w=3600',
    });
    assert.equal(rl.getActualRemaining(), 4000);
  });

  it('waitForPermit blocks until a delta reset has passed', async () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '2', // two seconds from now (delta)
      'ratelimit-policy': '100;w=3600',
    });
    const start = Date.now();
    await rl.waitForPermit(10);
    assert.ok(Date.now() - start >= 1500, 'waited out the delta window');
  });

  it('keeps a future reset from the 429 headers', () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4000',
      'ratelimit-reset': String(nowSeconds() + 600),
      'ratelimit-policy': '5000;w=3600',
    });
    rl.handleRateLimitHit({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '0',
      'ratelimit-reset': String(nowSeconds() + 300),
      'ratelimit-policy': '5000;w=3600',
    });
    assert.equal(rl.getActualRemaining(), 0);
  });
});

describe('RateLimiter reset parsing (issue #90)', () => {
  it('treats an epoch-millisecond ratelimit-reset as ms, not far-future epoch seconds', () => {
    const rl = new RateLimiter();
    const resetEpochMs = (nowSeconds() + 600) * 1000; // 13 digits
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4000',
      'ratelimit-reset': String(resetEpochMs),
      'ratelimit-policy': '5000;w=3600',
    });
    // Before the fix this landed ~55,000 years in the future; the window must
    // read as open (~600s out) with remaining reachable.
    assert.equal(rl.getActualRemaining(), 4000, 'epoch-ms reset parsed as an open window');
  });

  it('clamps an implausible far-future epoch reset to one window', async () => {
    const rl = new RateLimiter();
    // Epoch seconds ~30 years out, against a 10s learned window: implausible.
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '80',
      'ratelimit-reset': String(nowSeconds() + 30),
      'ratelimit-policy': '100;w=10',
    });
    rl.handleRateLimitHit({}); // server-confirmed: zeroes remaining, keeps reset
    let info: any = null;
    let cancel = false;
    // Cancel as soon as the limiter reports its wait, then inspect the plan.
    await rl.waitForPermit(30, () => cancel, (x) => { info = x; cancel = true; });
    assert.ok(info, 'wait reported via onWait');
    assert.ok(
      info.totalWaitSeconds <= 11,
      `far-future reset clamped to one 10s window (reported ${info.totalWaitSeconds}s)`,
    );
  });
});

describe('RateLimiter waitForPermit feedback and phantom-ledger cap (issue #90)', () => {
  it('caps a ledger-only block and reports the wait instead of sleeping a full window', async () => {
    const rl = new RateLimiter({ maxLedgerWaitSeconds: 1 });
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '3600', // delta: full window away
      'ratelimit-policy': '100;w=3600',
    });
    const events: any[] = [];
    const start = Date.now();
    await rl.waitForPermit(10, undefined, (x) => events.push(x));
    const elapsed = Date.now() - start;
    assert.ok(events.length >= 1, 'onWait reported');
    assert.equal(events[0].totalWaitSeconds, 1, 'ledger-only wait capped, not a full window');
    assert.match(
      events[0].reason,
      /hourly write quota is down to its 15% safety margin \(0 of 100 pts left\)/,
      `reason says what is being kept free: "${events[0].reason}"`,
    );
    assert.ok(elapsed >= 900 && elapsed < 5000, `waited ~${elapsed}ms, not a full window`);
  });

  it('says it is waiting for the reset when no reserve is configured', async () => {
    const rl = new RateLimiter({ headroom: 0, maxLedgerWaitSeconds: 1 });
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '3600',
      'ratelimit-policy': '100;w=3600',
    });
    const events: any[] = [];
    await rl.waitForPermit(10, undefined, (x) => events.push(x));
    assert.match(events[0].reason, /^Waiting for the hourly write quota to reset \(0 of 100 pts left\)\. Waiting 1s, then sending the next batch\.$/);
  });

  it('says it is pausing to keep a margin when the batch does not fit above it', async () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '50',
      'ratelimit-reset': '30',
      'ratelimit-policy': '100;w=3600',
    });
    let info: any = null;
    let cancel = false;
    await rl.waitForPermit(40, () => cancel, (x) => { info = x; cancel = true; });
    assert.match(info.reason, /^Pausing to keep a 15% safety margin on the hourly write quota \(50 of 100 pts left\)\. Resuming when the window resets\.$/);
  });

  it('says it resumes at the reset when the wait is not capped', async () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '30', // under the 60s default cap
      'ratelimit-policy': '100;w=3600',
    });
    let info: any = null;
    let cancel = false;
    await rl.waitForPermit(10, () => cancel, (x) => { info = x; cancel = true; });
    assert.match(info.reason, /Resuming when the window resets\.$/);
    // The wait is the reset time (30s) plus the one-second margin, not the 60s cap.
    assert.ok(info.totalWaitSeconds >= 30 && info.totalWaitSeconds <= 31, `waited ${info.totalWaitSeconds}s`);
  });

  it('says the wait is capped when the reset is further away than the cap', async () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '0',
      'ratelimit-reset': '3600',
      'ratelimit-policy': '100;w=3600',
    });
    let info: any = null;
    let cancel = false;
    await rl.waitForPermit(10, () => cancel, (x) => { info = x; cancel = true; });
    assert.equal(info.totalWaitSeconds, 60);
    assert.match(info.reason, /Waiting 60s, then sending the next batch\.$/);
  });

  it('does not cap or mislabel a 429-confirmed wait', async () => {
    const rl = new RateLimiter({ maxLedgerWaitSeconds: 1 });
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '80',
      'ratelimit-reset': '60', // delta seconds
      'ratelimit-policy': '100;w=3600',
    });
    rl.handleRateLimitHit(); // server-confirmed: remaining 0, reset stays ~60s out
    let info: any = null;
    let cancel = false;
    await rl.waitForPermit(10, () => cancel, (x) => { info = x; cancel = true; });
    assert.ok(info, 'wait reported via onWait');
    assert.ok(
      info.totalWaitSeconds > 50,
      `server-confirmed wait honours the advertised reset, not the ledger cap (reported ${info.totalWaitSeconds}s)`,
    );
    assert.ok(/server/i.test(info.reason), `reason says server-confirmed: "${info.reason}"`);
  });
});

describe('RateLimiter observed points-per-record gating (issue #90)', () => {
  it('uses the learned points-per-record rather than the assumed constant', () => {
    const rl = new RateLimiter();
    const now = nowSeconds();
    // First response: 5000/4900 with the same window and reset.
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4900',
      'ratelimit-reset': String(now + 600),
      'ratelimit-policy': '5000;w=3600',
    }, 100);
    // Second response, same window: 100 records consumed only 100 points —
    // a request-counted bucket, not the assumed 3-points-per-write one.
    rl.updateFromHeaders({
      'ratelimit-limit': '5000',
      'ratelimit-remaining': '4800',
      'ratelimit-reset': String(now + 600),
      'ratelimit-policy': '5000;w=3600',
    }, 100);
    assert.ok(rl.hasObservedPointsPerRecord(), 'observed points-per-record learned from consecutive readings');
    // Observed cost is between the first sample (1.0) and the EMA; either way
    // it must be far from the assumed fallback of 3.
    const learned = rl.getPointsPerRecord(3);
    assert.ok(
      learned > 0 && learned < 1.5 && learned !== 3,
      `learned points-per-record used for gating (got ${learned})`,
    );
  });
});

describe('RateLimiter 429 with no prior state', () => {
  const blockedFor = async (headers?: Record<string, string>) => {
    const rl = new RateLimiter();
    rl.handleRateLimitHit(headers);
    let waited = 0;
    // Cancelled at once: only the chosen wait is of interest.
    await rl.waitForPermit(1, () => true, (info) => { waited = info.totalWaitSeconds; });
    return waited;
  };

  it('honours a Retry-After that arrives without ratelimit headers', async () => {
    const waited = await blockedFor({ 'Retry-After': '30' });
    assert.ok(waited >= 30 && waited <= 32, `waits about 30s (got ${waited}s)`);
  });

  it('backs off for a minute, not an hour, when the 429 says nothing usable', async () => {
    const useless: (Record<string, string> | undefined)[] = [
      undefined,
      {},
      { 'retry-after': '0' },
      { 'retry-after': 'soon' },
    ];
    for (const headers of useless) {
      const waited = await blockedFor(headers);
      assert.ok(waited >= 60 && waited <= 62, `waits about a minute (got ${waited}s)`);
    }
  });
});

describe('RateLimiter daily write budget', () => {
  const budget = { points: 100, windowSeconds: 3600, reserve: 0.15 };
  const memoryStore = () => {
    let saved: any = null;
    return { load: () => saved, save: (s: any) => { saved = JSON.parse(JSON.stringify(s)); } };
  };

  it('stops at the budget minus the reserve and says why', async () => {
    const rl = new RateLimiter({ dailyBudget: budget });
    await rl.waitForPermit(80);
    assert.equal(rl.getDailySpent(), 80);
    assert.equal(rl.getDailyAllowance(), 85);

    const reasons: string[] = [];
    let cancelled = false;
    const started = Date.now();
    await rl.waitForPermit(10, () => cancelled, (info) => {
      reasons.push(info.reason);
      assert.ok(info.resumeAt - Date.now() > 3_500_000, 'waits for the oldest grant to leave the window');
      cancelled = true;
    });
    assert.ok(Date.now() - started < 1_000);
    assert.equal(reasons.length, 1);
    assert.match(reasons[0]!, /Daily write budget: 80 of 100 points.*15% kept/);
    assert.equal(rl.getDailySpent(), 80, 'a cancelled wait spends nothing');
  });

  it('gives refunded points back to the budget', async () => {
    const rl = new RateLimiter({ dailyBudget: budget });
    await rl.waitForPermit(80);
    rl.refund(80);
    let waited = false;
    await rl.waitForPermit(80, undefined, () => { waited = true; });
    assert.equal(waited, false);
    assert.equal(rl.getDailySpent(), 80);
  });

  it('takes a refund back from the grant, leaving no negative entry behind', async () => {
    const store = memoryStore();
    const rl = new RateLimiter({ dailyBudget: budget, store });
    await rl.waitForPermit(30);
    await rl.waitForPermit(50);
    rl.refund(60);
    assert.equal(rl.getDailySpent(), 20);
    const entries = JSON.stringify(store.load());
    assert.doesNotMatch(entries, /,-\d/, 'no negative points are saved');
  });

  it('offers no early retry while it waits for the daily budget', async () => {
    const rl = new RateLimiter({ dailyBudget: budget });
    await rl.waitForPermit(80);
    let retryable: boolean | undefined;
    let cancelled = false;
    await rl.waitForPermit(10, () => cancelled, (info) => {
      retryable = info.retryable;
      cancelled = true;
    }, () => true);
    assert.equal(retryable, false);
  });

  it('shares the spend across limiters through the store', async () => {
    const store = memoryStore();
    await new RateLimiter({ dailyBudget: budget, store }).waitForPermit(60);
    const next = new RateLimiter({ dailyBudget: budget, store });
    assert.equal(next.getDailySpent(), 60);
    let waited = false;
    let cancelled = false;
    await next.waitForPermit(30, () => cancelled, () => { waited = true; cancelled = true; });
    assert.equal(waited, true);
  });

  it('keeps no ledger without a daily budget', async () => {
    const rl = new RateLimiter();
    await rl.waitForPermit(1_000_000);
    assert.equal(rl.getDailySpent(), 0);
    assert.equal(rl.getDailyAllowance(), null);
  });
});

describe('RateLimiter wouldWaitForQuota (stop-at-margin check)', () => {
  it('is false with no information yet, and when the batch fits above the reserve', () => {
    const rl = new RateLimiter();
    assert.equal(rl.wouldWaitForQuota(10), false, 'no state yet');
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '80',
      'ratelimit-reset': '600',
      'ratelimit-policy': '100;w=3600',
    });
    assert.equal(rl.wouldWaitForQuota(60), false, '80 left, 15 reserved, 60 fits');
  });

  it('is true when the batch would take the quota into the reserve, and changes nothing', () => {
    const rl = new RateLimiter();
    rl.updateFromHeaders({
      'ratelimit-limit': '100',
      'ratelimit-remaining': '20',
      'ratelimit-reset': '600',
      'ratelimit-policy': '100;w=3600',
    });
    const before = rl.getActualRemaining();
    assert.equal(rl.wouldWaitForQuota(10), true, '20 left, 15 reserved, 10 does not fit');
    assert.equal(rl.getActualRemaining(), before, 'the check does not spend or reserve anything');
  });
});
