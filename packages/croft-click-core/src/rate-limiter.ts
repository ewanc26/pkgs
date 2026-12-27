/**
 * In-memory rate limiter — environment-agnostic.
 * Tracks quota from response headers and gates requests to stay within limits.
 */

import { normalizeHeaders, type HeadersInput } from './rate-limit-headers.js';

/**
 * First wait after a 429 that carries neither `Retry-After` nor a usable reset
 * time. Doubles on each consecutive such refusal, up to the maximum, so one
 * unexplained 429 costs a minute rather than a whole window.
 */
const BACKOFF_INITIAL_SECONDS = 60;
const BACKOFF_MAX_SECONDS = 15 * 60;

/** How often a long wait re-reports progress through `onWait`. */
const WAIT_HEARTBEAT_SECONDS = 30;

/**
 * Longest sleep honoured when the *local ledger* (learned headers minus
 * headroom) says the batch won't fit but the server has not actually sent a
 * 429. The reported bucket may not even be the write-points bucket, so a
 * ledger-only block must never wedge the import for a full window: sleep at
 * most this long, then let the next request's headers re-learn real quota.
 */
const MAX_LEDGER_WAIT_SECONDS = 60;

/**
 * A repository write budget that servers enforce but do not advertise: for
 * Bluesky's PDS, 35,000 points a day per DID, shared by every app writing to
 * the repo (a CREATE costs 3, an UPDATE 2, a DELETE 1). The limiter keeps its
 * own ledger of points spent in the last window and stops at `1 - reserve` of
 * it, leaving the rest for other writers such as a live scrobbler.
 */
export interface DailyWriteBudget {
  points: number;
  windowSeconds: number;
  /** Share of the budget never spent by this limiter (0.15 = 15%). */
  reserve: number;
}

export const STANDARD_DAILY_WRITE_BUDGET: DailyWriteBudget = {
  points: 35_000,
  windowSeconds: 86_400,
  reserve: 0.15,
};

interface State {
  limit: number;
  remaining: number;
  resetAt: number; // unix seconds
  windowSeconds: number;
}

/**
 * Everything the limiter remembers between runs: the learned quota, any active
 * 429 block and its strike count, and the points-per-record estimate.
 */
export interface RateLimitSnapshot {
  state: { limit: number; remaining: number; resetAt: number; windowSeconds: number } | null;
  blockedUntil: number | null;
  strikes: number;
  observedPointsPerRecord: number | null;
  lastRemaining: number | null;
  lastResetAt: number | null;
  /** Points this limiter granted, as [unix seconds, points]; refunds are negative. */
  spent?: Array<[number, number]>;
}

/**
 * Optional persistence for the limiter, so a restarted import keeps its quota
 * and any active 429 block. `load` returns null when nothing is saved yet.
 * Without a store the limiter is purely in-memory, as before.
 */
export interface RateLimitStore {
  load(): RateLimitSnapshot | null;
  save(snapshot: RateLimitSnapshot): void;
}

/**
 * Reported whenever `waitForPermit` decides the caller must wait, and again
 * as a heartbeat during long waits so UIs can show "waiting" instead of a
 * frozen progress card with no explanation.
 */
export interface PermitWaitInfo {
  /** Human-readable reason for the wait. */
  reason: string;
  /** Total wait chosen for this permit, in seconds. */
  totalWaitSeconds: number;
  /** Seconds still to wait (equal to `totalWaitSeconds` on the initial call). */
  remainingSeconds: number;
  /** Unix time in milliseconds at which the wait ends. */
  resumeAt: number;
  /** True when the server refused a request; false for a local headroom pause. */
  serverConfirmed: boolean;
  /**
   * Whether the user may end the wait early (absent means yes). False for the
   * daily budget, whose spent points stay spent until they leave the window.
   */
  retryable?: boolean;
}

/** Seconds a client should back off for the `strikes`-th unexplained 429 in a row (0-based). */
export function rateLimitBackoffSeconds(strikes: number): number {
  return Math.min(BACKOFF_MAX_SECONDS, BACKOFF_INITIAL_SECONDS * 2 ** Math.min(strikes, 10));
}

