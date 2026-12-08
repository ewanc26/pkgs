/**
 * Canonical artist names from MusicBrainz — environment-agnostic.
 *
 * The same artist reaches Teal under several spellings: Apple and Last.fm have
 * both shipped "Tchaikovsky" and "Чайковский", "RACHMANINOFF" and "Рахманинов" in different
 * years and storefronts. MusicBrainz keeps the artist's own name (in its
 * original script) as the name and other spellings as aliases, so resolving a
 * spelling to its MusicBrainz artist gives one name to publish and compare.
 *
 * A spelling is only rewritten when it is confirmed: it must equal the
 * artist's name or one of its aliases, and exactly one artist may fit.
 * Anything ambiguous or unknown is left exactly as it was.
 */

import type { PlayRecord } from './types.js';
import { normalizeMusicBrainzId } from './mbid.js';
import { normalizeString, splitArtistCredit } from './normalize.js';
import {
  MusicBrainzHttp,
  MusicBrainzUnavailableError,
  escapeLucene,
  runBatchRounds,
  type MusicBrainzHttpOptions,
  type MusicBrainzStageEvent,
} from './musicbrainz-http.js';

const ARTIST_ENDPOINT = 'https://musicbrainz.org/ws/2/artist';
const SEARCH_LIMIT = 25;
/** MusicBrainz returns at most 100 search results per request. */
const BATCH_RESULT_LIMIT = 100;
/** IDs per `arid:(…)` search: each ID matches one artist, so 50 always fit. */
const ID_BATCH_SIZE = 50;
/** Names per OR-ed search, leaving room in 100 results for partial matches. */
const NAME_BATCH_SIZE = 20;

const chunks = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

export interface CanonicalArtist {
  artistName: string;
  artistMbId?: string;
}

/** A persistent cache of resolutions; `null` records a confirmed "not found". */
export interface ArtistResolutionCache {
  get(key: string): { artist: CanonicalArtist | null } | undefined;
  set(key: string, artist: CanonicalArtist | null): void;
}

/**
 * A hand-made answer for one spelling, taking precedence over MusicBrainz.
 * Both fields optional: `{}` keeps the spelling (and any MBID it already has)
 * exactly as it is; `artistMbId` pins the artist; `artistName` replaces the
 * spelling, which is kept otherwise.
 */
export interface ArtistOverride {
  artistName?: string;
  artistMbId?: string;
}

/** The key {@link ArtistCanonicalOptions.overrides} is looked up by. */
export const artistOverrideKey = (spelling: string): string => normalizeString(spelling);

export interface ArtistCanonicalOptions extends MusicBrainzHttpOptions {
  cache?: ArtistResolutionCache;
  /**
   * Spellings answered by hand, keyed by {@link artistOverrideKey}: never
   * asked of MusicBrainz, also when they are one part of a credit.
   */
  overrides?: ReadonlyMap<string, ArtistOverride>;
  signal?: AbortSignal;
  /**
   * Pause before re-running batches that failed (default 15 × the retry
   * delay, 30 s). Tests pass 0.
   */
  batchRetryPauseMs?: number;
}

interface MbArtist {
  id?: string;
  name?: string;
  aliases?: Array<{ name?: string }>;
}

/**
 * MusicBrainz's special-purpose artists: "Various Artists" and the bracketed
 * placeholders ("[unknown]", "[anonymous]", "[traditional]", …). They carry
 * catch-all aliases such as "Original Soundtrack" or "Unknown", so a spelling
 * can match one exactly without naming anybody.
 */
const VARIOUS_ARTISTS_ID = '89ad4ac3-39f7-470e-963a-56509c546377';
const UNKNOWN_ARTIST_ID = '125ec42a-7229-4250-afc5-e057484327fe';

export function isSpecialPurposeArtist(artist: { id?: string; name?: string; artistName?: string; artistMbId?: string }): boolean {
  const id = (artist.id ?? normalizeMusicBrainzId(artist.artistMbId)?.slice('mbid:'.length) ?? '').toLowerCase();
  if (id === VARIOUS_ARTISTS_ID || id === UNKNOWN_ARTIST_ID) return true;
  const name = (artist.name ?? artist.artistName ?? '').trim();
  return /^\[.+\]$/.test(name);
}

/**
 * The artist a spelling names, from the MusicBrainz artists it matches
 * exactly. Special-purpose artists rank last, below leaving the spelling as
 * it was: they never outvote a real artist, never make one ambiguous, and are
 * never chosen themselves. `null` when nothing (or more than one real artist)
 * fits.
 */
