import { TEAL_LEXICON, TEAL_LEGACY_LEXICON } from "@ewanc26/utils";
import { iterateRepoCollectionsViaCAR } from "@ewanc26/croft-click-core";
import type { TealScrobble } from "#lib/types.js";

const TEAL_LEXICONS = [TEAL_LEGACY_LEXICON, TEAL_LEXICON] as const;
const CAR_FETCH_TIMEOUT_MS = 55_000;
const STREAM_BATCH_SIZE = 250;

/**
 * Safely parse a playedTime value from an ATProto record.
 *
 * The TEAL_LEXICON lexicon marks playedTime as optional, so it may
 * be absent (undefined) in some records. Some older clients also stored it as
 * a numeric Unix timestamp instead of an ISO 8601 string. Both cases need to
 * be handled without throwing — an empty string is returned as a sentinel that
 * the Aggregator's isNaN guard will discard rather than process.
 */
function parsePlayedTime(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number" && isFinite(val)) {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      try {
        return d.toISOString();
      } catch {
        // Date is out of the valid ECMAScript range — fall through to sentinel
      }
    }
  }
  // Missing or unparseable — return a sentinel the aggregator will skip
  return "";
}

/** Record fields are untrusted: coerce rather than cast. */
function str(v: unknown, max = 512): string | undefined {
  return typeof v === "string" && v.length > 0 ? v.slice(0, max) : undefined;
}

function num(v: unknown): number | undefined {
  return typeof v === "number" && isFinite(v) && v >= 0 ? v : undefined;
}

function serviceDomain(v: unknown): string | undefined {
  const raw = str(v, 2048);
  if (!raw) return undefined;

  try {
    return new URL(raw).hostname || raw;
  } catch {
    return raw;
  }
}

function parseScrobble(v: Record<string, unknown>): TealScrobble {
  const rawArtists = Array.isArray(v.artists) ? v.artists : [];

  return {
    trackName: str(v.trackName) ?? "",
    artists: rawArtists
      .filter((a): a is Record<string, unknown> => !!a && typeof a === "object")
      .map((a) => ({
        name: str(a.artistName) ?? str(a.name) ?? "",
        mbId: str(a.artistMbId, 64) ?? str(a.mbId, 64),
      }))
      .filter((a) => a.name.length > 0),
    releaseName: str(v.releaseName),
    trackMbId: str(v.trackMbId, 64),
    recordingMbId: str(v.recordingMbId, 64),
    releaseMbId: str(v.releaseMbId, 64),
    duration: num(v.duration),
    originUrl: str(v.originUri, 2048) ?? str(v.originUrl, 2048),
    playedTime: parsePlayedTime(v.playedTime),
    submissionClientAgent: str(v.submissionClientAgent, 256),
    musicServiceBaseDomain:
      serviceDomain(v.musicServiceUri) ??
      serviceDomain(v.musicServiceBaseDomain),
    trackDiscriminant: str(v.trackDiscriminant),
    releaseDiscriminant: str(v.releaseDiscriminant),
  };
}

export type ScrobbleStreamEvent =
  | {
      type: "scrobbles";
      collection: "legacy" | "stable";
      rkeys: string[];
      scrobbles: TealScrobble[];
    }
  | { type: "complete"; cursor: string | null; done: boolean };

interface ScrobbleBatchResult {
  scrobbles: TealScrobble[];
  rkeys: string[];
  collection: "legacy" | "stable";
  cursor: string | null;
  done: boolean;
}

interface ListRecordsResponse {
  records?: Array<{ uri: string; cid: string; value: unknown }>;
  cursor?: string;
}

interface FallbackCursor {
  collection: number;
  cursor: string | null;
}

const FALLBACK_CURSOR_PREFIX = "fallback:";