export class RateLimiter {
  private state: State | null = null;
  private readonly headroom: number;
  private readonly maxLedgerWaitSeconds: number;
  /**
   * Unix seconds until which the server has refused further writes, or null.
   * Kept apart from `state` so that a 429 never has to invent a server capacity.
   */
  private blockedUntil: number | null = null;
  /** Consecutive 429s since the last successful response. */
  private strikes = 0;

  /**
   * Empirically observed points consumed per record, derived from successive
   * quota readings rather than assumed. The server reports whichever bucket
   * is currently tightest (e.g. a broad per-IP request cap vs. a write-specific
   * points budget) under the same generic header names, with no way to tell
   * which one it is from the headers alone. A hardcoded "points per record"
   * constant is only correct when the reported bucket happens to be the
   * write-specific one; against a request-counted bucket it wildly
   * overestimates cost per record. Tracking the observed delta instead
   * self-corrects regardless of which bucket is being reported.
   */
  private observedPointsPerRecord: number | null = null;
  private lastRemaining: number | null = null;
  private lastResetAt: number | null = null;

  private readonly store: RateLimitStore | undefined;
  private readonly dailyBudget: DailyWriteBudget | undefined;
  /** Points granted within the daily budget's window, oldest first. */
  private spent: Array<[number, number]> = [];

  constructor(opts?: {
    headroom?: number;
    maxLedgerWaitSeconds?: number;
    store?: RateLimitStore;
    /** Pace writes against a daily budget the server doesn't advertise. */
    dailyBudget?: DailyWriteBudget;
  }) {
    this.headroom = opts?.headroom ?? 0.15;
    this.maxLedgerWaitSeconds = opts?.maxLedgerWaitSeconds ?? MAX_LEDGER_WAIT_SECONDS;
    this.store = opts?.store;
    this.dailyBudget = opts?.dailyBudget;
    const saved = this.store?.load();
    if (saved) {
      this.state = saved.state;
      this.blockedUntil = saved.blockedUntil;
      this.strikes = saved.strikes;
      this.observedPointsPerRecord = saved.observedPointsPerRecord;
      this.lastRemaining = saved.lastRemaining;
      this.lastResetAt = saved.lastResetAt;
      this.spent = Array.isArray(saved.spent) ? saved.spent : [];
    }
  }

  /** Write the current state to the store, if one is configured. */
  private persist(): void {
    this.store?.save({
      state: this.state,
      blockedUntil: this.blockedUntil,
      strikes: this.strikes,
      observedPointsPerRecord: this.observedPointsPerRecord,
      lastRemaining: this.lastRemaining,
      lastResetAt: this.lastResetAt,
      spent: this.spent,
    });
  }

  /** Points granted in the daily budget's current window. */
  getDailySpent(): number {
    if (!this.dailyBudget) return 0;
    const since = Math.floor(Date.now() / 1000) - this.dailyBudget.windowSeconds;
    this.spent = this.spent.filter(([at]) => at > since);
    return this.spent.reduce((sum, [, points]) => sum + points, 0);
  }

  /** Points the daily budget lets this limiter spend, the reserve excluded. */
  getDailyAllowance(): number | null {
    return this.dailyBudget ? Math.floor(this.dailyBudget.points * (1 - this.dailyBudget.reserve)) : null;
  }

  private noteSpent(points: number): void {
    if (!this.dailyBudget || points === 0) return;
    this.spent.push([Math.floor(Date.now() / 1000), points]);
  }

  /**
   * Take refunded points back from the newest grants. A negative entry dated
   * now would outlive the grant it cancels and push the total below zero.
   */
  private takeBackSpent(points: number): void {
    if (!this.dailyBudget || points <= 0) return;
    let left = points;
    for (let i = this.spent.length - 1; i >= 0 && left > 0; i--) {
      const [at, granted] = this.spent[i]!;
      const taken = Math.min(granted, left);
      left -= taken;
      if (taken === granted) this.spent.splice(i, 1);
      else this.spent[i] = [at, granted - taken];
    }
  }