function pickArtist(found: MbArtist[]): MbArtist | null {
  const real = found.filter((artist) => !isSpecialPurposeArtist(artist));
  const ids = new Set(real.map((artist) => artist.id));
  return ids.size === 1 ? real[0]! : null;
}

/** A resolution read back from a cache written before special artists were ranked last. */
const usable = (artist: CanonicalArtist | null): CanonicalArtist | null =>
  artist && isSpecialPurposeArtist(artist) ? null : artist;

function namesOf(artist: MbArtist): string[] {
  return [artist.name, ...(artist.aliases ?? []).map((alias) => alias.name)]
    .filter((name): name is string => typeof name === 'string' && name.length > 0);
}

function knownAs(artist: MbArtist, spelling: string): boolean {
  const wanted = normalizeString(spelling);
  return wanted.length > 0 && namesOf(artist).some((name) => normalizeString(name) === wanted);
}

function toCanonical(artist: MbArtist): CanonicalArtist | null {
  const artistMbId = normalizeMusicBrainzId(artist.id);
  return artist.name && artistMbId ? { artistName: artist.name, artistMbId } : null;
}

/**
 * Artist lookup steps: batched searches by ID, by name, and by the parts of
 * collaboration credits, then `resolve`, which reads those answers and asks
 * MusicBrainz one by one only about what the batches left open.
 */
export type ArtistLookupStage = 'ids' | 'names' | 'parts' | 'resolve';
export type ArtistLookupEvent = MusicBrainzStageEvent<ArtistLookupStage>;

/**
 * Resolves artist spellings to MusicBrainz artists, one request per second.
 * {@link prefetch} answers many spellings per request; `byId`/`byName` then
 * read those answers and only query individually what a batch left open.
 */
export class MusicBrainzArtistResolver {
  private readonly http: MusicBrainzHttp;
  private readonly cache?: ArtistResolutionCache;
  private readonly memory = new Map<string, CanonicalArtist | null>();
  /**
   * Keys MusicBrainz could not answer this run: their batches failed every
   * round, or an individual lookup gave up. They are not cached and not asked
   * again until the next run.
   */
  private readonly unavailable = new Set<string>();
  private readonly batchRetryPauseMs: number;

  constructor(private readonly opts: ArtistCanonicalOptions) {
    this.http = new MusicBrainzHttp(opts);
    this.cache = opts.cache;
    this.batchRetryPauseMs = opts.batchRetryPauseMs ?? 15 * (opts.retryDelayMs ?? 2_000);
  }

  /** The hand-made answer for this spelling, if there is one. */
  override(spelling: string): ArtistOverride | undefined {
    return this.opts.overrides?.get(artistOverrideKey(spelling));
  }

  /** Lookups that failed because MusicBrainz could not be reached. */
  get unavailableCount(): number {
    return this.unavailable.size;
  }

  /** Requests sent so far, retries included. */
  get requestCount(): number {
    return this.http.requestCount;
  }

  /** Whether this spelling went unanswered because MusicBrainz was unreachable. */
  nameUnavailable(spelling: string): boolean {
    return this.unavailable.has(`name:${normalizeString(spelling)}`);
  }

  /** Whether `byId`/`byName` would have to ask MusicBrainz about this entry. */
  needsRequest(entry: { artistName: string; artistMbId?: string }): boolean {
    const name = entry.artistName.trim();
    if (this.override(name)) return false;
    const id = normalizeMusicBrainzId(entry.artistMbId)?.slice('mbid:'.length);
    if (id) {
      const key = `id:${id}:${normalizeString(name)}`;
      if (!this.isKnown(key) && !this.unavailable.has(key)) return true;
      if (this.memory.get(key)) return false;
    }
    const key = `name:${normalizeString(name)}`;
    return !this.isKnown(key) && !this.unavailable.has(key);
  }

  private async cached(
    key: string,
    resolve: () => Promise<CanonicalArtist | null>,
  ): Promise<CanonicalArtist | null> {
    const inMemory = this.memory.get(key);
    if (inMemory !== undefined) return inMemory;
    if (this.unavailable.has(key)) return null;
    const stored = this.cache?.get(key);
    if (stored) {
      const artist = usable(stored.artist);
      this.memory.set(key, artist);
      return artist;
    }

    let artist: CanonicalArtist | null;
    try {
      artist = await resolve();
    } catch (err) {
      if (err instanceof MusicBrainzUnavailableError) {
        this.unavailable.add(key);
        return null;
      }
      throw err;
    }
    this.memory.set(key, artist);
    this.cache?.set(key, artist);
    return artist;
  }

  private isKnown(key: string): boolean {
    if (this.memory.has(key)) return true;
    const stored = this.cache?.get(key);
    if (!stored) return false;
    this.memory.set(key, usable(stored.artist));
    return true;
  }