// No `Buffer`: the desktop app runs this in a webview.
function encodeFallbackCursor(cursor: FallbackCursor): string {
  const json = JSON.stringify(cursor).replace(
    /[^\x20-\x7e]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  const encoded = btoa(json)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
  return `${FALLBACK_CURSOR_PREFIX}${encoded}`;
}

function decodeFallbackCursor(cursor: string | null): FallbackCursor | null {
  if (!cursor?.startsWith(FALLBACK_CURSOR_PREFIX)) return null;
  try {
    const encoded = cursor.slice(FALLBACK_CURSOR_PREFIX.length);
    const parsed = JSON.parse(
      atob(encoded.replace(/-/g, "+").replace(/_/g, "/")),
    ) as Partial<FallbackCursor>;
    const collection = parsed.collection;
    if (
      typeof collection !== "number" ||
      !Number.isInteger(collection) ||
      collection < 0 ||
      collection >= TEAL_LEXICONS.length ||
      (parsed.cursor !== null && typeof parsed.cursor !== "string")
    ) {
      return null;
    }
    return { collection, cursor: parsed.cursor ?? null };
  } catch {
    return null;
  }
}

export type RetryReason = "limit" | "fault" | "network";

export interface FetchOptions {
  signal?: AbortSignal;
  /** Total time allowed for the CAR export before giving up on it. */
  carTimeoutMs?: number;
  /** Longest wait for the CAR export to start, or between two of its chunks. */
  carIdleMs?: number;
  /**
   * How often to retry a record page. None by default: a serverless request
   * has no time to sit out a rate limit.
   */
  maxRetries?: number;
  /** First pause before retrying a page; it doubles each time. */
  retryBaseMs?: number;
  /** Longest wait for one record page. */
  pageTimeoutMs?: number;
  /** Told of each pause before a retry, then of its end with a wait of 0. */
  onRetry?: (waitMs: number, reason: RetryReason) => void;
}

const RETRY_BASE_MS = 2_000;
const MAX_RETRY_WAIT_MS = 5 * 60 * 1000;

/** How long the server asked us to wait, or 0 if it did not say. */
function requestedWait({ status, headers }: Response): number {
  const after = headers.get("retry-after");
  if (after) {
    const seconds = Number(after);
    const wait = Number.isNaN(seconds)
      ? Date.parse(after) - Date.now()
      : seconds * 1000;
    if (wait > 0) return wait;
  }
  // PDSes send this on every reply, so it only means something on a 429.
  const reset = Number(headers.get("ratelimit-reset"));
  return status === 429 && reset > 0
    ? Math.max(reset * 1000 - Date.now(), 0)
    : 0;
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const stop = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

/** Get one page, waiting and trying again after a rate limit or server fault. */
async function fetchPage(
  url: string,
  {
    signal,
    maxRetries = 0,
    retryBaseMs = RETRY_BASE_MS,
    pageTimeoutMs,
    onRetry,
  }: FetchOptions,
): Promise<ListRecordsResponse> {
  for (let attempt = 0; ; attempt++) {
    signal?.throwIfAborted();
    const request = new AbortController();
    const stop = () => request.abort(signal?.reason);
    signal?.addEventListener("abort", stop, { once: true });
    let timedOut = false;
    const timer = pageTimeoutMs
      ? setTimeout(() => {
          timedOut = true;
          request.abort();
        }, pageTimeoutMs)
      : undefined;
    let failure: unknown;
    let reason: RetryReason = "network";
    let asked = 0;
    try {
      const response = await fetch(url, { signal: request.signal });
      if (response.ok) return (await response.json()) as ListRecordsResponse;
      failure = new Error(`listRecords failed: ${response.status}`);
      if (response.status !== 429 && response.status < 500) throw failure;
      reason = response.status === 429 ? "limit" : "fault";
      asked = requestedWait(response);
    } catch (error) {
      signal?.throwIfAborted();
      // `fetch` reports a dropped connection as a TypeError. Anything else,
      // including a refused request above, is final.
      // Webviews differ in what a timed-out request rejects with.
      if (timedOut) failure = new Error("The server did not answer in time.");
      else if (error instanceof TypeError) failure = error;
      else throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
    // A rate limit window is minutes long, so wait longer if not told how long.
    const unit = retryBaseMs * 2 ** attempt;
    // The server's own figure wins, with our backoff as a floor.
    const wait = asked
      ? Math.max(asked, retryBaseMs)
      : unit * (reason === "limit" ? 5 : 1);
    if (attempt >= maxRetries || wait > MAX_RETRY_WAIT_MS) throw failure;
    onRetry?.(wait, reason);
    await pause(wait, signal);
    onRetry?.(0, reason);
  }
}

/** Fetch one bounded listRecords page when a PDS cannot produce a CAR export. */
async function fetchFallbackPage(
  pdsUrl: string,
  did: string,
  state: FallbackCursor,
  options: FetchOptions,
): Promise<ScrobbleBatchResult> {
  const collection = TEAL_LEXICONS[state.collection];
  const params = new URLSearchParams({ repo: did, collection, limit: "100" });
  if (state.cursor) params.set("cursor", state.cursor);

  const data = await fetchPage(
    `${pdsUrl.replace(/\/$/, "")}/xrpc/com.atproto.repo.listRecords?${params}`,
    options,
  );
  const records = Array.isArray(data.records) ? data.records : [];
  const source: "legacy" | "stable" =
    state.collection === 0 ? "legacy" : "stable";
  const scrobbles: TealScrobble[] = [];
  const rkeys: string[] = [];
  for (const record of records) {
    if (!record?.value || typeof record.value !== "object") continue;
    scrobbles.push(parseScrobble(record.value as Record<string, unknown>));
    rkeys.push(record.uri.split("/").pop() ?? "");
  }

  const nextPageCursor = typeof data.cursor === "string" ? data.cursor : null;
  if (nextPageCursor && records.length > 0) {
    return {
      scrobbles,
      rkeys,
      collection: source,
      cursor: encodeFallbackCursor({
        collection: state.collection,
        cursor: nextPageCursor,
      }),
      done: false,
    };
  }

  const nextCollection = state.collection + 1;
  if (nextCollection < TEAL_LEXICONS.length) {
    return {
      scrobbles,
      rkeys,
      collection: source,
      cursor: encodeFallbackCursor({
        collection: nextCollection,
        cursor: null,
      }),
      done: false,
    };
  }

  return {
    scrobbles,
    rkeys,
    collection: source,
    cursor: null,
    done: true,
  };
}

/**
 * Fetch both Teal play collections from one CAR export
 * (`com.atproto.sync.getRepo`) and parse the records locally.
 *
 * getRepo always returns the whole repository, regardless of which collection
 * Tourmaline wants. Fetching each Teal namespace separately therefore doubled
 * the CAR body, parser index, and MST traversal in memory. Large listening
 * repos can exceed a serverless function's memory limit that way, so both
 * namespaces are extracted during one download and one walk.
 *
 * Collection/rkey metadata travels with each record so the browser can collapse
 * exact legacy/stable migration duplicates after the complete stream arrives.
 *
 * Successful CAR responses are emitted in bounded batches so the API route can
 * forward them without retaining or serialising one enormous response object.
 * If the export is unavailable, the function emits one bounded `listRecords`
 * page and an opaque cursor for the next browser request.
 */
export async function* streamScrobbleBatch(
  pdsUrl: string,
  did: string,
  cursor: string | null = null,
  options: FetchOptions = {},
): AsyncGenerator<ScrobbleStreamEvent> {
  const { signal, carTimeoutMs = CAR_FETCH_TIMEOUT_MS, carIdleMs } = options;
  signal?.throwIfAborted();
  const fallbackCursor = decodeFallbackCursor(cursor);
  if (fallbackCursor) {
    const result = await fetchFallbackPage(
      pdsUrl,
      did,
      fallbackCursor,
      options,
    );
    if (result.scrobbles.length > 0) {
      yield {
        type: "scrobbles",
        collection: result.collection,
        rkeys: result.rkeys,
        scrobbles: result.scrobbles,
      };
    }
    yield { type: "complete", cursor: result.cursor, done: result.done };
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), carTimeoutMs);
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  let idle: ReturnType<typeof setTimeout> | undefined;
  const waitForData = () => {
    if (!carIdleMs) return;
    clearTimeout(idle);
    idle = setTimeout(
      () => controller.abort(new Error("The download of plays stalled.")),
      carIdleMs,
    );
  };
  waitForData();
  let emitted = false;
  try {
    let batch: TealScrobble[] = [];
    let rkeys: string[] = [];
    let batchCollection: "legacy" | "stable" | null = null;
    for await (const { collection, record } of iterateRepoCollectionsViaCAR(
      pdsUrl,
      did,
      TEAL_LEXICONS,
      controller.signal,
      undefined,
      waitForData,
    )) {
      if (!record.value || typeof record.value !== "object") continue;

      const source = collection === TEAL_LEGACY_LEXICON ? "legacy" : "stable";
      if (batch.length > 0 && source !== batchCollection) {
        emitted = true;
        yield {
          type: "scrobbles",
          collection: batchCollection!,
          rkeys,
          scrobbles: batch,
        };
        batch = [];
        rkeys = [];
      }
      batchCollection = source;

      batch.push(parseScrobble(record.value as Record<string, unknown>));
      rkeys.push(record.rkey);

      if (batch.length >= STREAM_BATCH_SIZE) {
        emitted = true;
        yield {
          type: "scrobbles",
          collection: batchCollection,
          rkeys,
          scrobbles: batch,
        };
        batch = [];
        rkeys = [];
      }
    }

    if (batch.length > 0 && batchCollection) {
      emitted = true;
      yield {
        type: "scrobbles",
        collection: batchCollection,
        rkeys,
        scrobbles: batch,
      };
    }
    yield { type: "complete", cursor: null, done: true };
    return;
  } catch (error) {
    // A stop by the caller is not a reason to try another way.
    signal?.throwIfAborted();
    if (emitted) throw error;

    // Some PDSes have very large repos and cannot produce a complete CAR
    // within a serverless request. Fall back to the bounded public records
    // endpoint so those users still get a usable profile.
    console.warn(
      "[tourmaline] CAR export unavailable; falling back to listRecords",
      error,
    );
    clearTimeout(idle);
    const result = await fetchFallbackPage(
      pdsUrl,
      did,
      {
        collection: 0,
        cursor: null,
      },
      options,
    );
    if (result.scrobbles.length > 0) {
      yield {
        type: "scrobbles",
        collection: result.collection,
        rkeys: result.rkeys,
        scrobbles: result.scrobbles,
      };
    }
    yield { type: "complete", cursor: result.cursor, done: result.done };
  } finally {
    clearTimeout(timeout);
    clearTimeout(idle);
    signal?.removeEventListener("abort", abort);
    controller.abort();
  }
}
