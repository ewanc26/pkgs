/**
 * Rate-limited, retrying HTTP access to the MusicBrainz web service —
 * environment-agnostic.
 *
 * MusicBrainz asks anonymous clients for at most one request per second, and
 * blocks clients that don't identify themselves. Both are hard requirements of
 * their access policy, not tuning knobs:
 * https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting
 *
 * The service also drops connections and answers 503 under load. Those are
 * transient: they are retried with a growing pause, and if every attempt fails
 * the caller gets a {@link MusicBrainzUnavailableError} instead of an answer
 * that looks like "no match", so the failure is never cached as one.
 */

export const MUSICBRAINZ_MIN_REQUEST_INTERVAL_MS = 1_100;
const DEFAULT_MAX_ATTEMPTS = 4;
const DEFAULT_RETRY_DELAY_MS = 2_000;
/**
 * Longest wait for one response, body included. Without it a stalled
 * connection can hang for minutes (Node's default header timeout is 300 s)
 * before the retry logic ever sees it.
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

export interface MusicBrainzHttpOptions {
  /** Sent as `User-Agent`; MusicBrainz requires a contactable identifier. */
  userAgent: string;
  fetchImpl?: typeof fetch;
  /** Attempts per request, including the first (default 4). */
  maxAttempts?: number;
  /** Extra pause before retry n is n × this (default 2 s). Tests pass 0. */
  retryDelayMs?: number;
  /** Override only for deterministic tests; MusicBrainz requires ≥ 1 s. */
  requestIntervalMs?: number;
  /** Per-attempt response timeout, body included (default 30 s). */
  requestTimeoutMs?: number;
  /**
   * Called when an attempt fails and is about to be retried (or, on the last
   * attempt, given up), so a long silence can be explained to the user.
   */
  onAttemptFailed?: (failure: MusicBrainzAttemptFailure) => void;
  /** Service name for failure reports (default "MusicBrainz"). */
  service?: string;
}

export interface MusicBrainzAttemptFailure {
  /** Which service failed, when it isn't MusicBrainz (e.g. "ListenBrainz"). */
  service?: string;
  reason: string;
  attempt: number;
  maxAttempts: number;
  /** Pause before the next attempt; 0 when this was the last one. */
  retryInMs: number;
}

/** MusicBrainz could not be reached, or kept failing, after every retry. */
export class MusicBrainzUnavailableError extends Error {
  constructor(readonly url: string, readonly reason: string) {
    super(`MusicBrainz unavailable (${reason}): ${url}`);
    this.name = 'MusicBrainzUnavailableError';
  }
}

/** The service refused a request outright (a 4xx answer to a POST, e.g. a bad token). */
export class HttpRejectedError extends Error {
  constructor(readonly url: string, readonly status: number, readonly body: string) {
    super(`HTTP ${status} from ${url}${body ? `: ${body.slice(0, 200)}` : ''}`);
    this.name = 'HttpRejectedError';
  }
}

/** Escape Lucene syntax so a name with quotes or colons can't break a query. */
export function escapeLucene(value: string): string {
  return value.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, '\\$1');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class MusicBrainzHttp {
  private readonly userAgent: string;
  private readonly fetchImpl: typeof fetch;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly requestIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly onAttemptFailed?: (failure: MusicBrainzAttemptFailure) => void;
  private readonly service?: string;
  /** Requests sent, retries included. */
  requestCount = 0;
  private nextSlot = Promise.resolve();

  constructor(opts: MusicBrainzHttpOptions) {
    this.userAgent = opts.userAgent;
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.maxAttempts = Math.max(1, opts.maxAttempts ?? DEFAULT_MAX_ATTEMPTS);
    this.retryDelayMs = opts.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.requestIntervalMs = opts.requestIntervalMs ?? MUSICBRAINZ_MIN_REQUEST_INTERVAL_MS;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
    this.onAttemptFailed = opts.onAttemptFailed;
    this.service = opts.service;
  }

  private failed(reason: string, attempt: number): void {
    this.onAttemptFailed?.({
      ...(this.service ? { service: this.service } : {}),
      reason,
      attempt,
      maxAttempts: this.maxAttempts,
      retryInMs: attempt < this.maxAttempts ? this.retryDelayMs * attempt : 0,
    });
  }

  private async waitForSlot(): Promise<void> {
    const mine = this.nextSlot.then(() => sleep(this.requestIntervalMs));
    this.nextSlot = mine;
    await mine;
  }

  /**
   * GET a JSON document. Resolves `undefined` for a 4xx answer (no such
   * entity, or a query MusicBrainz rejects), which is a real "nothing here".
   * Network errors, timeouts, 429 and 5xx are retried; the caller's own
   * abort propagates as-is.
   */
  async getJson(url: string, signal?: AbortSignal): Promise<unknown | undefined> {
    const answer = await this.send(url, { headers: { Accept: 'application/json' } }, signal);
    return answer.ok ? answer.body : undefined;
  }

  /**
   * POST a JSON body and parse the JSON answer, retrying like {@link getJson}.
   * A 4xx answer throws {@link HttpRejectedError}: for a POST it means the
   * request itself (or its credentials) is wrong, not that nothing matched.
   */
  async postJson(url: string, body: unknown, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<unknown> {
    const answer = await this.send(url, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    }, signal);
    if (!answer.ok) throw new HttpRejectedError(url, answer.status, answer.text);
    return answer.body;
  }

  private async send(
    url: string,
    init: { method?: string; headers: Record<string, string>; body?: string },
    signal?: AbortSignal,
  ): Promise<{ ok: true; body: unknown } | { ok: false; status: number; text: string }> {
    let reason = 'no attempt made';
    for (let attempt = 1; attempt <= this.maxAttempts; attempt++) {
      if (attempt > 1 && this.retryDelayMs > 0) await sleep(this.retryDelayMs * (attempt - 1));
      signal?.throwIfAborted();
      await this.waitForSlot();
      signal?.throwIfAborted();

      const attemptController = new AbortController();
      const onAbort = () => attemptController.abort(signal?.reason);
      signal?.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(
        () => attemptController.abort(new Error(`no response within ${this.requestTimeoutMs} ms`)),
        this.requestTimeoutMs,
      );
      this.requestCount++;
      try {
        const res = await this.fetchImpl(url, {
          ...init,
          headers: { 'User-Agent': this.userAgent, ...init.headers },
          signal: attemptController.signal,
        });
        if (res.ok) return { ok: true, body: await res.json() };
        if (res.status === 429 || res.status >= 500) {
          reason = `HTTP ${res.status}`;
          this.failed(reason, attempt);
          continue;
        }
        const text = typeof res.text === 'function' ? await res.text().catch(() => '') : '';
        return { ok: false, status: res.status, text };
      } catch (err) {
        if (signal?.aborted) throw err;
        const timedOut = attemptController.signal.aborted;
        reason = timedOut
          ? String((attemptController.signal.reason as Error)?.message ?? 'timed out')
          : (err as Error)?.message ?? String(err);
        this.failed(reason, attempt);
        continue;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
      }
    }
    throw new MusicBrainzUnavailableError(url, reason);
  }
}