  private remember(key: string, artist: CanonicalArtist | null): void {
    this.memory.set(key, artist);
    this.cache?.set(key, artist);
  }

  /** One artist search; a string says why MusicBrainz could not be reached. */
  private async search(query: string, limit: number): Promise<{ artists: MbArtist[]; complete: boolean } | string> {
    try {
      const body = await this.http.getJson(
        `${ARTIST_ENDPOINT}?query=${encodeURIComponent(query)}&limit=${limit}&fmt=json`,
        this.opts.signal,
      ) as { artists?: MbArtist[]; count?: number } | undefined;
      const artists = body?.artists ?? [];
      return { artists, complete: (body?.count ?? artists.length) <= artists.length };
    } catch (err) {
      if (err instanceof MusicBrainzUnavailableError) return err.reason;
      throw err;
    }
  }

  private runBatches<T>(
    stage: Exclude<ArtistLookupStage, 'resolve'>,
    items: T[],
    cached: number,
    size: number,
    run: (batch: T[]) => Promise<true | string>,
    onEvent?: (event: ArtistLookupEvent) => void,
  ): Promise<T[]> {
    const batches = chunks(items, size);
    onEvent?.({ kind: 'start', stage, items: items.length, cached, batches: batches.length, batchSize: size });
    return runBatchRounds({ stage, batches, run, http: this.http, pauseMs: this.batchRetryPauseMs, onEvent });
  }

  /** Resolve ID + spelling pairs with one `arid:(…)` search per 50 IDs. */
  private async prefetchIds(
    pairs: Array<{ mbid: string; spelling: string }>,
    onEvent?: (event: ArtistLookupEvent) => void,
  ): Promise<void> {
    const spellingsById = new Map<string, Set<string>>();
    const cachedIds = new Set<string>();
    for (const { mbid, spelling } of pairs) {
      const id = normalizeMusicBrainzId(mbid)?.slice('mbid:'.length);
      if (!id) continue;
      if (this.isKnown(`id:${id}:${normalizeString(spelling)}`)) {
        cachedIds.add(id);
        continue;
      }
      const spellings = spellingsById.get(id) ?? new Set<string>();
      spellings.add(spelling);
      spellingsById.set(id, spellings);
    }

    const ids = [...spellingsById.keys()];
    for (const id of ids) cachedIds.delete(id);
    const failed = await this.runBatches('ids', ids, cachedIds.size, ID_BATCH_SIZE, async (batch) => {
      const result = await this.search(`arid:(${batch.map((id) => `"${id}"`).join(' OR ')})`, BATCH_RESULT_LIMIT);
      if (typeof result === 'string') return result;
      const found = new Map(result.artists.map((artist) => [artist.id, artist]));
      for (const id of batch) {
        // An ID missing from search results may have been merged into
        // another artist; leave it for the individual lookup, which follows
        // MusicBrainz's redirect.
        const artist = found.get(id);
        if (!artist) continue;
        for (const spelling of spellingsById.get(id)!) {
          this.remember(
            `id:${id}:${normalizeString(spelling)}`,
            knownAs(artist, spelling) && !isSpecialPurposeArtist(artist) ? toCanonical(artist) : null,
          );
        }
      }
      return true;
    }, onEvent);
    // An ID whose batches all failed falls back to its name, which is
    // searched in batches next, instead of being asked about on its own.
    for (const id of failed) {
      for (const spelling of spellingsById.get(id)!) this.unavailable.add(`id:${id}:${normalizeString(spelling)}`);
    }
  }

  /**
   * Resolve spellings with one OR-ed search per 20 names. A spelling is only
   * settled from a batch when the answer is unambiguous: several exact
   * artists is settled as "ambiguous", but none (or one) in a truncated
   * result list is left for an individual search.
   */
  private async prefetchNames(
    spellings: string[],
    stage: 'names' | 'parts',
    onEvent?: (event: ArtistLookupEvent) => void,
  ): Promise<void> {
    const pending = new Map<string, string>();
    const cached = new Set<string>();
    for (const spelling of spellings) {
      const normalized = normalizeString(spelling);
      if (!normalized) continue;
      if (this.isKnown(`name:${normalized}`)) cached.add(normalized);
      else pending.set(normalized, spelling.trim());
    }

    const names = [...pending.values()];
    const failed = await this.runBatches(stage, names, cached.size, NAME_BATCH_SIZE, async (batch) => {
      const query = batch
        .map((name) => {
          const phrase = escapeLucene(name);
          return `artist:"${phrase}" OR alias:"${phrase}"`;
        })
        .join(' OR ');
      const result = await this.search(query, BATCH_RESULT_LIMIT);
      if (typeof result === 'string') return result;
      for (const name of batch) {
        const found = result.artists.filter((artist) => knownAs(artist, name) && !isSpecialPurposeArtist(artist));
        const ids = new Set(found.map((artist) => artist.id));
        const key = `name:${normalizeString(name)}`;
        if (ids.size > 1) this.remember(key, null);
        else if (result.complete) this.remember(key, ids.size === 1 ? toCanonical(found[0]!) : null);
      }
      return true;
    }, onEvent);
    for (const name of failed) this.unavailable.add(`name:${normalizeString(name)}`);
  }

