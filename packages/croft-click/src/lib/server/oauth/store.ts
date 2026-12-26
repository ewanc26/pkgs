/**
 * The few Redis operations the console sign-in relay needs. `upstash.ts`
 * implements them; tests use an in-memory double.
 */
export interface RelayStore {
  /** `SET key value NX EX seconds`: false when the key already exists. */
  putIfAbsent(key: string, value: string, seconds: number): Promise<boolean>;
  get(key: string): Promise<string | null>;
  /** `GETDEL key`: at most one caller ever receives the value. */
  take(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
  /** Counts a hit on a counter that expires `seconds` after its first one. */
  hit(key: string, seconds: number): Promise<number>;
  /**
   * Adds `member` to a set of entries that lapse at their own expiry, unless
   * that would take it past `limit`. All times are in seconds since the epoch.
   */
  reserve(
    key: string,
    member: string,
    now: number,
    expires: number,
    limit: number,
  ): Promise<boolean>;
}
