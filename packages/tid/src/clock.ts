import { s32encode } from './codec.js';
import { ensureSafeInteger } from './validation.js';

// Module-level state — one clock per JS context (process or browser tab).
let lastUs = 0;
let clockId = (() => {
  const buf = new Uint8Array(1);
  (globalThis.crypto ?? (globalThis as unknown as { webcrypto: Crypto }).webcrypto)
    .getRandomValues(buf);
  return buf[0] % 32;
})();
let generatedCount = 0;
// When true, generateNextTID() uses deterministicUs instead of Date.now().
// Set by seedTidClock(), cleared by resetTidClock().
let deterministic = false;
let deterministicUs = 0;

export function nextUs(targetUs: number): number {
  ensureSafeInteger(targetUs, 'TID timestamp (microseconds)');
  const us = targetUs <= lastUs ? lastUs + 1 : targetUs;
  lastUs = us;
  generatedCount++;
  return us;
}

export function makeTid(us: number): string {
  return s32encode(us).padStart(11, '2') + s32encode(clockId).padStart(2, '2');
}

/**
 * Snapshot of the module-level clock state.
 * Intended for debugging and test assertions.
 */
export interface TidClockState {
  lastTimestampUs: number;
  clockId: number;
  generatedCount: number;
}

/**
 * Return a snapshot of the current clock state.
 * Useful for asserting counts in tests.
 */
export function getTidClockState(): TidClockState {
  return { lastTimestampUs: lastUs, clockId, generatedCount };
}

/**
 * Reset the module-level monotonic clock to zero.
 * Resets `lastTimestampUs` and `generatedCount` but preserves `clockId`.
 *
 * **Only use this in tests.** Calling it in production risks generating
 * duplicate or non-monotonic TIDs.
 */
export function resetTidClock(): void {
  lastUs = 0;
  generatedCount = 0;
  deterministic = false;
}

/**
 * Seed the clock with a fixed starting timestamp and clock identifier,
 * making all subsequent `generateNextTID()` calls deterministic — they stop
 * consulting `Date.now()` entirely and instead tick forward one microsecond
 * per call starting from `startUs`, until the next `resetTidClock()` or
 * `seedTidClock()` call. (`generateTID(source)` is unaffected since it
 * already takes an explicit timestamp and never reads the wall clock.)
 *
 * - `startUs` is the exact timestamp (µs) the next `generateNextTID()` call
 *   will encode; each call after that increments by 1.
 * - `newClockId` overrides the random clock identifier (0–31, default 0).
 * - `generatedCount` is reset to 0.
 *
 * **Only use this in tests.**
 *
 * @example
 * seedTidClock(1_000_000_000_000_000, 0);
 * const tid1 = generateNextTID();
 * seedTidClock(1_000_000_000_000_000, 0);
 * const tid2 = generateNextTID();
 * // tid1 === tid2
 */
export function seedTidClock(startUs = 0, newClockId = 0): void {
  ensureSafeInteger(startUs, 'startUs');
  ensureSafeInteger(newClockId, 'newClockId');
  lastUs = startUs - 1;
  clockId = ((newClockId % 32) + 32) % 32;
  generatedCount = 0;
  deterministic = true;
  deterministicUs = startUs;
}

export function isDeterministic(): boolean {
  return deterministic;
}

export function getDeterministicUs(): number {
  return deterministicUs;
}