  /**
   * Batch-resolve everything {@link canonicalizeArtists} will ask about for
   * these artist entries: IDs first, then names whose ID didn't settle them,
   * then the parts of credits that still didn't resolve as a whole.
   */
  async prefetch(
    entries: Array<{ artistName: string; artistMbId?: string }>,
    onEvent?: (event: ArtistLookupEvent) => void,
  ): Promise<void> {
    entries = entries.filter((entry) => !this.override(entry.artistName.trim()));
    const withIds = entries
      .filter((entry) => entry.artistMbId)
      .map((entry) => ({ mbid: entry.artistMbId!, spelling: entry.artistName.trim() }));
    await this.prefetchIds(withIds, onEvent);

    const settledById = (entry: { artistName: string; artistMbId?: string }) => {
      const id = normalizeMusicBrainzId(entry.artistMbId)?.slice('mbid:'.length);
      return id ? Boolean(this.memory.get(`id:${id}:${normalizeString(entry.artistName.trim())}`)) : false;
    };
    const names = entries.filter((entry) => !settledById(entry)).map((entry) => entry.artistName);
    await this.prefetchNames(names, 'names', onEvent);

    const parts = names
      .filter((name) => this.memory.get(`name:${normalizeString(name)}`) === null)
      .flatMap((name) => {
        const split = splitArtistCredit(name);
        return split.length > 1 ? split.filter((part) => !this.override(part)) : [];
      });
    await this.prefetchNames(parts, 'parts', onEvent);
  }

  /**
   * The artist behind a MusicBrainz ID, provided `spelling` is one of its
   * names. Sources sometimes attach the wrong ID (Last.fm credits a band's ID
   * to "Member and Band"), so an ID alone never renames anything.
   */
  byId(mbid: string, spelling: string): Promise<CanonicalArtist | null> {
    const id = normalizeMusicBrainzId(mbid)?.slice('mbid:'.length);
    if (!id) return Promise.resolve(null);
    return this.cached(`id:${id}:${normalizeString(spelling)}`, async () => {
      const body = await this.http.getJson(
        `${ARTIST_ENDPOINT}/${id}?inc=aliases&fmt=json`,
        this.opts.signal,
      );
      const artist = body as MbArtist | undefined;
      return artist && knownAs(artist, spelling) && !isSpecialPurposeArtist(artist) ? toCanonical(artist) : null;
    });
  }

  /** The single artist whose name or alias is exactly `spelling`, if any. */
  byName(spelling: string): Promise<CanonicalArtist | null> {
    const normalized = normalizeString(spelling);
    if (!normalized) return Promise.resolve(null);
    return this.cached(`name:${normalized}`, async () => {
      const phrase = escapeLucene(spelling.trim());
      const query = `artist:"${phrase}" OR alias:"${phrase}"`;
      const body = await this.http.getJson(
        `${ARTIST_ENDPOINT}?query=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}&fmt=json`,
        this.opts.signal,
      );
      const found = ((body as { artists?: MbArtist[] } | undefined)?.artists ?? [])
        .filter((artist) => knownAs(artist, spelling));
      const artist = pickArtist(found);
      return artist ? toCanonical(artist) : null;
    });
  }
}


export interface CanonicalizeResult {
  records: PlayRecord[];
  /** Records whose artists changed. */
  changed: number;
  /** Distinct artist spellings looked at, and how many resolved. */
  spellings: number;
  resolved: number;
  /** Lookups that failed because MusicBrainz could not be reached. */
  unavailable: number;
}

type ArtistEntry = NonNullable<PlayRecord['artists']>[number];

const entryKey = (artist: ArtistEntry) =>
  `${normalizeMusicBrainzId(artist.artistMbId) ?? ''}|${artist.artistName}`;

