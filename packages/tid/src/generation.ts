import { s32decode } from './codec.js';
import { nextUs, makeTid, isDeterministic, getDeterministicUs, seedTidClock } from './clock.js';
import { ensureSafeInteger, parseTidSourceMs, validateTid } from './validation.js';

export interface DecodedTid {
  /** Microseconds since the Unix epoch. */
  timestampUs: number;
  /** Clock identifier (0–31). */
  clockId: number;
  /** Convenience: the timestamp as a `Date` (millisecond precision). */
  date: Date;
}

/**
 * Decode a TID into its constituent parts.
 * Throws a `TypeError` if the TID is malformed.
 */
export function decodeTid(tid: string): DecodedTid {
  if (!validateTid(tid)) throw new TypeError(`Invalid TID: "${tid}"`);
  const timestampUs = s32decode(tid.slice(0, 11));
  const decodedClockId = s32decode(tid.slice(11));
  return { timestampUs, clockId: decodedClockId, date: new Date(Math.floor(timestampUs / 1000)) };
}

/**
 * Decode a TID and return only the microsecond timestamp.
 * Prefer `decodeTid` for new code.
 */
export function decodeTidTimestamp(tid: string): number {
  return decodeTid(tid).timestampUs;
}

/**
 * Decode a TID and return only the clock identifier.
 * Prefer `decodeTid` for new code.
 */
export function decodeTidClockId(tid: string): number {
  return decodeTid(tid).clockId;
}

/**
 * Generate a TID for a historical timestamp.
 *
 * Accepts either an ISO 8601 string or a `Date` object. Monotonicity is
 * guaranteed — if records arrive out of order the clock is bumped forward so
 * every call produces a strictly increasing TID within the same JS context.
 *
 * @example
 * const tid = generateTID('2023-11-01T12:00:00Z');
 * const tid = generateTID(new Date());
 */
export function generateTID(source: string | Date): string {
  const ms = parseTidSourceMs(source);
  return makeTid(nextUs(ms * 1000));
}

/**
 * Generate a TID for the current wall-clock time.
 *
 * @example
 * const tid = generateNextTID();
 */
export function generateNextTID(): string {
  const us = isDeterministic() ? getDeterministicUs() : Date.now() * 1000;
  ensureSafeInteger(us, 'TID timestamp (microseconds)');
  return makeTid(nextUs(us));
}

/**
 * Compare two TIDs lexicographically.
 *
 * Because the AT Protocol base-32 alphabet is lexicographically ordered by
 * timestamp, string comparison is sufficient and correct.
 *
 * Returns `-1`, `0`, or `1` (suitable as a `Array.prototype.sort` comparator).
 */
export function compareTids(a: string, b: string): -1 | 0 | 1 {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

/**
 * Returns `true` if every TID in the array is strictly greater than the one
 * before it (lexicographic / chronological order).
 */
export function areMonotonic(tids: string[]): boolean {
  for (let i = 1; i < tids.length; i++) {
    if (tids[i] <= tids[i - 1]) return false;
  }
  return true;
}

/**
 * Compute TIDs for a list of ISO timestamps in input order, with a fixed clock id.
 *
 * The default clock id is random per process, so TIDs generated after a restart
 * differ from earlier ones. Seeding with id 0 makes the result a pure function
 * of the input order, so a resumed import re-derives identical rkeys. Repeated
 * timestamps are still disambiguated by the monotonic bump, so every TID in the
 * list is unique.
 *
 * Leaves the module clock seeded (id 0) for the rest of the process, so later
 * calls stay monotonic.
 */
export function deterministicRkeys(isoStrings: string[]): string[] {
  seedTidClock(0, 0);
  return isoStrings.map((iso) => generateTID(iso));
}
