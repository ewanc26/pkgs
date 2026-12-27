import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Client } from '@atproto/lex';
import { RateLimiter, rateLimitBackoffSeconds } from '../rate-limiter.js';
import { errorHeaders, normalizeHeaders } from '../rate-limit-headers.js';
import { applyWritesWithHeaders } from '../apply-writes.js';
import { ProactiveRatePacer } from '../proactive-rate-pacer.js';
import { estimateImportDuration } from '../import-estimate.js';
import { publishRecords, type PublishProgress } from '../publisher.js';
import type { PlayRecord } from '../types.js';

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The wait a limiter has chosen, read without sitting it out. */
async function plannedWait(rl: RateLimiter): Promise<number> {
  let waited = 0;
  await rl.waitOutBlock(() => true, (info) => { waited = info.totalWaitSeconds; });
  return waited;
}

describe('headers as the XRPC client delivers them', () => {
  it('reads a fetch Headers instance', () => {
    assert.deepEqual(normalizeHeaders(new Headers({ 'Retry-After': '30' })), { 'retry-after': '30' });
  });

  it('reads them off an XRPC error, wherever it keeps them', () => {
    const headers = new Headers({ 'ratelimit-reset': '5' });
    assert.equal(errorHeaders({ headers })['ratelimit-reset'], '5');
    assert.equal(errorHeaders({ response: { headers } })['ratelimit-reset'], '5');
    assert.deepEqual(errorHeaders(new Error('no headers')), {});
  });

  it('honours Retry-After delivered as Headers', async () => {
    const rl = new RateLimiter();
    rl.handleRateLimitHit(new Headers({ 'retry-after': '30' }));
    const waited = await plannedWait(rl);
    assert.ok(waited >= 30 && waited <= 32, `got ${waited}s`);
  });

  it('keeps the response headers of applyWrites', async () => {
    const client = {
      xrpc: async () => ({ headers: new Headers({ 'RateLimit-Remaining': '42' }), body: { results: [{}] } }),
      call: async () => assert.fail('call() drops the headers'),
    } as unknown as Client;
    const res = await applyWritesWithHeaders(client, { repo: 'did:plc:test', writes: [] });
    assert.equal(res.headers['ratelimit-remaining'], '42');
    assert.equal(res.results?.length, 1);
  });
});

describe('429 recovery', () => {
  it('doubles the backoff while refusals continue, up to fifteen minutes', async () => {
    assert.deepEqual([0, 1, 2, 3, 4, 20].map(rateLimitBackoffSeconds), [60, 120, 240, 480, 900, 900]);
    const rl = new RateLimiter();
    rl.handleRateLimitHit();
    rl.handleRateLimitHit();
    const waited = await plannedWait(rl);
    assert.ok(waited >= 120 && waited <= 122, `got ${waited}s`);
  });

  it('starts the backoff over after a success', async () => {
    const rl = new RateLimiter();
    rl.handleRateLimitHit();
    rl.handleRateLimitHit();
    rl.noteSuccess();
    rl.handleRateLimitHit();
    const waited = await plannedWait(rl);
    assert.ok(waited >= 60 && waited <= 62, `got ${waited}s`);
  });

  it('does not invent a server capacity from a bare 429', () => {
    const rl = new RateLimiter();
    rl.handleRateLimitHit();
    assert.equal(rl.getServerCapacity(), null);
    assert.equal(rl.isBlocked(), true);
  });

  it('lets the user end a wait early', async () => {
    const rl = new RateLimiter();
    rl.handleRateLimitHit(new Headers({ 'retry-after': '3600' }));
    let resumeAt = 0;
    const start = Date.now();
    await rl.waitOutBlock(undefined, (info) => { resumeAt = info.resumeAt; }, () => true);
    assert.ok(Date.now() - start < 1000);
    assert.ok(resumeAt > start + 3_500_000);
    assert.equal(rl.isBlocked(), false);
  });
});