/**
 * Rewrite every record's artists to their MusicBrainz names (and IDs).
 *
 * Each distinct spelling is resolved once: by its MusicBrainz ID when the
 * record has one, otherwise by exact name or alias. A string crediting several
 * artists ("A & B") that doesn't resolve as a whole becomes one artist entry
 * per part, but only when every part resolves. Records that end up unchanged
 * are returned as the same objects.
 */
export async function canonicalizeArtists(
  records: PlayRecord[],
  resolver: MusicBrainzArtistResolver,
  onEvent?: (event: ArtistLookupEvent) => void,
): Promise<CanonicalizeResult> {
  const unique = new Map<string, ArtistEntry>();
  for (const record of records) {
    for (const artist of record.artists ?? []) {
      if (artist.artistName?.trim()) unique.set(entryKey(artist), artist);
    }
  }

  const unavailableBefore = resolver.unavailableCount;
  await resolver.prefetch([...unique.values()], onEvent);

  const started = Date.now();
  const requestsBefore = resolver.requestCount;
  const needingRequest = [...unique.values()].filter((artist) => resolver.needsRequest(artist)).length;
  onEvent?.({
    kind: 'start',
    stage: 'resolve',
    items: unique.size,
    cached: unique.size - needingRequest,
    batches: needingRequest,
    batchSize: 1,
  });
  const resolutions = new Map<string, CanonicalArtist[]>();
  let processed = 0;
  for (const [key, artist] of unique) {
    const resolved = await resolveEntry(artist, resolver);
    if (resolved) resolutions.set(key, resolved);
    processed++;
    onEvent?.({
      kind: 'progress',
      stage: 'resolve',
      processed,
      total: unique.size,
      requests: resolver.requestCount - requestsBefore,
      round: 1,
      resolved: resolutions.size,
    });
  }
  onEvent?.({
    kind: 'done',
    stage: 'resolve',
    items: unique.size,
    failed: resolver.unavailableCount - unavailableBefore,
    requests: resolver.requestCount - requestsBefore,
    elapsedMs: Date.now() - started,
  });

  let changed = 0;
  const out = records.map((record) => {
    if (!record.artists?.length) return record;
    const next: ArtistEntry[] = [];
    const seen = new Set<string>();
    for (const artist of record.artists) {
      for (const candidate of resolutions.get(entryKey(artist)) ?? [artist]) {
        const identity = candidate.artistMbId ?? `name:${normalizeString(candidate.artistName)}`;
        if (seen.has(identity)) continue;
        seen.add(identity);
        next.push(
          candidate.artistMbId
            ? { artistName: candidate.artistName, artistMbId: candidate.artistMbId }
            : candidate,
        );
      }
    }
    if (sameArtists(next, record.artists)) return record;
    changed++;
    return { ...record, artists: next };
  });

  return {
    records: out,
    changed,
    spellings: unique.size,
    resolved: resolutions.size,
    unavailable: resolver.unavailableCount - unavailableBefore,
  };
}

function sameArtists(a: ArtistEntry[], b: ArtistEntry[]): boolean {
  return a.length === b.length && a.every((artist, i) =>
    artist.artistName === b[i]!.artistName &&
    normalizeMusicBrainzId(artist.artistMbId) === normalizeMusicBrainzId(b[i]!.artistMbId));
}

async function resolveEntry(
  artist: ArtistEntry,
  resolver: MusicBrainzArtistResolver,
): Promise<CanonicalArtist[] | null> {
  const name = artist.artistName.trim();
  const override = resolver.override(name);
  if (override) return [applyOverride(override, artist)];
  if (artist.artistMbId) {
    const byId = await resolver.byId(artist.artistMbId, name);
    if (byId) return [byId];
  }
  const whole = await resolver.byName(name);
  if (whole) return [whole];
  // Unanswered, not "not found": splitting it would only ask more questions
  // of a service that isn't answering.
  if (resolver.nameUnavailable(name)) return null;

  const parts = splitArtistCredit(name);
  if (parts.length < 2) return null;
  const resolved: CanonicalArtist[] = [];
  for (const part of parts) {
    const partOverride = resolver.override(part);
    if (partOverride) {
      resolved.push(applyOverride(partOverride, { artistName: part }));
      continue;
    }
    const match = await resolver.byName(part);
    if (!match) return null;
    resolved.push(match);
  }
  return resolved;
}

/** The entry an override gives: its name and MBID, else the entry's own. */
function applyOverride(override: ArtistOverride, artist: ArtistEntry): CanonicalArtist {
  const artistName = override.artistName?.trim() || artist.artistName.trim();
  const artistMbId = normalizeMusicBrainzId(override.artistMbId) ?? normalizeMusicBrainzId(artist.artistMbId);
  return artistMbId ? { artistName, artistMbId } : { artistName };
}