/**
 * What a MusicBrainz lookup step is doing, for progress output. Every step
 * (a batched search, or the pass that asks the leftovers one by one) reports
 * `start`, then `progress`, then `done`; batched steps also report failed
 * batches and the extra rounds that retry them.
 */
export type MusicBrainzStageEvent<Stage extends string = string> =
  | {
      kind: 'start';
      stage: Stage;
      /** Which service the step asks, when it isn't MusicBrainz. */
      service?: string;
      /** Items this step works through. */
      items: number;
      /** Items already answered by the cache, and not counted in `items`. */
      cached: number;
      /**
       * Planned requests: one per batch, or, in a one-by-one pass, one per
       * item the cache and the batches left open (at most; some need two).
       */
      batches: number;
      batchSize: number;
    }
  | {
      kind: 'progress';
      stage: Stage;
      processed: number;
      total: number;
      /** Requests sent so far in this step, retries included. */
      requests: number;
      /** Retry round, 1 for the first pass over the batches. */
      round: number;
      /** For the one-by-one artist pass: spellings resolved so far. */
      resolved?: number;
    }
  | { kind: 'batch-failed'; stage: Stage; items: number; reason: string; round: number; rounds: number }
  | { kind: 'retry'; stage: Stage; round: number; rounds: number; items: number; batches: number; pauseMs: number }
  | {
      kind: 'done';
      stage: Stage;
      items: number;
      /** Items whose every batch failed; they are not asked one by one. */
      failed: number;
      requests: number;
      elapsedMs: number;
    };

/** Passes over failed batches before their items are given up for this run. */
export const MUSICBRAINZ_BATCH_ROUNDS = 3;

/**
 * Run batched searches, then retry the failed batches in up to two further
 * rounds, after a pause that gives the service time to recover. Retrying a
 * failed batch as a batch keeps one outage from turning one request into one
 * per item. Resolves to the items whose batches failed in every round.
 */
export async function runBatchRounds<T, Stage extends string>(opts: {
  stage: Stage;
  batches: T[][];
  /** Resolves `true`, or why MusicBrainz couldn't be reached. */
  run: (batch: T[]) => Promise<true | string>;
  http: MusicBrainzHttp;
  pauseMs: number;
  onEvent?: (event: MusicBrainzStageEvent<Stage>) => void;
  rounds?: number;
}): Promise<T[]> {
  const rounds = opts.rounds ?? MUSICBRAINZ_BATCH_ROUNDS;
  const started = Date.now();
  const requestsBefore = opts.http.requestCount;
  const total = opts.batches.reduce((sum, batch) => sum + batch.length, 0);
  let pending = opts.batches;
  for (let round = 1; round <= rounds && pending.length > 0; round++) {
    if (round > 1) {
      opts.onEvent?.({
        kind: 'retry',
        stage: opts.stage,
        round,
        rounds,
        items: pending.reduce((sum, batch) => sum + batch.length, 0),
        batches: pending.length,
        pauseMs: opts.pauseMs,
      });
      if (opts.pauseMs > 0) await sleep(opts.pauseMs);
    }
    const failed: T[][] = [];
    const roundTotal = pending.reduce((sum, batch) => sum + batch.length, 0);
    let processed = 0;
    for (const batch of pending) {
      const outcome = await opts.run(batch);
      if (outcome !== true) {
        failed.push(batch);
        opts.onEvent?.({ kind: 'batch-failed', stage: opts.stage, items: batch.length, reason: outcome, round, rounds });
      }
      processed += batch.length;
      opts.onEvent?.({
        kind: 'progress',
        stage: opts.stage,
        processed: round === 1 ? processed : total - roundTotal + processed,
        total,
        requests: opts.http.requestCount - requestsBefore,
        round,
      });
    }
    pending = failed;
  }
  const failedItems = pending.flat();
  opts.onEvent?.({
    kind: 'done',
    stage: opts.stage,
    items: total,
    failed: failedItems.length,
    requests: opts.http.requestCount - requestsBefore,
    elapsedMs: Date.now() - started,
  });
  return failedItems;
}