describe('pacing only what needs it', () => {
  const pacer = new ProactiveRatePacer();

  it('sends an import that fits the available quota at full speed', () => {
    assert.equal(pacer.calculateOptimalBatchSize(5000, 3600, 5000, 200, 3, 1000), 200);
    assert.equal(pacer.calculateDelay(200, 5000, 3600, 5000, 3, 1000).delayMs, 500);
  });

  it('ignores the daily window for an import that fits inside it', () => {
    const pacing = pacer.calculateDelay(50, 5000, 3600, 5000, 3, 5000);
    assert.doesNotMatch(pacing.reason, /write policy/);
  });

  it('still paces against the daily window for an import that exceeds it', () => {
    const pacing = pacer.calculateDelay(4, 5000, 3600, 5000, 3, 50_000);
    // The reason formats the limit in the runtime's locale ("35,000", "35 000", …).
    assert.ok(
      pacing.reason.includes(`${(35_000).toLocaleString()} pts/86400s write policy`),
      pacing.reason,
    );
  });

  it('keeps the reserve: a spent window is not a burst', () => {
    assert.ok(pacer.calculateDelay(10, 5000, 3600, 700, 3, 100).delayMs > 500);
  });

  it('estimates seconds, not hours, for an import that fits now', () => {
    const estimate = estimateImportDuration(1000, 5000, 3600, 3, 5000);
    assert.ok(estimate.worstCaseSeconds <= 10);
  });
});

describe('publishRecords through a 429', () => {
  const plays: PlayRecord[] = Array.from({ length: 3 }, (_, n) => ({
    $type: 'fm.teal.feed.play',
    trackName: `Track ${n}`,
    artists: [{ artistName: 'Artist' }],
    playedTime: new Date(Date.UTC(2025, 0, 1, 0, n)).toISOString(),
    submissionClientAgent: 'test',
    musicServiceUri: 'https://example.com',
  }));

  it('waits, resends the same records and loses none', async () => {
    const sent: number[] = [];
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async (_m: unknown, { body }: { body: { writes: unknown[] } }) => {
        sent.push(body.writes.length);
        if (sent.length === 1) {
          throw Object.assign(new Error('Rate Limit Exceeded'), {
            status: 429,
            headers: new Headers({ 'retry-after': '3600' }),
          });
        }
        return { headers: new Headers(), body: { results: body.writes.map(() => ({})) } };
      },
    } as unknown as Client;
    const waits: PublishProgress[] = [];

    const result = await publishRecords(client, plays, false, {
      onProgress: (p) => { if (p.waiting) waits.push(p); },
      onLog: () => {},
      isCancelled: () => false,
      retryNow: () => true,
    });

    assert.deepEqual(result, { successCount: 3, errorCount: 0, cancelled: false });
    assert.deepEqual(sent, [3, 3]);
    assert.equal(waits[0]?.waiting?.serverConfirmed, true);
    assert.ok(waits[0]!.waiting!.resumeAt > (nowSeconds() + 3000) * 1000);
  });
});

describe('publishRecords gives up after 20 consecutive 429s', () => {
  const plays: PlayRecord[] = Array.from({ length: 3 }, (_, n) => ({
    $type: 'fm.teal.feed.play',
    trackName: `Track ${n}`,
    artists: [{ artistName: 'Artist' }],
    playedTime: new Date(Date.UTC(2025, 0, 1, 0, n)).toISOString(),
    submissionClientAgent: 'test',
    musicServiceUri: 'https://example.com',
  }));

  const rateLimited = () => Object.assign(new Error('Rate Limit Exceeded'), {
    status: 429,
    headers: new Headers({ 'retry-after': '3600' }),
  });

  const quiet = {
    onProgress: () => {},
    onLog: () => {},
    isCancelled: () => false,
    retryNow: () => true,
  };

  it('keeps going through 20 refusals in a row', async () => {
    let attempts = 0;
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async (_m: unknown, { body }: { body: { writes: unknown[] } }) => {
        attempts++;
        if (attempts <= 20) throw rateLimited();
        return { headers: new Headers(), body: { results: body.writes.map(() => ({})) } };
      },
    } as unknown as Client;

    const result = await publishRecords(client, plays, false, quiet);

    assert.deepEqual(result, { successCount: 3, errorCount: 0, cancelled: false });
    assert.equal(attempts, 21);
  });

  it('stops on the 21st refusal and says progress is saved', async () => {
    let attempts = 0;
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async () => {
        attempts++;
        throw rateLimited();
      },
    } as unknown as Client;

    await assert.rejects(
      publishRecords(client, plays, false, quiet),
      /Gave up after 20 consecutive rate-limit responses.*re-run the import later to resume/s,
    );
    assert.equal(attempts, 21);
  });
});

