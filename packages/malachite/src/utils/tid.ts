/**
 * TID generation — re-exported from @ewanc26/tid.
 *
 * The canonical implementation lives in packages/tid.
 * Spec: https://atproto.com/specs/tid
 */

export {
  generateTID,
  generateNextTID,
  validateTid,
  decodeTid,
  decodeTidTimestamp,
  decodeTidClockId,
  ensureValidTid,
  InvalidTidError,
  areMonotonic,
  compareTids,
  getTidClockState,
  resetTidClock,
  seedTidClock,
} from '@ewanc26/tid';
export type { DecodedTid, TidClockState } from '@ewanc26/tid';

import { generateTID, seedTidClock } from '@ewanc26/tid';

/**
 * Generate a TID from an ISO 8601 string.
 * Synchronous wrapper kept for call-site compatibility.
 */
export function generateTIDFromISO(isoString: string, _context?: string): string {
  return generateTID(isoString);
}

/**
 * Compute rkeys for an import in input order, with a fixed clock id.
 *
 * The default clock id is random per process, so rkeys generated after a
 * restart differ from the ones already written. Seeding the clock with id 0
 * makes the result a pure function of the input order, so a resumed import
 * re-sends identical rkeys. Repeated timestamps are still disambiguated by the
 * monotonic bump, so every rkey in the list is unique.
 *
 * This leaves the module clock seeded (clock id 0) for the rest of the process
 * rather than resetting it, so later calls stay monotonic.
 */
export function deterministicRkeys(isoStrings: string[]): string[] {
  seedTidClock(0, 0);
  return isoStrings.map((iso) => generateTID(iso));
}

/**
 * Generate a TID from a Date object.
 * Convenience wrapper kept for call-site compatibility.
 */
export function generateTIDFromDate(date: Date, _context?: string): string {
  return generateTID(date);
}

// No-op shims for callers that used the old initTidClock / getTidClockState API.
// The package manages its own module-level clock; these are no longer needed.
export function initTidClock(_options?: {
  mode?: 'production' | 'dry-run';
  statePath?: string;
  seed?: number;
  clockId?: number;
}): void {
  // No-op: use seedTidClock() in tests instead.
}