  /**
   * Sleep until `pointsNeeded` fits in the daily allowance, as the oldest
   * grants leave the window. These are our own writes, not a guess from
   * headers, so the wait is not capped. Nor can Enter end it early: the
   * points spent stay spent until they leave the window.
   */
  private async waitForDailyBudget(
    pointsNeeded: number,
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
  ): Promise<void> {
    const budget = this.dailyBudget;
    if (!budget) return;
    const allowance = this.getDailyAllowance()!;
    const needed = Math.min(pointsNeeded, allowance);
    for (;;) {
      if (isCancelled?.()) return;
      const used = this.getDailySpent();
      if (used + needed <= allowance) return;
      // The moment enough of the oldest grants leave the window.
      let excess = used + needed - allowance;
      let freeAt = Math.floor(Date.now() / 1000) + 60;
      for (const [at, points] of this.spent) {
        excess -= points;
        if (excess <= 0) { freeAt = at + budget.windowSeconds; break; }
      }
      const seconds = Math.max(1, freeAt - Math.floor(Date.now() / 1000) + 1);
      await this.sleepReporting(
        seconds,
        `Daily write budget: ${used.toLocaleString()} of ${budget.points.toLocaleString()} points spent in the last ` +
        `${Math.round(budget.windowSeconds / 3600)} h, ${Math.round(budget.reserve * 100)}% kept for other apps`,
        false,
        isCancelled,
        onWait,
      );
    }
  }

  /**
   * @param batchSize Number of records the just-completed request covered.
   *   Pass this to let the limiter learn the real points-per-record cost of
   *   whichever bucket the server is reporting; omit for reads/other calls
   *   that shouldn't feed the estimate.
   */
  updateFromHeaders(headers: HeadersInput, batchSize?: number): void {
    // A live response supersedes any earlier refusal.
    if (this.learn(headers, batchSize)) this.noteSuccess();
    this.persist();
  }

  /** Record that a request succeeded, ending any 429 block and its backoff. */
  noteSuccess(): void {
    this.blockedUntil = null;
    this.strikes = 0;
    this.persist();
  }

  /** Absorb quota headers. Returns false when they carry no usable reading. */
  private learn(headers: HeadersInput, batchSize?: number): boolean {
    const h = normalizeHeaders(headers);
    const get = (k: string) => h[k] ?? h[`x-${k}`] ?? '';

    const limit = parseInt(get('ratelimit-limit'), 10);
    const remaining = parseInt(get('ratelimit-remaining'), 10);
    const reset = parseInt(get('ratelimit-reset'), 10);
    const policy = get('ratelimit-policy');

    if (!limit || isNaN(limit) || isNaN(remaining)) return false;

    let windowSeconds = 3600;
    const m = /;w=(\d+)/.exec(policy);
    if (m) windowSeconds = parseInt(m[1], 10);

    const now = Math.floor(Date.now() / 1000);
    // ratelimit-reset is a delta in seconds per the IETF draft, but some
    // servers send an epoch timestamp instead — in seconds OR milliseconds.
    // Classify by magnitude: 13-digit values are epoch ms, 10-digit values are
    // epoch seconds, smaller values are deltas. An epoch-ms value misread as
    // epoch seconds would land ~55,000 years in the future and silently wedge
    // `waitForPermit` forever.
    let resetAt = isNaN(reset)
      ? now + windowSeconds
      : reset >= 1e12
        ? Math.floor(reset / 1000)
        : reset >= 1_000_000_000
          ? reset
          : now + reset;
    // Defence in depth: clamp implausible far-future resets to one window so a
    // garbage header can never produce an effectively unbounded wait.
    if (resetAt > now + 2 * windowSeconds) {
      resetAt = now + windowSeconds;
    }

    // Only learn from this reading if it's a same-window continuation of the
    // previous one — a window reset (or first-ever reading) makes the delta
    // meaningless, and a jump to a differently-shaped bucket (different
    // limit/window) resets our sample rather than corrupting the average.
    if (
      batchSize &&
      batchSize > 0 &&
      this.state &&
      this.state.limit === limit &&
      this.state.windowSeconds === windowSeconds &&
      this.lastRemaining !== null &&
      this.lastResetAt === resetAt
    ) {
      const consumed = this.lastRemaining - remaining;
      if (consumed > 0) {
        const observed = consumed / batchSize;
        this.observedPointsPerRecord =
          this.observedPointsPerRecord === null
            ? observed
            : this.observedPointsPerRecord * 0.5 + observed * 0.5;
      }
    }

    this.lastRemaining = remaining;
    this.lastResetAt = resetAt;
    this.state = { limit, remaining, resetAt, windowSeconds };
    return true;
  }

