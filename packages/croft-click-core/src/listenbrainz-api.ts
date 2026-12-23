/**
 * Live ListenBrainz API fetching — environment-agnostic (uses global `fetch`).
 *
 * Lets Malachite pull a user's listening history straight from ListenBrainz
 * with the free user token from https://listenbrainz.org/settings/, so nobody
 * has to export and re-upload a file. The token is sent only as an
 * `Authorization` header to api.listenbrainz.org: never in a URL, never in an
 * error message, and never written to disk by this module.
 */

import type { ListenBrainzRecord } from './types.js';
import { parseListenBrainzJsonContent } from './listenbrainz.js';

const LISTENBRAINZ_API = 'https://api.listenbrainz.org/1';
/** The listens endpoint's maximum `count` per request. */
const PAGE_LIMIT = 1000;
/** ListenBrainz asks clients to make no more than one call per second. */
const DEFAULT_MIN_INTERVAL_MS = 1000;
/** How many times to wait out a 429 before giving up. */
const MAX_RATE_LIMIT_RETRIES = 3;
/** Longest single wait we honour from X-RateLimit-Reset-In, in seconds. */
const MAX_RATE_LIMIT_WAIT_S = 300;
/** Sent as `User-Agent`; ListenBrainz may block requests without one. Browsers ignore it. */
const USER_AGENT = 'Malachite (https://croft.click/malachite)';

export interface ListenBrainzFetchProgress {
  page: number;
  fetched: number;
  /** Unix seconds of the oldest listen fetched so far. */
  oldestListenedAt?: number;
}

export interface ListenBrainzFetchOptions {
  onProgress?: (progress: ListenBrainzFetchProgress) => void;
  signal?: AbortSignal;
  /** Minimum gap between requests. Tests lower this; the default follows ListenBrainz's guidance. */
  minIntervalMs?: number;
}

export interface ListenBrainzFetchResult {
  /** The ListenBrainz username the token belongs to. */
  username: string;
  records: ListenBrainzRecord[];
  /**
   * Listens the API returned that could not be read (no timestamp, track or
   * artist name). They are left out of `records`, and counted here.
   */
  dropped: number;
}

type Client = ReturnType<typeof createClient>;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      // Drop the listener once the wait is over, so a long paced import doesn't pile them up on the caller's signal.
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Deduplication key for a listen. The API can return the same listen on two pages. */
function listenKey(record: ListenBrainzRecord): string {
  const tm = record.track_metadata;
  return [record.listened_at, tm.artist_name, tm.track_name, tm.release_name ?? ''].join('\u0000');
}

/**
 * Makes authenticated GET requests, paces them, and waits out rate limits.
 * Callers only see the parsed JSON body; the token never leaves this closure
 * except as the Authorization header.
 */
function createClient(token: string, minIntervalMs: number) {
  let lastRequestAt = 0;

  return async function get(path: string, signal?: AbortSignal): Promise<{ status: number; body: unknown }> {
    for (let attempt = 0; ; attempt++) {
      const wait = lastRequestAt + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait, signal);
      lastRequestAt = Date.now();

      let res: Response;
      try {
        res = await fetch(`${LISTENBRAINZ_API}${path}`, {
          headers: {
            Authorization: `Token ${token}`,
            'User-Agent': USER_AGENT,
          },
          signal,
        });
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        throw new Error('Could not reach ListenBrainz. Check your connection and try again.');
      }

      if (res.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
        // A missing header must use the default, not Number(null), which is 0 and would retry at once.
        const raw = res.headers.get('X-RateLimit-Reset-In');
        const reported = raw === null ? NaN : Number(raw);
        const seconds = Number.isFinite(reported) && reported >= 0 ? Math.min(reported, MAX_RATE_LIMIT_WAIT_S) : 5;
        await sleep(seconds * 1000, signal);
        continue;
      }

      const body = await res.json().catch(() => null);
      // A cancel during the body read must not look like an empty page.
      signal?.throwIfAborted();
      return { status: res.status, body };
    }
  };
}

/**
 * Check a ListenBrainz user token and return the username it belongs to.
 * Throws a plain-language error for an invalid token, so the caller can tell
 * the user what to fix without repeating the token.
 */
export async function validateListenBrainzToken(
  token: string,
  { signal, minIntervalMs = DEFAULT_MIN_INTERVAL_MS }: Pick<ListenBrainzFetchOptions, 'signal' | 'minIntervalMs'> = {},
): Promise<string> {
  const clean = token.trim();
  if (!clean) throw new Error('ListenBrainz user token is required.');
  return checkToken(createClient(clean, minIntervalMs), signal);
}

