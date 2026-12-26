/**
 * @ewanc26/tid — AT Protocol TID generation
 *
 * Zero-dependency, spec-compliant TID (Timestamp Identifier) generation for
 * the AT Protocol. Works in Node.js 20+ and all modern browsers.
 *
 * Spec: https://atproto.com/specs/tid
 */

export { validateTid, ensureValidTid, InvalidTidError } from './validation.js';
export type { DecodedTid } from './generation.js';
export {
  decodeTid,
  decodeTidTimestamp,
  decodeTidClockId,
  generateTID,
  generateNextTID,
  compareTids,
  areMonotonic,
  deterministicRkeys,
} from './generation.js';
export type { TidClockState } from './clock.js';
export { getTidClockState, resetTidClock, seedTidClock } from './clock.js';