  /**
   * Points-per-record cost to use for pacing math: the empirically observed
   * value once we have one, otherwise the caller's assumed default.
   */
  getPointsPerRecord(fallback: number): number {
    return this.observedPointsPerRecord ?? fallback;
  }

  /**
   * Whether an empirical points-per-record estimate exists yet. Before the
   * first same-window reading pair, any capacity/window the server reports
   * could belong to a bucket with completely different per-request cost
   * semantics than the caller's assumed default — proactively pacing against
   * it is as likely to be needlessly conservative as it is accurate. Callers
   * should skip proactive delay until this is true and rely on the reactive
   * 429 path (`handleRateLimitHit` + `waitForPermit`) in the meantime, which
   * is safe regardless of which bucket is actually being reported.
   */
  hasObservedPointsPerRecord(): boolean {
    return this.observedPointsPerRecord !== null;
  }

  /**
   * Whether `waitForPermit(pointsNeeded)` would pause for the local reserve, or
   * for the quota the ledger says is spent, rather than go straight through.
   * It reserves and spends nothing; it may only drop daily grants that have
   * already left the 24-hour window. A server 429 block is checked separately
   * with `isBlocked()`.
   */
  wouldWaitForQuota(pointsNeeded: number, dailyPoints = pointsNeeded): boolean {
    if (this.dailyBudget) {
      const allowance = this.getDailyAllowance()!;
      if (this.getDailySpent() + Math.min(dailyPoints, allowance) > allowance) return true;
    }
    if (!this.state) return false;
    if (Math.floor(Date.now() / 1000) >= this.state.resetAt) return false;
    const headroomPts = Math.floor(this.state.limit * this.headroom);
    return this.state.remaining - headroomPts < pointsNeeded;
  }

  getActualRemaining(): number {
    if (!this.state || this.isBlocked()) return 0;
    if (Math.floor(Date.now() / 1000) >= this.state.resetAt) return this.state.limit;
    return this.state.remaining;
  }

  getServerCapacity(): { limit: number; windowSeconds: number } | null {
    if (!this.state || this.state.limit === 0) return null;
    return { limit: this.state.limit, windowSeconds: this.state.windowSeconds };
  }

  /** When the current window resets (Unix seconds), once anything is known about it. */
  getResetAt(): number | null {
    return this.state?.resetAt ?? null;
  }

  /** Whether `waitForPermit(pointsNeeded)` would have to wait for the window to reset. */
  mustWaitFor(pointsNeeded: number): boolean {
    if (!this.state) return false;
    if (Math.floor(Date.now() / 1000) >= this.state.resetAt) return false;
    return this.state.remaining - Math.floor(this.state.limit * this.headroom) < pointsNeeded;
  }

  hasServerInfo(): boolean {
    return this.state !== null && this.state.limit > 0;
  }

  /** Whether a 429 is still in force. */
  isBlocked(): boolean {
    return this.blockedUntil !== null && this.blockedUntil > Math.floor(Date.now() / 1000);
  }