describe('publishRecords with stopAtMargin', () => {
  const plays: PlayRecord[] = Array.from({ length: 200 }, (_, n) => ({
    $type: 'fm.teal.feed.play',
    trackName: `Track ${n}`,
    artists: [{ artistName: 'Artist' }],
    playedTime: new Date(Date.UTC(2025, 0, 1, 0, n)).toISOString(),
    submissionClientAgent: 'test',
    musicServiceUri: 'https://example.com',
  }));

  it('stops after the probe when the next batch would use the reserve', async () => {
    let calls = 0;
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async (_m: unknown, { body }: { body: { writes: unknown[] } }) => {
        calls++;
        // The PDS reports 14 of 100 points left: already inside the 15-point reserve.
        return {
          headers: {
            'ratelimit-limit': '100',
            'ratelimit-remaining': '14',
            'ratelimit-reset': '600',
            'ratelimit-policy': '100;w=3600',
          },
          body: { results: body.writes.map(() => ({})) },
        };
      },
    } as unknown as Client;
    const logs: string[] = [];

    const result = await publishRecords(client, plays, false, {
      onProgress: () => {},
      onLog: (_level, msg) => { logs.push(msg); },
      isCancelled: () => false,
      retryNow: () => true,
      stopAtMargin: true,
    });

    assert.equal(result.cancelled, true);
    assert.equal(calls, 1, 'only the probe batch was sent');
    assert.ok(result.successCount > 0 && result.successCount < plays.length, `stopped part-way: ${result.successCount}`);
    assert.ok(logs.some((m) => /Progress is saved; re-run the import later to resume/.test(m)), 'says progress is saved');
  });
});

describe('a limiter the caller keeps', () => {
  const plays = Array.from({ length: 120 }, (_, n) => ({
    trackName: `Track ${n}`,
    musicServiceUri: 'https://last.fm',
    artists: [{ artistName: 'Artist' }],
    playedTime: new Date(Date.UTC(2024, 0, 1, 0, n)).toISOString(),
  })) as PlayRecord[];
  const run = async (limiter: RateLimiter) => {
    let writes = 0;
    let processed: number | undefined;
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async () => {
        writes++;
        return { headers: new Headers(), body: {} };
      },
    } as unknown as Client;
    const result = await publishRecords(client, plays, false, {
      onProgress: (p) => { processed = p.recordsProcessed; },
      onLog: () => {},
      isCancelled: () => false,
      stopAtMargin: true,
      limiter,
    });
    return { result, writes, processed };
  };
  const budget = (points: number) => ({ points, windowSeconds: 86_400, reserve: 0 });

  it('reports the batch just written when it stops at the margin', async () => {
    // Room for the 50-record probe and no more.
    const { result, writes, processed } = await run(new RateLimiter({ dailyBudget: budget(150) }));
    assert.deepEqual([writes, result.successCount, result.cancelled, processed], [1, 50, true, 50]);
  });

  it('charges the daily budget what writes cost, whatever the headers count', async () => {
    const limiter = new RateLimiter({ dailyBudget: budget(10_000) });
    // A large request-counted bucket: each call takes one from it.
    let remaining = 3000;
    const reset = String(nowSeconds() + 300);
    const client = {
      assertDid: 'did:plc:test',
      xrpc: async () => ({
        headers: new Headers({ 'ratelimit-limit': '3000', 'ratelimit-remaining': String(remaining--), 'ratelimit-reset': reset }),
        body: {},
      }),
    } as unknown as Client;
    await publishRecords(client, plays, false, {
      onProgress: () => {},
      onLog: () => {},
      isCancelled: () => false,
      limiter,
    });
    assert.equal(limiter.getDailySpent(), plays.length * 3);
  });

  it('writes nothing once an earlier run has spent the daily budget', async () => {
    let saved: unknown = null;
    const store = { load: () => saved as never, save: (s: unknown) => { saved = structuredClone(s); } };
    await run(new RateLimiter({ store, dailyBudget: budget(150) }));
    const { result, writes } = await run(new RateLimiter({ store, dailyBudget: budget(150) }));
    assert.deepEqual([writes, result.successCount, result.cancelled], [0, 0, true]);
  });
});
