/**
 * Shared client-side profile loading: fetch scrobbles from a PDS, compute
 * a ListenerProfile across every date range, and progressively enrich
 * artists via MusicBrainz/Last.fm/Deezer.
 *
 * Extracted from profile/[did]/+page.svelte so the same loading pipeline
 * can be reused by the compare route without duplicating ~150 lines of
 * fetch/compute/enrich orchestration.
 */
import { resolve } from "$app/paths";
import type {
  ListenerProfile,
  TealScrobble,
  ArtistInfo,
  UnusualMonth,
} from "#lib/types.js";
import type { SessionStats } from "#lib/analysis/sessions.js";
import type { OnThisDayEntry } from "#lib/analysis/on-this-day.js";
import type { StoryRecap as StoryRecapData } from "#lib/analysis/story-recap.js";
import type { PersonalityProfile } from "#lib/analysis/personality.js";
import { Aggregator } from "#lib/analysis/aggregator.js";
import { collapseCrossSource } from "#lib/analysis/cross-source-dedupe.js";
import { buildGenreProfile, buildMonthlyGenres } from "#lib/analysis/genres.js";
import { buildTimeline } from "#lib/analysis/timeline.js";
import { diversityScore, calculateGini } from "#lib/analysis/diversity.js";
import { calculateObscurity } from "#lib/analysis/obscurity.js";
import { buildMoodProfile } from "#lib/analysis/mood.js";
import { buildEraProfile } from "#lib/analysis/era.js";
import { buildRemarkableDays } from "#lib/analysis/remarkable-days.js";
import {
  buildDiscoveredArtists,
  buildDiscoveredTracks,
  buildDiscoveredAlbums,
} from "#lib/analysis/discovery.js";
import { buildListeningPhases } from "#lib/analysis/phases.js";
import { deriveSessions, buildSessionStats } from "#lib/analysis/sessions.js";
import { buildOnThisDay } from "#lib/analysis/on-this-day.js";
import { buildStoryRecap } from "#lib/analysis/story-recap.js";
import { buildPersonality } from "#lib/analysis/personality.js";
import { filterScrobbles, presetRange } from "#lib/analysis/date-range.js";
import { topZScorePerMonth } from "#lib/analysis/zscore.js";
import { buildRecommendations } from "#lib/analysis/recommendations.js";
import { buildAnniversaries } from "#lib/analysis/anniversaries.js";
import { topGaps } from "#lib/analysis/gaps.js";
import { topByAvgDate } from "#lib/analysis/average-listen-date.js";
import { buildRankHistory, biggestMovers } from "#lib/analysis/rank-history.js";
import {
  mostNewArtistsMonth,
  mostListenedNewArtistInMonth,
} from "#lib/analysis/new-artists.js";
import { buildEveryYearArtists } from "#lib/analysis/every-year.js";
import { buildTagsProfile } from "#lib/analysis/tags-breakdown.js";
import { buildRegionProfile } from "#lib/analysis/region-breakdown.js";

export type RangeKey = "all" | "7d" | "30d" | "90d" | "365d";
export const RANGES: RangeKey[] = ["all", "7d", "30d", "90d", "365d"];

export type LoadPhase =
  | "idle"
  | "fetching"
  | "computing"
  | "enriching"
  | "complete"
  | "error";

export interface ProfileResult {
  profile: ListenerProfile;
  sessionStats: SessionStats;
  onThisDay: OnThisDayEntry[];
  storyRecap: StoryRecapData;
  personality: PersonalityProfile;
}

export type ProfileResults = Record<RangeKey, ProfileResult | null>;

export function emptyResults(): ProfileResults {
  return { all: null, "7d": null, "30d": null, "90d": null, "365d": null };
}

/**
 * Both streamed CAR reads and the paginated fallback preserve collection/rkey
 * metadata. Collapse only exact legacy/stable migration pairs once every
 * record has reached the browser, then strip the transport-only fields.
 */