  /**
   * Called when the server returns a 429. Blocks until the time the server
   * names (`Retry-After` or `ratelimit-reset`). When it names none, backs off
   * from a minute and re-probes, never waiting past an already-known reset.
   */
  handleRateLimitHit(errHeaders?: HeadersInput): void {
    const h = normalizeHeaders(errHeaders);
    const learned = this.learn(h);
    const hasReset = (h['ratelimit-reset'] ?? h['x-ratelimit-reset']) !== undefined;
    const now = Math.floor(Date.now() / 1000);

    const retryAfter = parseInt(h['retry-after'] ?? '', 10);
    const retryAt = retryAfter > 0 ? now + retryAfter : 0;
    const resetAt = learned && hasReset && this.state!.resetAt > now ? this.state!.resetAt : 0;

    let until = Math.max(retryAt, resetAt);
    if (!until) {
      until = now + rateLimitBackoffSeconds(this.strikes);
      if (this.state && this.state.resetAt > now) until = Math.min(until, this.state.resetAt);
    }
    this.strikes++;
    this.blockedUntil = until;
    if (this.state) this.state.remaining = 0;
    this.persist();
  }

  /**
   * Sleep out a 429 block, if one is in force. Call this before sizing the next
   * batch, so the size reflects the quota available afterwards.
   *
   * `retryNow` lets a user cut the wait short; if the server is still refusing,
   * the next 429 simply blocks again.
   */
  async waitOutBlock(
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
    retryNow?: () => boolean,
  ): Promise<void> {
    if (this.blockedUntil === null) return;
    try {
      await this.sleepOutBlock(isCancelled, onWait, retryNow);
    } finally {
      this.persist();
    }
  }

  private async sleepOutBlock(
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
    retryNow?: () => boolean,
  ): Promise<void> {
    if (this.blockedUntil === null) return;
    const seconds = this.blockedUntil - Math.floor(Date.now() / 1000);
    if (seconds > 0) {
      await this.sleepReporting(
        seconds + 1,
        'Your PDS server rate-limited this import',
        true,
        isCancelled,
        onWait,
        retryNow,
      );
      if (isCancelled?.()) return; // keep the block for the next attempt
    }
    this.blockedUntil = null;
    if (this.state) {
      // Optimistic: the next response's headers report the real remainder.
      const now = Math.floor(Date.now() / 1000);
      this.state.remaining = this.state.limit;
      if (now >= this.state.resetAt) this.state.resetAt = now + this.state.windowSeconds;
    }
  }

  private sleepReporting(
    waitSeconds: number,
    reason: string,
    serverConfirmed: boolean,
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
    retryNow?: () => boolean,
  ): Promise<void> {
    const end = Date.now() + waitSeconds * 1000;
    const report = (remainingSeconds: number) =>
      onWait?.({ reason, totalWaitSeconds: waitSeconds, remainingSeconds, resumeAt: end, serverConfirmed, retryable: Boolean(retryNow) });
    report(waitSeconds);

    return new Promise<void>((resolve) => {
      let lastBeatAt = Date.now();
      const tick = () => {
        if (isCancelled?.() || retryNow?.() || Date.now() >= end) { resolve(); return; }
        if (onWait && Date.now() - lastBeatAt >= WAIT_HEARTBEAT_SECONDS * 1000) {
          lastBeatAt = Date.now();
          report(Math.max(1, Math.ceil((end - Date.now()) / 1000)));
        }
        setTimeout(tick, Math.min(50, end - Date.now()));
      };
      tick();
    });
  }

  /**
   * Wait until there is sufficient quota to send `pointsNeeded` points.
   * Polls `isCancelled` every 50 ms so callers can abort mid-wait.
   *
   * When a wait is needed, `onWait` reports the reason and the chosen duration
   * immediately, then re-reports remaining time as a heartbeat every
   * `WAIT_HEARTBEAT_SECONDS` so no wait is ever silent.
   *
   * Waits fall into two classes. A *server-confirmed* wait (after
   * `handleRateLimitHit`) sleeps out the block the server demanded. A
   * *ledger-only* wait (headers minus headroom say the batch won't fit, but no
   * 429 backs that up) is capped at `maxLedgerWaitSeconds`: the tightest
   * reported bucket may not even be the write-points bucket, so instead of
   * sleeping out a full window on possibly phantom quota, the permit is granted
   * and the next request's headers re-learn the real remaining. A genuine limit
   * re-establishes itself the reactive way, via a 429.
   */
  async waitForPermit(
    pointsNeeded: number,
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
    retryNow?: () => boolean,
    /**
     * What the daily budget is charged, when `pointsNeeded` is an estimate for
     * whichever bucket the headers report, which may not count write points.
     */
    dailyPoints = pointsNeeded,
  ): Promise<void> {
    try {
      await this.reserve(pointsNeeded, dailyPoints, isCancelled, onWait, retryNow);
      if (!isCancelled?.()) this.noteSpent(dailyPoints);
    } finally {
      this.persist();
    }
  }

