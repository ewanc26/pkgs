/**
 * A valid TID is exactly 13 characters in the AT Protocol base-32 alphabet,
 * and the first character must not exceed the high bit (i.e. it encodes a
 * non-negative 64-bit integer, so the leading digit is in 2–i).
 */
const TID_RE = /^[234567abcdefghij][234567abcdefghijklmnopqrstuvwxyz]{12}$/;

/**
 * Returns `true` if `tid` is a well-formed AT Protocol TID.
 */
export function validateTid(tid: string): boolean {
  return TID_RE.test(tid);
}

/**
 * Error thrown by `ensureValidTid` when a TID fails validation.
 */
export class InvalidTidError extends Error {
  constructor(message: string, public readonly tid?: string) {
    super(message);
    this.name = 'InvalidTidError';
  }
}

/**
 * Assert that `tid` is a valid AT Protocol TID.
 * Throws `InvalidTidError` if the format check fails.
 */
export function ensureValidTid(tid: string): asserts tid is string {
  if (!validateTid(tid)) {
    throw new InvalidTidError(`Invalid TID format: "${tid}"`, tid);
  }
}

/**
 * Ensure a timestamp is a finite number (milliseconds or microseconds).
 * Throws a TypeError with a clear message when the value is not usable.
 */
export function ensureFiniteNumber(value: number, label: string): void {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${label} must be a finite number, got ${String(value)}`);
  }
  if (value < 0) {
    throw new TypeError(`${label} must not be negative, got ${String(value)}`);
  }
}

export function ensureSafeInteger(value: number, label: string): void {
  ensureFiniteNumber(value, label);
  if (!Number.isInteger(value)) {
    throw new TypeError(`${label} must be an integer, got ${String(value)}`);
  }
}

/**
 * Parse a TID source (ISO string or Date) into milliseconds since epoch.
 * Throws a TypeError for invalid dates/strings.
 */
export function parseTidSourceMs(source: string | Date): number {
  const ms = typeof source === 'string' ? new Date(source).getTime() : source.getTime();
  if (!Number.isFinite(ms)) {
    const rendered = typeof source === 'string' ? source : source.toString();
    throw new TypeError(`Invalid TID timestamp: ${rendered}`);
  }
  return ms;
}