function deduplicateScrobbles(scrobbles: TealScrobble[]): TealScrobble[] {
  const result: TealScrobble[] = [];
  const legacyByKey = new Map<string, number>();

  for (const scrobble of scrobbles) {
    const {
      _tourmalineRecordKey: key,
      _tourmalineCollection: collection,
      ...play
    } = scrobble;
    if (!key || !collection) {
      result.push(play);
      continue;
    }

    if (collection === "legacy") {
      legacyByKey.set(key, result.length);
      result.push(play);
      continue;
    }

    const legacyIndex = legacyByKey.get(key);
    if (
      legacyIndex !== undefined &&
      JSON.stringify(result[legacyIndex]) === JSON.stringify(play)
    ) {
      result[legacyIndex] = play;
    } else {
      result.push(play);
    }
  }

  return result;
}

/**
 * Compute a full ListenerProfile (and derived views) for one date range from
 * raw scrobbles + whatever artist enrichment is available so far. Pure —
 * safe to call repeatedly as enrichment fills in.
 */
export function computeProfile(
  did: string,
  scrobbles: TealScrobble[],
  range: RangeKey,
  artistInfos: Map<string, ArtistInfo>,
  handle: string | undefined,
  displayName: string | undefined,
): ProfileResult {
  const filtered =
    range === "all"
      ? scrobbles
      : filterScrobbles(scrobbles, presetRange(range));

  const aggregator = new Aggregator();
  aggregator.add(filtered);
  const data = aggregator.snapshot();

  const genres = buildGenreProfile(data, artistInfos);
  const timeline = buildTimeline(data);
  const diversity = diversityScore(data);
  const gini = calculateGini(data);
  const obscurity = calculateObscurity(data, artistInfos);
  const mood = buildMoodProfile(data, artistInfos);
  const era = buildEraProfile(data, artistInfos);
  const monthlyGenres = buildMonthlyGenres(data, artistInfos);
  const remarkableDays = buildRemarkableDays(data);
  const discoveredArtists = buildDiscoveredArtists(data, artistInfos);
  const discoveredTracks = buildDiscoveredTracks(data);
  const discoveredAlbums = buildDiscoveredAlbums(data);
  const phases = buildListeningPhases(data, monthlyGenres, artistInfos);

  const zScoreMap = topZScorePerMonth(data.monthlyArtistPlays);
  const unusualMonths: UnusualMonth[] = [...zScoreMap.entries()]
    .map(([month, entry]) => ({
      month,
      artist: entry.artist,
      plays: entry.plays,
      mean: entry.mean,
      std: entry.std,
      z: entry.z,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const topArtistAvgDeltas = [...data.artistTimestamps.entries()]
    .filter(([, ts]) => ts.length >= 5)
    .map(([name, ts]) => {
      const sorted = [...ts].sort((a, b) => a - b);
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      const diffMs = last - first;
      const avgMs = diffMs / (ts.length - 1);
      const avgDays = avgMs / (1000 * 60 * 60 * 24);
      return { name, avgDaysBetween: avgDays, count: ts.length };
    })
    .sort((a, b) => a.avgDaysBetween - b.avgDaysBetween)
    .slice(0, 20);

  const topArtistsByWeeksActive = [...data.artistWeeksActive.entries()]
    .filter(([, weeksActive]) => weeksActive >= 2)
    .map(([name, weeksActive]) => ({
      name,
      weeksActive,
      count: data.artistPlayCounts.get(name) ?? 0,
    }))
    .sort((a, b) => b.weeksActive - a.weeksActive)
    .slice(0, 10);

  const topArtistGaps = topGaps(
    data.artistTimestamps,
    data.artistPlayCounts,
    5,
    10,
  ).map((g) => ({
    name: g.key,
    gapDays: g.gapDays,
    count: g.count,
  }));

  const topTrackGaps = topGaps(
    data.trackTimestamps,
    data.trackPlayCounts,
    5,
    10,
  ).map((g) => {
    const sepIdx = g.key.indexOf("|||");
    const name = sepIdx >= 0 ? g.key.slice(0, sepIdx) : g.key;
    const artist = sepIdx >= 0 ? g.key.slice(sepIdx + 3).split(",")[0] : "";
    return { name, artist, gapDays: g.gapDays, count: g.count };
  });

  const topArtistsByTrackCount = [...data.artistTrackCounts.entries()]
    .map(([name, trackCount]) => ({
      name,
      trackCount,
      count: data.artistPlayCounts.get(name) ?? 0,
    }))
    .sort((a, b) => b.trackCount - a.trackCount)
    .slice(0, 10);

  const goldenOldieArtists = topByAvgDate(
    data.artistTimestamps,
    data.artistPlayCounts,
    5,
    10,
    "oldest",
  ).map((e) => ({
    name: e.key,
    avgDate: new Date(e.avgTimestamp).toISOString().slice(0, 10),
    count: e.count,
  }));
  const latestDiscoveryArtists = topByAvgDate(
    data.artistTimestamps,
    data.artistPlayCounts,
    5,
    10,
    "newest",
  ).map((e) => ({
    name: e.key,
    avgDate: new Date(e.avgTimestamp).toISOString().slice(0, 10),
    count: e.count,
  }));

  const rankHistory = buildRankHistory(data.monthlyArtistPlays);
  const { climbers: biggestClimbers, fallers: biggestFallers } = biggestMovers(
    rankHistory,
    10,
  );

  const mostNewArtistsInAMonth = mostNewArtistsMonth(data.artistFirstListen);
  const mostListenedNewArtist = mostListenedNewArtistInMonth(
    data.artistFirstListen,
    data.monthlyArtistPlays,
  );

  const everyYear = buildEveryYearArtists(data.monthlyArtistPlays);
  const toRanked = (names: string[]) =>
    names
      .map((name) => ({ name, count: data.artistPlayCounts.get(name) ?? 0 }))
      .sort((a, b) => b.count - a.count);
  const everyYearArtists = toRanked(everyYear.everyYear);
  const everyCompletedYearArtists = toRanked(everyYear.everyCompletedYear);

  const tagsBreakdown = buildTagsProfile(data, artistInfos);
  const regionBreakdown = buildRegionProfile(data, artistInfos);

  const profile: ListenerProfile = {
    did,
    handle,
    totalScrobbles: data.totalScrobbles,
    uniqueArtists: data.uniqueArtists,
    uniqueTracks: data.uniqueTracks,
    totalMinutes: data.totalMinutes,
    allArtists: data.allArtists,
    topArtists: data.topArtists.map((a) => ({
      ...a,
      imageUrl: artistInfos.get(a.name)?.imageUrl,
    })),
    topTracks: data.topTracks,
    topAlbums: data.topAlbums,
    genres,
    timeline,
    dailyScrobbles: [...data.dailyScrobbles.entries()]
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    era,
    diversityScore: diversity,
    giniCoefficient: gini,
    obscurityIndex: obscurity,
    mood,
    scrobblesByHour: data.scrobblesByHour,
    serviceOrigins: Object.fromEntries(data.serviceOrigins),
    monthlyGenres,
    remarkableDays,
    discoveredArtists,
    discoveredTracks,
    discoveredAlbums,
    phases,
    unusualMonths,
    eddingtonNumber: data.eddingtonNumber,
    daysToNextEddington: data.daysToNextEddington,
    artistCutoverPoint: data.artistCutoverPoint,
    bestArtistDay: data.bestArtistDay,
    longestScrobbleStreak: data.longestScrobbleStreak,
    longestArtistStreak: data.longestArtistStreak,
    longestTrackStreak: data.longestTrackStreak,
    weeklyScrobbles: [...data.weeklyScrobbles.entries()]
      .map(([week, count]) => ({ week, count }))
      .sort((a, b) => a.week.localeCompare(b.week)),
    topArtistAvgDeltas,
    topArtistsByWeeksActive,
    topArtistGaps,
    topTrackGaps,
    topArtistsByTrackCount,
    goldenOldieArtists,
    latestDiscoveryArtists,
    biggestClimbers,
    biggestFallers,
    mostNewArtistsInAMonth,
    mostListenedNewArtist,
    everyYearArtists,
    everyCompletedYearArtists,
    scrobbleMilestones: data.scrobbleMilestones,
    artistMilestones: data.artistMilestones,
    trackMilestones: data.trackMilestones,
    albumMilestones: data.albumMilestones,
    longestNotListenedGap: data.longestNotListenedGap,
    recommendations: buildRecommendations(
      data.topArtists,
      data.allArtists,
      artistInfos,
    ),
    anniversaries: buildAnniversaries(data),
    daysScrobbled: data.daysScrobbled,
    daysScrobbledPercentage: data.daysScrobbledPercentage,
    oneHitWondersCount: data.oneHitWondersCount,
    oneHitWondersPercentage: data.oneHitWondersPercentage,
    mostPopularYear: data.mostPopularYear,
    mostPopularMonth: data.mostPopularMonth,
    tracksWithoutAlbumCount: data.tracksWithoutAlbumCount,
    tracksWithoutAlbumPercentage: data.tracksWithoutAlbumPercentage,
    scrobblesWithoutAlbumCount: data.scrobblesWithoutAlbumCount,
    scrobblesWithoutAlbumPercentage: data.scrobblesWithoutAlbumPercentage,
    monthlyArtistPlays: [...data.monthlyArtistPlays.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(
        ([month, artists]) =>
          [month, [...artists.entries()]] as [string, Array<[string, number]>],
      ),
    artistRankHistory: [...rankHistory.entries()],
    tagsBreakdown,
    regionBreakdown,
  };

  const sessions = deriveSessions(filtered);
  const sessionStats = buildSessionStats(sessions);
  const onThisDay = buildOnThisDay(filtered);
  const storyRecap = buildStoryRecap(
    profile,
    displayName ?? handle ?? did,
    phases,
    range,
  );
  const personality = buildPersonality(profile);

  return { profile, sessionStats, onThisDay, storyRecap, personality };
}

// ── Artist enrichment cache (localStorage, 30-day TTL) ────────────────
const CACHE_PREFIX = "tm:a:";
const CACHE_TTL = 30 * 24 * 60 * 60 * 1000;

function readArtistCache(name: string): ArtistInfo | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + name);
    if (!raw) return null;
    const entry = JSON.parse(raw) as { info: ArtistInfo; exp: number };
    if (Date.now() > entry.exp) {
      localStorage.removeItem(CACHE_PREFIX + name);
      return null;
    }
    return entry.info;
  } catch {
    return null;
  }
}

function writeArtistCache(name: string, info: ArtistInfo): void {
  try {
    localStorage.setItem(
      CACHE_PREFIX + name,
      JSON.stringify({ info, exp: Date.now() + CACHE_TTL }),
    );
  } catch {
    /* storage full or unavailable — silent fail */
  }
}

export interface LoadProfileCallbacks {
  onPhase?: (phase: LoadPhase) => void;
  onFetchProgress?: (loaded: number, elapsedSec: number) => void;
  onEnrichProgress?: (
    current: number,
    total: number,
    elapsedSec: number,
  ) => void;
  /** Fired after each enrichment batch (active range only) and once more at the end (all ranges). */
  onResults?: (results: ProfileResults) => void;
}

export interface LoadProfileResult {
  scrobbles: TealScrobble[];
  artistInfos: Map<string, ArtistInfo>;
  results: ProfileResults;
}

interface ScrobblePageResult {
  cursor: string | null;
  done: boolean;
}

const MAX_STREAM_LINE_CHARS = 1_000_000;

async function responseError(response: Response): Promise<Error> {
  const fallback = `Scrobble request failed (${response.status}).`;
  try {
    const body = (await response.clone().json()) as { error?: unknown };
    return new Error(typeof body.error === "string" ? body.error : fallback);
  } catch {
    return new Error(fallback);
  }
}

/** Consume one bounded JSON page or one NDJSON stream from the API. */
async function readScrobblePage(
  response: Response,
  onScrobbles: (scrobbles: TealScrobble[]) => void,
): Promise<ScrobblePageResult> {
  if (!response.ok) throw await responseError(response);

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/x-ndjson")) {
    const batch = (await response.json()) as {
      error?: unknown;
      scrobbles?: unknown;
      cursor?: unknown;
      done?: unknown;
    };
    if (typeof batch.error === "string") throw new Error(batch.error);
    if (!Array.isArray(batch.scrobbles) || typeof batch.done !== "boolean") {
      throw new Error("The scrobble API returned an invalid response.");
    }
    onScrobbles(batch.scrobbles as TealScrobble[]);
    return {
      cursor: typeof batch.cursor === "string" ? batch.cursor : null,
      done: batch.done,
    };
  }

  if (!response.body) {
    throw new Error("The scrobble API returned an empty stream.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = "";
  let completion: ScrobblePageResult | null = null;

  const consumeLine = (line: string): void => {
    if (!line) return;
    const event = JSON.parse(line) as {
      type?: unknown;
      error?: unknown;
      collection?: unknown;
      rkeys?: unknown;
      scrobbles?: unknown;
      cursor?: unknown;
      done?: unknown;
    };

    if (event.type === "ready") return;
    if (event.type === "error") {
      throw new Error(
        typeof event.error === "string"
          ? event.error
          : "The scrobble stream failed.",
      );
    }
    if (
      event.type === "scrobbles" &&
      (event.collection === "legacy" || event.collection === "stable") &&
      Array.isArray(event.rkeys) &&
      Array.isArray(event.scrobbles) &&
      event.rkeys.length === event.scrobbles.length &&
      event.rkeys.every((rkey) => typeof rkey === "string")
    ) {
      const rkeys = event.rkeys as string[];
      const collection = event.collection;
      onScrobbles(
        (event.scrobbles as TealScrobble[]).map((scrobble, index) => ({
          ...scrobble,
          _tourmalineRecordKey: rkeys[index],
          _tourmalineCollection: collection,
        })),
      );
      return;
    }
    if (event.type === "complete" && typeof event.done === "boolean") {
      completion = {
        cursor: typeof event.cursor === "string" ? event.cursor : null,
        done: event.done,
      };
      return;
    }
    throw new Error("The scrobble stream returned an invalid event.");
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      buffered += decoder.decode(value, { stream: !done });

      let newline = buffered.indexOf("\n");
      while (newline >= 0) {
        consumeLine(buffered.slice(0, newline));
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf("\n");
      }

      if (buffered.length > MAX_STREAM_LINE_CHARS) {
        throw new Error("The scrobble stream returned an oversized event.");
      }
      if (done) break;
    }
    consumeLine(buffered);
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }

  if (!completion) {
    throw new Error("The scrobble stream ended before completion.");
  }
  return completion;
}

/**
 * Fetch every scrobble for `did` from `pdsUrl`, compute profiles for all
 * date ranges, then progressively enrich artists and recompute. Mirrors the
 * loading behaviour previously inlined in profile/[did]/+page.svelte.
 *
 * `activeRange` controls which single range is recomputed after each
 * enrichment batch (cheap); every range is recomputed once at the end.
 */
export async function loadProfile(
  did: string,
  pdsUrl: string,
  handle: string | undefined,
  displayName: string | undefined,
  activeRange: RangeKey,
  callbacks: LoadProfileCallbacks = {},
): Promise<LoadProfileResult> {
  const { onPhase, onFetchProgress, onEnrichProgress, onResults } = callbacks;

  let allScrobbles: TealScrobble[] = [];
  let cursor: string | null = null;
  const artistInfos = new Map<string, ArtistInfo>();
  let results: ProfileResults = emptyResults();

  // 1. Fetch scrobbles
  onPhase?.("fetching");
  const fetchStartTime = Date.now();
  let fetchDone = false;
  const fetchTimer = setInterval(() => {
    onFetchProgress?.(
      allScrobbles.length,
      Math.floor((Date.now() - fetchStartTime) / 1000),
    );
  }, 1000);

  try {
    while (!fetchDone) {
      const params = new URLSearchParams({ pdsUrl });
      if (cursor) params.set("cursor", cursor);

      const res = await fetch(
        `${resolve("/api/scrobbles/[did]", { did: encodeURIComponent(did) })}?${params}`,
      );
      const page = await readScrobblePage(res, (scrobbles) => {
        for (const scrobble of scrobbles) allScrobbles.push(scrobble);
        onFetchProgress?.(
          allScrobbles.length,
          Math.floor((Date.now() - fetchStartTime) / 1000),
        );
      });
      cursor = page.cursor;
      fetchDone = page.done;
    }
  } finally {
    clearInterval(fetchTimer);
  }

  allScrobbles = collapseCrossSource(
    deduplicateScrobbles(allScrobbles),
  ).scrobbles;

  if (allScrobbles.length === 0) {
    onPhase?.("complete");
    return { scrobbles: allScrobbles, artistInfos, results };
  }

  // 2. Compute profiles
  onPhase?.("computing");
  const initialResults: ProfileResults = { ...results };
  for (const range of RANGES) {
    initialResults[range] = computeProfile(
      did,
      allScrobbles,
      range,
      artistInfos,
      handle,
      displayName,
    );
  }
  results = initialResults;
  onResults?.(results);

  // 3. Enrich artists
  onPhase?.("enriching");
  const enrichStartTime = Date.now();
  const uniqueArtists = Array.from(
    new Set(allScrobbles.flatMap((s) => s.artists.map((a) => a.name))),
  );

  // Pre-populate from localStorage — artists seen before skip the API entirely.
  for (const name of uniqueArtists) {
    const cached = readArtistCache(name);
    if (cached) artistInfos.set(name, cached);
  }

  let enrichQueue = uniqueArtists.filter((name) => !artistInfos.has(name));
  let enrichment: Record<string, ArtistInfo> = {};
  onEnrichProgress?.(artistInfos.size, uniqueArtists.length, 0);
  let enrichDone = enrichQueue.length === 0;

  const enrichTimer = setInterval(() => {
    onEnrichProgress?.(
      artistInfos.size,
      uniqueArtists.length,
      Math.floor((Date.now() - enrichStartTime) / 1000),
    );
  }, 1000);

  try {
    while (!enrichDone) {
      const queue = enrichQueue.splice(0, 5);
      if (queue.length === 0) {
        enrichDone = true;
        continue;
      }

      const enrichRes = await fetch(resolve("/api/enrich/[did]", { did: encodeURIComponent(did) }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ queue, enrichment }),
      });
      const enrichBatch = await enrichRes.json();

      if (enrichBatch.error) {
        console.warn("[tourmaline] enrichment error:", enrichBatch.error);
        break;
      }

      enrichment = enrichBatch.enrichment;

      for (const [name, info] of Object.entries(enrichBatch.enrichment)) {
        artistInfos.set(name, info as ArtistInfo);
        writeArtistCache(name, info as ArtistInfo);
      }

      onEnrichProgress?.(
        artistInfos.size,
        uniqueArtists.length,
        Math.floor((Date.now() - enrichStartTime) / 1000),
      );

      // Only recompute the active range mid-enrichment — recomputing all 5
      // ranges on every batch is expensive for large scrobble sets.
      const midResults = { ...results };
      midResults[activeRange] = computeProfile(
        did,
        allScrobbles,
        activeRange,
        artistInfos,
        handle,
        displayName,
      );
      results = midResults;
      onResults?.(results);
    }
  } finally {
    clearInterval(enrichTimer);
  }

  // Full recompute of all ranges now that enrichment is complete.
  const finalResults: ProfileResults = { ...results };
  for (const range of RANGES) {
    finalResults[range] = computeProfile(
      did,
      allScrobbles,
      range,
      artistInfos,
      handle,
      displayName,
    );
  }
  results = finalResults;
  onResults?.(results);

  onPhase?.("complete");
  return { scrobbles: allScrobbles, artistInfos, results };
}