  private async reserve(
    pointsNeeded: number,
    dailyPoints: number,
    isCancelled?: () => boolean,
    onWait?: (info: PermitWaitInfo) => void,
    retryNow?: () => boolean,
  ): Promise<void> {
    await this.waitOutBlock(isCancelled, onWait, retryNow);
    if (isCancelled?.()) return;
    await this.waitForDailyBudget(dailyPoints, isCancelled, onWait);
    if (isCancelled?.()) return;
    if (!this.state) return; // no info yet — let first request probe

    const now = Math.floor(Date.now() / 1000);
    if (now >= this.state.resetAt) {
      this.state.remaining = this.state.limit;
      this.state.resetAt = now + this.state.windowSeconds;
    }

    const headroomPts = Math.floor(this.state.limit * this.headroom);
    const effective = this.state.remaining - headroomPts;

    if (effective >= pointsNeeded) {
      this.state.remaining = Math.max(0, this.state.remaining - pointsNeeded);
      return;
    }

    const resetWaitSeconds = Math.max(0, this.state.resetAt - Math.floor(Date.now() / 1000)) + 1;
    const waitSeconds = Math.min(resetWaitSeconds, this.maxLedgerWaitSeconds);
    const capped = waitSeconds < resetWaitSeconds;
    const left = `${this.state.remaining.toLocaleString()} of ${this.state.limit.toLocaleString()} pts left`;
    const pct = Math.round((headroomPts / this.state.limit) * 100);
    const after = capped ? `, then sending the next batch` : '';
    const reason = headroomPts <= 0
      ? `Waiting for the hourly write quota to reset (${left})` +
        (capped ? `. Waiting ${waitSeconds}s${after}.` : '.')
      : this.state.remaining <= headroomPts
        ? `The hourly write quota is down to its ${pct}% safety margin (${left}). ` +
          (capped ? `Waiting ${waitSeconds}s${after}.` : 'Resuming when the window resets.')
        : `Pausing to keep a ${pct}% safety margin on the hourly write quota (${left}). ` +
          (capped ? `Waiting ${waitSeconds}s${after}.` : 'Resuming when the window resets.');
    await this.sleepReporting(
      waitSeconds,
      reason,
      false,
      isCancelled,
      onWait,
      retryNow,
    );

    if (this.state && !isCancelled?.()) {
      const nowAfter = Math.floor(Date.now() / 1000);
      if (nowAfter >= this.state.resetAt) {
        // A genuine window reset restores the ledger. A capped probe does not
        // — the next response headers re-learn real quota either way.
        this.state.remaining = this.state.limit;
        this.state.resetAt = nowAfter + this.state.windowSeconds;
      }
      this.state.remaining = Math.max(0, this.state.remaining - pointsNeeded);
    }
  }

  /**
   * Returns a reservation made by `waitForPermit` that was never actually
   * spent — e.g. the request it was reserved for failed for a reason
   * unrelated to rate limiting (validation error, network failure) rather
   * than being sent and accepted or rejected by the server. Without this,
   * failed batches permanently drain the local quota ledger even though the
   * server's real quota was untouched, eventually causing `waitForPermit` to
   * block on phantom rate limiting.
   */
  refund(points: number, dailyPoints = points): void {
    this.takeBackSpent(dailyPoints);
    if (this.state) this.state.remaining = Math.min(this.state.limit, this.state.remaining + points);
    this.persist();
  }
}
