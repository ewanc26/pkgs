/**
 * Long-running work, shown the same way in every CLI: a progress bar (or
 * plain progress lines), rate-limit waits, and Ctrl+C stopping after the work
 * in flight, with a second press quitting at once.
 */
import { formatClock } from './format.js';
import { log } from './log.js';
import { getTui, waitCallbacks } from './session.js';
import { percentOf, reportWorking } from './status.js';

let current: { cancelled: boolean } | null = null;

/**
 * Pass as `startTui({ onInterrupt })`: while cancellable work runs, the first
 * Ctrl+C asks it to stop.
 */
export function interruptHandler(): boolean {
  if (!current || current.cancelled) return false;
  current.cancelled = true;
  log.warn('Stopping after the work in flight… (press Ctrl+C again to quit now)');
  return true;
}

export interface Cancellation {
  isCancelled(): boolean;
  /** Stop listening for Ctrl+C. */
  dispose(): void;
}

/** Make Ctrl+C stop the work gracefully until disposed. */
export function trackCancellation(): Cancellation {
  const state = { cancelled: false };
  current = state;
  // In plain mode Ctrl+C arrives as SIGINT; the interface reports it itself.
  const onSigint = () => {
    if (!interruptHandler()) process.exit(130);
  };
  process.on('SIGINT', onSigint);
  return {
    isCancelled: () => state.cancelled,
    dispose() {
      if (current === state) current = null;
      process.off('SIGINT', onSigint);
    },
  };
}

export interface ProgressReporter {
  update(done: number, total: number): void;
  /** A rate-limit wait: a countdown in the interface, one line in plain mode. */
  onWait(wait: { reason: string; resumeAt: number }): void;
  /** Whether the person asked to retry a wait early. */
  retryNow(): boolean;
  finish(): void;
}

/** Report progress through the interface, or as a line every 10% in plain mode. */
export function reportProgress(label: string, isCancelled: () => boolean = () => false): ProgressReporter {
  const tui = getTui();
  const waits = waitCallbacks(isCancelled);
  let lastDecile = -1;
  let lastWait = 0;
  return {
    update(done, total) {
      reportWorking(`${label}: ${done.toLocaleString()} / ${total.toLocaleString()}`, percentOf(done, total));
      if (tui) return tui.progress({ label, done, total });
      const decile = total > 0 ? Math.floor((done / total) * 10) : 10;
      if (decile === lastDecile) return;
      lastDecile = decile;
      log.info(`  ${label}: ${done.toLocaleString()}/${total.toLocaleString()} (${Math.min(100, decile * 10)}%)`);
    },
    onWait(wait) {
      reportWorking(`${wait.reason}; resuming at ${formatClock(wait.resumeAt)}`);
      if (tui) return waits.onWait(wait);
      if (wait.resumeAt === lastWait) return;
      lastWait = wait.resumeAt;
      log.warn(`${wait.reason}. Resuming at ${formatClock(wait.resumeAt)}; Ctrl+C to stop.`);
    },
    retryNow: waits.retryNow,
    finish() {
      tui?.progress(null);
    },
  };
}