/** Runs the token check on a client, so callers can share its pacing. */
async function checkToken(get: Client, signal?: AbortSignal): Promise<string> {
  const { status, body } = await get('/validate-token', signal);
  const data = body as { valid?: boolean; user_name?: string } | null;

  if (status === 429) {
    throw new Error('ListenBrainz rate limit reached. Wait a few minutes and try again.');
  }
  if (status === 401 || (status === 200 && data?.valid === false)) {
    throw new Error('ListenBrainz refused the token. Copy it again from https://listenbrainz.org/settings/.');
  }
  if (!data?.valid || !data.user_name) {
    throw new Error(`ListenBrainz token check failed (HTTP ${status}).`);
  }
  return data.user_name;
}

/**
 * Fetch every listen for the user behind `token`, newest page first.
 *
 * ListenBrainz's `max_ts` is exclusive and listens sharing one timestamp can
 * straddle a page boundary. So each page after the first asks for listens up
 * to and including the oldest timestamp seen, and duplicates are dropped by
 * key. Paging stops on a short page, or if a page adds nothing new.
 */
export async function fetchListenBrainzListens(
  token: string,
  { onProgress, signal, minIntervalMs = DEFAULT_MIN_INTERVAL_MS }: ListenBrainzFetchOptions = {},
): Promise<ListenBrainzFetchResult> {
  const clean = token.trim();
  if (!clean) throw new Error('ListenBrainz user token is required.');

  const get = createClient(clean, minIntervalMs);
  const username = await checkToken(get, signal);

  const records: ListenBrainzRecord[] = [];
  const seen = new Set<string>();
  // Unreadable listens by their raw JSON, so one that the overlap between pages returns twice counts once.
  // Two identical unreadable listens on one page therefore count once: the figure is a lower bound.
  const unreadable = new Set<string>();
  let maxTs: number | undefined;
  let previousOldest: number | undefined;
  let page = 0;

  for (;;) {
    const params = new URLSearchParams({ count: String(PAGE_LIMIT) });
    if (maxTs !== undefined) params.set('max_ts', String(maxTs));

    const { status, body } = await get(`/user/${encodeURIComponent(username)}/listens?${params.toString()}`, signal);
    if (status === 404) throw new Error(`ListenBrainz user "${username}" was not found.`);
    if (status === 429) throw new Error('ListenBrainz rate limit reached. Wait a few minutes and try again.');
    if (status !== 200) throw new Error(`ListenBrainz API request failed (HTTP ${status}).`);

    // Anything but a `{ payload: { listens: [...] } }` body (a proxy's HTML page, say) is an error,
    // not an empty history that would end paging early.
    const rawListens = (body as { payload?: { listens?: unknown } } | null)?.payload?.listens;
    if (!Array.isArray(rawListens)) {
      throw new Error(`ListenBrainz returned an unexpected response (HTTP ${status}). Import stopped so no history is silently dropped.`);
    }
    // The existing export parser already understands the API's `{ payload: { listens } }` shape.
    const pageRecords = parseListenBrainzJsonContent(JSON.stringify(body));
    // Judge the last page by the raw count: a malformed listen on a full page must not end paging early.
    const rawCount = rawListens.length;
    for (const raw of rawListens) {
      if (parseListenBrainzJsonContent(JSON.stringify({ payload: { listens: [raw] } })).length === 0) {
        unreadable.add(JSON.stringify(raw));
      }
    }
    page++;

    let added = 0;
    let oldest: number | undefined;
    for (const record of pageRecords) {
      if (oldest === undefined || record.listened_at < oldest) oldest = record.listened_at;
      const key = listenKey(record);
      if (seen.has(key)) continue;
      seen.add(key);
      records.push(record);
      added++;
    }

    onProgress?.({ page, fetched: records.length, oldestListenedAt: oldest });

    // A short page means the history is exhausted.
    if (rawCount < PAGE_LIMIT) break;
    // A full page with nothing readable: stopping here would silently drop everything older.
    if (oldest === undefined) {
      throw new Error('ListenBrainz returned a full page with no readable listens. Import stopped so no history is silently dropped.');
    }
    // No progress on a full page: every listen here was already seen. Stopping quietly would drop
    // everything older, so fail instead.
    if (added === 0 || (previousOldest !== undefined && oldest >= previousOldest)) {
      throw new Error('ListenBrainz returned a full page with no new listens, so paging cannot continue. Import stopped so no history is silently dropped.');
    }

    previousOldest = oldest;
    maxTs = oldest + 1;
  }

  return { username, records, dropped: unreadable.size };
}
